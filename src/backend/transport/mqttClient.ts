import {
  connackErrorText,
  encodeConnect,
  encodeDisconnect,
  encodePingreq,
  encodePublish,
  encodeSubscribe,
  encodeUnsubscribe,
  MqttPacketDecoder,
} from './mqttCodec'
import type { MqttPacket } from './mqttCodec'
import type { MqttByteStream } from './mqttStreams'
export { tcpMqttStream, wsMqttStream } from './mqttStreams'
export type { MqttByteStream, TcpSocketBridge } from './mqttStreams'

/*
 * Transport-agnostic MQTT 3.1.1 client for `runit-app`.
 * Speaks over any `MqttByteStream` (`tcpMqttStream` / `wsMqttStream` in `mqttStreams.ts`).
 */

export type MqttBrokerState = 'disconnected' | 'connecting' | 'connected'

export interface MqttBrokerStatus {
  readonly state: MqttBrokerState
  readonly label?: string
  readonly error?: string
}

export interface MqttConnectOptions {
  readonly clientId?: string
  /** The broker's user name and password (both empty: none). */
  readonly username?: string
  readonly password?: string
  readonly keepAliveSec?: number
  readonly timeoutMs?: number
  readonly label?: string
}

export type MqttMessageHandler = (topic: string, payload: Uint8Array) => void

const randomClientId = (): string => `runit-app-${Math.random().toString(16).slice(2, 10)}`

/**
 * Persistent MQTT 3.1.1 client connection to one broker.
 * Multiple topic subscribers (e.g. `MqttPlatform` session + raw logs/telemetry) share this single connection.
 */
export class MqttClient {
  private _status: MqttBrokerStatus = { state: 'disconnected' }
  private stream: MqttByteStream | undefined
  private offData: (() => void) | undefined
  private offClosed: (() => void) | undefined
  private pingTimer: ReturnType<typeof setInterval> | undefined
  private readonly decoder = new MqttPacketDecoder()
  private readonly statusHandlers = new Set<(status: MqttBrokerStatus) => void>()
  private readonly topicHandlers = new Map<string, Set<MqttMessageHandler>>()
  private readonly pendingSubscribes = new Map<string, Promise<void>>()
  private nextPacketId = 1
  private connectGen = 0
  private connackWaiter: { resolve: () => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> } | undefined
  private readonly pendingAcks = new Map<number, { resolve: () => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }>()

  get status(): MqttBrokerStatus {
    return this._status
  }

  get connected(): boolean {
    return this._status.state === 'connected'
  }

  onStatus(handler: (status: MqttBrokerStatus) => void): () => void {
    this.statusHandlers.add(handler)
    return () => this.statusHandlers.delete(handler)
  }

