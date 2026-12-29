import { describe, expect, it, vi } from 'vitest'
import { bundledLinkDefinitions } from '../definitions'
import type { OpenSpec } from './types'
import { WebBluetoothPlatform } from './webBluetooth'
import type { WebBluetooth } from './webBluetooth'

const defs = bundledLinkDefinitions()
const { service, session, logs } = defs.gatt
const spec: OpenSpec = { service, write: session, notify: [session], optional: [logs] }

const FIRST = 0x40
const LAST = 0x80

class Target {
  private readonly listeners = new Map<string, Set<(event: { target: unknown }) => void>>()
  addEventListener(type: string, listener: (event: { target: unknown }) => void): void {
    this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener))
  }
  removeEventListener(type: string, listener: (event: { target: unknown }) => void): void {
    this.listeners.get(type)?.delete(listener)
  }
  fire(type: string): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener({ target: this })
  }
}

class Characteristic extends Target {
  readonly uuid: string
  readonly properties = { write: true, writeWithoutResponse: true, notify: true, indicate: false }
  readonly written: Uint8Array[] = []
  value?: DataView
  /** Called at every write, before it resolves. */
  onWrite: () => void = () => undefined
  constructor(uuid: number) {
    super()
    this.uuid = `0000${uuid.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`
  }
  async writeValueWithoutResponse(value: Uint8Array): Promise<void> {
    this.written.push(value.slice())
    this.onWrite()
  }
  writeValueWithResponse(value: Uint8Array): Promise<void> {
    return this.writeValueWithoutResponse(value)
  }
  async startNotifications(): Promise<void> {}
  notifies(...bytes: number[]): void {
    this.value = new DataView(Uint8Array.from(bytes).buffer)
    this.fire('characteristicvaluechanged')
  }
}

/** A board with the session's and the logs' characteristic, opened. */
const openBoard = async () => {
  const sessionChar = new Characteristic(session)
  const logsChar = new Characteristic(logs)
  const device = Object.assign(new Target(), {
    id: 'b1',
    gatt: {
      connected: false,
      async connect() {
        this.connected = true
        return this
      },
      disconnect() {
        this.connected = false
      },
      getPrimaryService: async () => ({ getCharacteristics: async () => [sessionChar, logsChar] }),
    },
  })
  const platform = new WebBluetoothPlatform(defs, { requestDevice: async () => device } as unknown as WebBluetooth)
  const frames: { characteristic: number; frame: Uint8Array }[] = []
  const dropped: string[] = []
  const channel = await platform.open(await platform.requestDevice(), spec, {
    onFrame: (characteristic, frame) => frames.push({ characteristic, frame }),
    onDropped: (_, reason) => dropped.push(reason),
    onClosed: () => undefined,
  })
  return { device, sessionChar, logsChar, channel, frames, dropped }
}

const filled = (length: number, value: number) => new Uint8Array(length).fill(value)

describe('WebBluetoothPlatform', () => {
  it('writes a short frame as one packet, marked first and last', async () => {
    const { channel, sessionChar } = await openBoard()

    await channel.write(Uint8Array.of(1, 2, 3))

    expect(sessionChar.written).toEqual([Uint8Array.of(FIRST | LAST, 1, 2, 3)])
  })

  it('cuts the longest frame into packets of at most 512 bytes', async () => {
    const { channel, sessionChar } = await openBoard()

    await channel.write(filled(512, 7))

    expect(sessionChar.written.map((p) => [p.length, p[0]])).toEqual([[512, FIRST], [2, LAST | 1]])
  })

  it('does not mix the packets of two frames written at once', async () => {
    const { channel, sessionChar } = await openBoard()

    await Promise.all([channel.write(filled(512, 1)), channel.write(filled(512, 2))])

    expect(sessionChar.written.map((p) => [p[0], p[1]])).toEqual([[FIRST, 1], [LAST | 1, 1], [FIRST, 2], [LAST | 1, 2]])
  })

  it('drops a connection whose services never come, so the next attempt starts a new one', async () => {
    vi.useFakeTimers()
    try {
      const gatt = { connected: false, connects: 0, async connect() { this.connected = true; this.connects++; return this }, disconnect() { this.connected = false }, getPrimaryService: () => new Promise(() => undefined) }
      const device = Object.assign(new Target(), { id: 'b1', gatt })
      const platform = new WebBluetoothPlatform(defs, { requestDevice: async () => device } as unknown as WebBluetooth)
      const ref = await platform.requestDevice()
      const open = () => platform.open(ref, spec, { onFrame: () => undefined, onDropped: () => undefined, onClosed: () => undefined })
      for (const attempt of [1, 2]) {
        const failed = expect(open()).rejects.toThrow('did not tell its services')
        await vi.advanceTimersByTimeAsync(10_000)
        await failed
        expect(gatt.connected).toBe(false)
        expect(gatt.connects).toBe(attempt)
      }
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives up a frame when the link closes between its packets', async () => {
    const { channel, sessionChar, device } = await openBoard()
    sessionChar.onWrite = () => device.fire('gattserverdisconnected')

    await expect(channel.write(filled(512, 1))).rejects.toThrow('The link closed')

    expect(sessionChar.written).toHaveLength(1)
  })

  it('joins the packets of each characteristic apart, also when they come in turns', async () => {
    const { sessionChar, logsChar, frames, dropped } = await openBoard()

    sessionChar.notifies(FIRST, 1, 2)
    logsChar.notifies(FIRST, 7)
    logsChar.notifies(1, 8)
    expect(frames).toEqual([])
    sessionChar.notifies(LAST | 1, 3)
    logsChar.notifies(LAST | 2, 9)

    expect(frames).toEqual([
      { characteristic: session, frame: Uint8Array.of(1, 2, 3) },
      { characteristic: logs, frame: Uint8Array.of(7, 8, 9) },
    ])
    expect(dropped).toEqual([])
  })

  it('tells of a frame with a packet missing and takes the next one', async () => {
    const { sessionChar, frames, dropped } = await openBoard()

    sessionChar.notifies(FIRST, 1)
    sessionChar.notifies(LAST | 2, 3)
    sessionChar.notifies(FIRST | LAST, 4)

    expect(dropped).toEqual(['packet 2 where 1 was expected'])
    expect(frames).toEqual([{ characteristic: session, frame: Uint8Array.of(4) }])
  })
})
