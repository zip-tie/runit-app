import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions } from '../definitions'
import type { MqttClient, MqttMessageHandler } from './mqttClient'
import { mqttDeviceAddress, MqttPlatform } from './mqttPlatform'

const defs = bundledLinkDefinitions()
const { service, session, logs } = defs.gatt
const APP = defs.src.clientFirst
const BOARD = 1

/** A frame of `length` bytes from `src` (the header's second byte). */
const frameOf = (src: number, length: number) => {
  const frame = new Uint8Array(length).fill(7)
  frame[1] = src
  return frame
}

const openBoard = async () => {
  const topics = new Map<string, MqttMessageHandler>()
  const published: Uint8Array[] = []
  const client = {
    connected: true,
    onStatus: () => () => undefined,
    subscribe: async (topic: string, handler: MqttMessageHandler) => {
      topics.set(topic, handler)
      return async () => undefined
    },
    publish: async (_topic: string, payload: Uint8Array) => {
      published.push(payload)
    },
  } as unknown as MqttClient
  const frames: { characteristic: number; frame: Uint8Array }[] = []
  const channel = await new MqttPlatform(client, defs, { sessionId: () => 's1' }).open(
    { id: 'mqtt:aabbccddeeff' },
    { service, write: session, notify: [session], optional: [logs] },
    { onFrame: (characteristic, frame) => frames.push({ characteristic, frame }), onDropped: () => undefined, onClosed: () => undefined },
  )
  const says = (part: string, payload: Uint8Array) => {
    const topic = [...topics.keys()].find((t) => t.includes(part))!
    topics.get(topic)!(topic, payload)
  }
  return { channel, published, frames, says }
}

describe('MqttPlatform', () => {
  it('publishes a frame as one message, as it is', async () => {
    const { channel, published } = await openBoard()
    const frame = frameOf(APP, defs.frameMax)

    await channel.write(frame)

    expect(published).toEqual([frame])
  })

  it('gives a message as one frame, the longest too', async () => {
    const { frames, says } = await openBoard()

    says('s1', frameOf(BOARD, defs.frameMax))
    says('logs', frameOf(BOARD, 9))

    expect(frames).toEqual([
      { characteristic: session, frame: frameOf(BOARD, defs.frameMax) },
      { characteristic: logs, frame: frameOf(BOARD, 9) },
    ])
  })

  it('drops its own frames, which the broker sends back', async () => {
    const { channel, frames, says } = await openBoard()
    await channel.write(frameOf(APP, 9))

    says('s1', frameOf(APP, 9))

    expect(frames).toEqual([])
  })
})

describe('the address of the board of a session', () => {
  it('is the one its topics are named by', () => {
    expect(mqttDeviceAddress({ id: 'mqtt:aabbccddeeff' })).toBe('AA:BB:CC:DD:EE:FF')
  })

  it('is none of a device another platform names, nor of none', () => {
    expect(mqttDeviceAddress({ id: 'blue:aabbccddeeff' })).toBeUndefined()
    expect(mqttDeviceAddress({ id: 'mqtt:pump' })).toBeUndefined()
    expect(mqttDeviceAddress(undefined)).toBeUndefined()
  })
})