  async connect(openStream: () => Promise<MqttByteStream>, options: MqttConnectOptions = {}): Promise<void> {
    if (this._status.state !== 'disconnected') await this.disconnect()
    const gen = ++this.connectGen
    const keepAliveSec = options.keepAliveSec ?? 30
    const timeoutMs = options.timeoutMs ?? 8000
    const clientId = options.clientId?.trim() || randomClientId()
    const label = options.label
    this.setStatus({ state: 'connecting', ...(label ? { label } : {}) })
    this.decoder.reset()

    let stream: MqttByteStream
    try {
      stream = await openStream()
    } catch (error) {
      if (gen !== this.connectGen) throw new Error('MQTT client disconnected')
      const msg = error instanceof Error ? error.message : String(error)
      this.setStatus({ state: 'disconnected', ...(label ? { label } : {}), error: msg })
      throw error
    }
    if (gen !== this.connectGen) {
      stream.close()
      throw new Error('MQTT client disconnected')
    }

    this.stream = stream
    this.offData = stream.onData((chunk) => this.handleBytes(chunk))
    this.offClosed = stream.onClosed((reason) => this.handleDrop(reason ?? 'Broker disconnected'))

    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.connackWaiter = undefined
          reject(new Error('MQTT broker did not reply with CONNACK in time'))
        }, timeoutMs)
        this.connackWaiter = { resolve, reject, timer }
        stream.write(encodeConnect(clientId, keepAliveSec, { username: options.username ?? '', password: options.password ?? '' })).catch((err) => {
          clearTimeout(timer)
          this.connackWaiter = undefined
          reject(err instanceof Error ? err : new Error(String(err)))
        })
      })
    } catch (error) {
      this.teardownStream(false)
      const msg = error instanceof Error ? error.message : String(error)
      this.setStatus({ state: 'disconnected', ...(label ? { label } : {}), error: msg })
      throw error
    }

    if (keepAliveSec > 0) {
      const intervalMs = Math.max(1000, Math.floor((keepAliveSec * 1000) / 2))
      this.pingTimer = setInterval(() => {
        if (this.stream && this._status.state === 'connected') {
          void this.stream.write(encodePingreq()).catch(() => undefined)
        }
      }, intervalMs)
    }

    this.setStatus({ state: 'connected', ...(label ? { label } : {}) })
  }

  async disconnect(): Promise<void> {
    this.connectGen++
    if (this.stream && this._status.state === 'connected') {
      await this.stream.write(encodeDisconnect()).catch(() => undefined)
    }
    this.teardownStream(true)
    this.topicHandlers.clear()
    this.setStatus({ state: 'disconnected', ...(this._status.label ? { label: this._status.label } : {}) })
  }

  async publish(topic: string, payload: Uint8Array): Promise<void> {
    if (!this.stream || this._status.state !== 'connected') {
      throw new Error('MQTT broker is not connected.')
    }
    await this.stream.write(encodePublish(topic, payload))
  }

  /** Subscribes `handler` to exact `topic`. Returns an unsubscribe callback. */
  async subscribe(topic: string, handler: MqttMessageHandler, timeoutMs = 5000): Promise<() => Promise<void>> {
    if (!this.stream || this._status.state !== 'connected') {
      throw new Error('MQTT broker is not connected.')
    }
    let set = this.topicHandlers.get(topic)
    const first = !set
    if (!set) {
      set = new Set()
      this.topicHandlers.set(topic, set)
    }
    set.add(handler)
    let inFlight = this.pendingSubscribes.get(topic)
    if (first) {
      const id = this.allocPacketId()
      const sub = this.sendWithAck(id, encodeSubscribe(id, topic), timeoutMs, `SUBACK for ${topic}`).finally(() => {
        if (this.pendingSubscribes.get(topic) === sub) this.pendingSubscribes.delete(topic)
      })
      this.pendingSubscribes.set(topic, sub)
      inFlight = sub
    }
    if (inFlight) {
      try {
        await inFlight
      } catch (error) {
        set.delete(handler)
        if (set.size === 0) this.topicHandlers.delete(topic)
        throw error
      }
    }
    let removed = false
    return async () => {
      if (removed) return
      removed = true
      const current = this.topicHandlers.get(topic)
      if (!current) return
      current.delete(handler)
      if (current.size === 0) {
        this.topicHandlers.delete(topic)
        if (this.stream && this._status.state === 'connected') {
          const id = this.allocPacketId()
          await this.stream.write(encodeUnsubscribe(id, topic)).catch(() => undefined)
        }
      }
    }
  }

  private allocPacketId(): number {
    const id = this.nextPacketId
    this.nextPacketId = this.nextPacketId >= 0xffff ? 1 : this.nextPacketId + 1
    return id
  }

  private sendWithAck(packetId: number, packet: Uint8Array, timeoutMs: number, what: string): Promise<void> {
    const stream = this.stream
    if (!stream) return Promise.reject(new Error('MQTT broker is not connected.'))
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingAcks.delete(packetId)
        reject(new Error(`Timed out waiting for ${what}`))
      }, timeoutMs)
      this.pendingAcks.set(packetId, { resolve, reject, timer })
      stream.write(packet).catch((err) => {
        clearTimeout(timer)
        this.pendingAcks.delete(packetId)
        reject(err instanceof Error ? err : new Error(String(err)))
      })
    })
  }

  private handleBytes(chunk: Uint8Array): void {
    let packets: MqttPacket[]
    try {
      packets = this.decoder.push(chunk)
    } catch (error) {
      this.handleDrop(error instanceof Error ? error.message : String(error))
      return
    }
    for (const pkt of packets) this.dispatch(pkt)
  }

  private dispatch(pkt: MqttPacket): void {
    switch (pkt.kind) {
      case 'connack': {
        const waiter = this.connackWaiter
        if (!waiter) return
        clearTimeout(waiter.timer)
        this.connackWaiter = undefined
        if (pkt.returnCode === 0) waiter.resolve()
        else waiter.reject(new Error(connackErrorText(pkt.returnCode)))
        break
      }
      case 'suback': {
        const ack = this.pendingAcks.get(pkt.packetId)
        if (!ack) return
        clearTimeout(ack.timer)
        this.pendingAcks.delete(pkt.packetId)
        if (pkt.returnCodes.some((rc) => rc === 0x80)) ack.reject(new Error('MQTT broker rejected subscription'))
        else ack.resolve()
        break
      }
      case 'unsuback':
      case 'puback': {
        const ack = this.pendingAcks.get(pkt.packetId)
        if (!ack) return
        clearTimeout(ack.timer)
        this.pendingAcks.delete(pkt.packetId)
        ack.resolve()
        break
      }
      case 'publish': {
        const listeners = this.topicHandlers.get(pkt.topic)
        if (listeners) listeners.forEach((h) => h(pkt.topic, pkt.payload))
        break
      }
      case 'pingresp':
        break
    }
  }

  private handleDrop(reason: string): void {
    this.teardownStream(false)
    this.topicHandlers.clear()
    this.setStatus({ state: 'disconnected', ...(this._status.label ? { label: this._status.label } : {}), error: reason })
  }

  private teardownStream(intentional: boolean): void {
    this.connectGen++
    if (this.pingTimer !== undefined) {
      clearInterval(this.pingTimer)
      this.pingTimer = undefined
    }
    this.offData?.()
    this.offClosed?.()
    this.offData = undefined
    this.offClosed = undefined
    const s = this.stream
    this.stream = undefined
    s?.close()
    const err = new Error(intentional ? 'MQTT client disconnected' : 'MQTT broker connection lost')
    if (this.connackWaiter) {
      clearTimeout(this.connackWaiter.timer)
      const w = this.connackWaiter
      this.connackWaiter = undefined
      w.reject(err)
    }
    for (const ack of this.pendingAcks.values()) {
      clearTimeout(ack.timer)
      ack.reject(err)
    }
    this.pendingAcks.clear()
    this.pendingSubscribes.clear()
    this.decoder.reset()
  }

  private setStatus(next: MqttBrokerStatus): void {
    this._status = next
    this.statusHandlers.forEach((h) => h(next))
  }
}
