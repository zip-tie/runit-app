import { structOffset } from '../catalog/structCodec'
import type { LinkDefinitions } from '../definitions'
import {
  mqttLogsTopic,
  mqttMac,
  mqttSessionTopic,
  mqttTelemetryTopic,
  randomSessionId,
} from '../protocol/mqtt'
import type { MqttClient } from './mqttClient'
import type { BleChannel, BleDeviceRef, BlePlatform, OpenHandlers, OpenSpec } from './types'

export {
  MQTT_PROVIDER_IDS,
  MQTT_PROVIDER_OPS,
  MQTT_TOPIC_WIRE_SIZE,
  mqttBridgeTopic,
  mqttLogsTopic,
  mqttMac,
  mqttSessionFilter,
  mqttSessionTopic,
  mqttTelemetryTopic,
  randomSessionId,
} from '../protocol/mqtt'
export { SwitchablePlatform } from './switchablePlatform'
export type { TransportKind } from './switchablePlatform'

/*
 * `BlePlatform` implementation over MQTT (`MqttClient`), so `RunitLink`, `Services`, `Watches`, `ErrorLog` and every screen
 * work identically over MQTT as they do over BLE.
 *
 * A message is one whole runIT frame, as `provider_mqtt` publishes it. Self-echo is dropped by comparing `cmd_hdr_t.src`
 * against the client's source ID (`0xF0..0xFC`).
 */

const FRAME_SRC_OFFSET = structOffset('cmd_hdr_t', 'src')

export interface MqttPlatformOptions {
  /** Optional hook called by `open()` when the broker is not connected yet (auto-connects before opening the session). */
  readonly ensureConnected?: () => Promise<void>
  /** The board `requestDevice()` names: its address (any form `mqttMac` reads) and its name for the screens. */
  readonly getBoard?: () => { readonly address: string | undefined; readonly name: string }
  /** The id of a session (default `randomSessionId`). */
  readonly sessionId?: () => string
}

/** What `requestDevice()` names a board by: its address, as its topics write it. */
const DEVICE_PREFIX = 'mqtt:'

/** The Bluetooth address (`AA:BB:CC:DD:EE:FF`) of the board `device` names, when it is one of this platform's. */
export const mqttDeviceAddress = (device: BleDeviceRef | undefined): string | undefined =>
  (device?.id.startsWith(DEVICE_PREFIX) ? mqttMac(device.id.slice(DEVICE_PREFIX.length))?.toUpperCase().match(/../g)?.join(':') : undefined)

export class MqttPlatform implements BlePlatform {
  readonly available = true

  constructor(
    private readonly client: MqttClient,
    private readonly defs: LinkDefinitions,
    private readonly options: MqttPlatformOptions = {},
  ) {}

  /** The board is its address: `mqtt:{mac}`. */
  async requestDevice(): Promise<BleDeviceRef> {
    const board = this.options.getBoard?.()
    const mac = mqttMac(board?.address)
    if (!mac) throw new Error("The board's address is not known: connect it once over Bluetooth, or enter it.")
    return { id: `${DEVICE_PREFIX}${mac}`, name: board?.name || mac }
  }

  async knownDevices(): Promise<readonly BleDeviceRef[]> {
    return []
  }

  async open(device: BleDeviceRef, spec: OpenSpec, handlers: OpenHandlers): Promise<BleChannel> {
    if (!this.client.connected) {
      if (this.options.ensureConnected) await this.options.ensureConnected()
      if (!this.client.connected) throw new Error('Connect to an MQTT broker first.')
    }

    const mac = mqttMac(device.id.replace(DEVICE_PREFIX, ''))
    if (!mac) throw new Error("The board's address is not known: connect it once over Bluetooth, or enter it.")
    const sessionTopic = mqttSessionTopic(mac, (this.options.sessionId ?? randomSessionId)())
    const logsTopic = mqttLogsTopic(mac)
    const telemetryTopic = mqttTelemetryTopic(mac)
    const wantLogs = spec.optional?.includes(this.defs.gatt.logs) ?? false
    const wantTelemetry = spec.optional?.includes(this.defs.gatt.telemetry) ?? false

    const unsubs: (() => Promise<void>)[] = []
    let clientSrc: number | undefined
    let closed = false

    const cleanup = async () => {
      offStatus()
      const list = unsubs.splice(0, unsubs.length)
      await Promise.all(list.map((u) => u().catch(() => undefined)))
    }

    const offStatus = this.client.onStatus((status) => {
      if (closed) return
      if (status.state === 'disconnected') {
        closed = true
        void cleanup()
        handlers.onClosed(status.error ?? 'MQTT broker disconnected')
      }
    })

    try {
      unsubs.push(await this.client.subscribe(sessionTopic, (_topic, payload) => {
        if (closed || payload.length < this.defs.frameHead) return
        const src = payload[FRAME_SRC_OFFSET]!
        // Drop our own frames echoed back by the MQTT 3.1.1 broker on the session topic.
        if (clientSrc !== undefined) {
          if (src === clientSrc) return
        } else if (src >= this.defs.src.clientFirst && src <= this.defs.src.clientLast) {
          return
        }
        handlers.onFrame(this.defs.gatt.session, payload)
      }))
      if (wantLogs) {
        unsubs.push(await this.client.subscribe(logsTopic, (_topic, payload) => {
          if (!closed && payload.length > 0) handlers.onFrame(this.defs.gatt.logs, payload)
        }))
      }
      if (wantTelemetry) {
        unsubs.push(await this.client.subscribe(telemetryTopic, (_topic, payload) => {
          if (!closed && payload.length > 0) handlers.onFrame(this.defs.gatt.telemetry, payload)
        }))
      }
    } catch (error) {
      closed = true
      await cleanup()
      throw error
    }

    return {
      write: async (frame: Uint8Array) => {
        if (closed) throw new Error('MQTT session channel is closed.')
        if (frame.length >= this.defs.frameHead) clientSrc = frame[FRAME_SRC_OFFSET]!
        await this.client.publish(sessionTopic, frame)
      },
      close: async () => {
        if (closed) return
        closed = true
        await cleanup()
      },
    }
  }
}
