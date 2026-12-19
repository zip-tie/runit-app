import { describe, expect, it, vi } from 'vitest'
import { MqttClient, type MqttByteStream } from './mqttClient'
import { encodePublish, MQTT_PACKET, MqttPacketDecoder } from './mqttCodec'

function makeFakeStream() {
  const dataHandlers = new Set<(chunk: Uint8Array) => void>()
  const closeHandlers = new Set<(reason?: string) => void>()
  const written: Uint8Array[] = []
  const stream: MqttByteStream = {
    write: vi.fn(async (data: Uint8Array) => {
      written.push(data)
    }),
    onData: (handler) => {
      dataHandlers.add(handler)
      return () => dataHandlers.delete(handler)
    },
    onClosed: (handler) => {
      closeHandlers.add(handler)
      return () => closeHandlers.delete(handler)
    },
    close: vi.fn(),
  }
  return {
    stream,
    written,
    push(bytes: Uint8Array) {
      for (const h of dataHandlers) h(bytes)
    },
    connack(returnCode = 0) {
      this.push(Uint8Array.of(MQTT_PACKET.CONNACK << 4, 2, 0x00, returnCode))
    },
    suback(packetId: number, returnCode = 0x00) {
      this.push(Uint8Array.of(MQTT_PACKET.SUBACK << 4, 3, (packetId >>> 8) & 0xff, packetId & 0xff, returnCode))
    },
    packetIdOf(bytes: Uint8Array): number {
      return (bytes[2]! << 8) | bytes[3]!
    },
  }
}

describe('MqttClient', () => {
  it('connects, publishes, subscribes, dispatches messages and unsubscribes on last handler', async () => {
    vi.useFakeTimers()
    const fake = makeFakeStream()
    const client = new MqttClient()

    const connecting = client.connect(async () => fake.stream, { clientId: 'test', keepAliveSec: 0 })
    await Promise.resolve()
    expect(fake.written).toHaveLength(1)
    expect(fake.written[0]![0]).toBe(MQTT_PACKET.CONNECT << 4)
    fake.connack(0)
    await connecting
    expect(client.connected).toBe(true)

    await client.publish('runit/tx', new Uint8Array([1, 2]))
    expect(fake.written.at(-1)![0]).toBe(MQTT_PACKET.PUBLISH << 4)

    const received: Uint8Array[] = []
    const subPromise = client.subscribe('runit/rx', (_t, payload) => received.push(payload))
    await Promise.resolve()
    const subPkt = fake.written.at(-1)!
    expect(subPkt[0]).toBe((MQTT_PACKET.SUBSCRIBE << 4) | 0x02)
    fake.suback(fake.packetIdOf(subPkt), 0x00)
    const unsubscribe = await subPromise

    fake.push(encodePublish('runit/rx', new Uint8Array([9, 8])))
    expect(received).toEqual([new Uint8Array([9, 8])])

    await unsubscribe()
    expect(fake.written.at(-1)![0]).toBe((MQTT_PACKET.UNSUBSCRIBE << 4) | 0x02)
    await client.disconnect()
    expect(client.connected).toBe(false)
  })

  it('rejects on CONNACK error code and CONNACK timeout', async () => {
    vi.useFakeTimers()
    const fake = makeFakeStream()
    const client = new MqttClient()

    const badAuth = client.connect(async () => fake.stream, { keepAliveSec: 0 })
    const badAuthAssertion = expect(badAuth).rejects.toThrow(/username or password/i)
    await Promise.resolve()
    fake.connack(4)
    await badAuthAssertion
    expect(client.connected).toBe(false)

    const fake2 = makeFakeStream()
    const timeoutConn = client.connect(async () => fake2.stream, { keepAliveSec: 0, timeoutMs: 200 })
    const timeoutAssertion = expect(timeoutConn).rejects.toThrow(/CONNACK/i)
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(200)
    await timeoutAssertion
    expect(client.connected).toBe(false)
  })

  it('closes a late stream and rejects connect() if disconnect() was called during openStream()', async () => {
    vi.useFakeTimers()
    const fake = makeFakeStream()
    const client = new MqttClient()

    let resolveStream!: (s: MqttByteStream) => void
    const pendingStream = new Promise<MqttByteStream>((resolve) => {
      resolveStream = resolve
    })

    const connecting = client.connect(() => pendingStream, { keepAliveSec: 0 })
    const assertion = expect(connecting).rejects.toThrow(/disconnected/i)

    await client.disconnect()
    resolveStream(fake.stream)
    await assertion

    expect(fake.stream.close).toHaveBeenCalledTimes(1)
    expect(fake.written).toHaveLength(0)
    expect(client.connected).toBe(false)
  })

  it('makes concurrent subscribe() calls wait for SUBACK and removes all handlers if rejected', async () => {
    vi.useFakeTimers()
    const fake = makeFakeStream()
    const client = new MqttClient()

    const connecting = client.connect(async () => fake.stream, { keepAliveSec: 0 })
    await Promise.resolve()
    fake.connack(0)
    await connecting

    const h1 = vi.fn()
    const h2 = vi.fn()
    const p1 = client.subscribe('runit/shared', h1)
    const p2 = client.subscribe('runit/shared', h2)
    const a1 = expect(p1).rejects.toThrow(/rejected/i)
    const a2 = expect(p2).rejects.toThrow(/rejected/i)

    let p2Settled = false
    void p2.then(
      () => { p2Settled = true },
      () => { p2Settled = true },
    )
    await Promise.resolve()
    await Promise.resolve()
    expect(p2Settled).toBe(false)

    const subPkt = fake.written.at(-1)!
    fake.suback(fake.packetIdOf(subPkt), 0x80)
    await Promise.all([a1, a2])

    // Neither handler should receive publishes after rejected SUBACK
    fake.push(encodePublish('runit/shared', new Uint8Array([1])))
    expect(h1).not.toHaveBeenCalled()
    expect(h2).not.toHaveBeenCalled()

    // Ensure decoder helper stays clean
    expect(new MqttPacketDecoder().push(new Uint8Array(0))).toEqual([])
  })
})
