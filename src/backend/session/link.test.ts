import { describe, expect, it, vi } from 'vitest'
import { bundledLinkDefinitions, bundledServiceCatalog } from '../definitions'
import { decodeFrame, encodeControl, encodeFrame, encodeHello } from '../protocol/frame'
import { fragment, Reassembler } from '../transport/framing'
import type { BleChannel, BlePlatform, OpenHandlers } from '../transport/types'
import { RunitLink } from './link'

function makeFakePlatform(options: { autoAnswerHello?: boolean } = {}) {
  const defs = bundledLinkDefinitions()
  const catalog = bundledServiceCatalog()
  const channels: {
    handlers: OpenHandlers
    written: Uint8Array[]
    close: ReturnType<typeof vi.fn>
    reassembler: Reassembler
    answerHello: boolean
  }[] = []

  const sendToLink = (ch: (typeof channels)[number], characteristic: number, frame: Uint8Array) => {
    if (characteristic === defs.gatt.session) {
      for (const p of fragment(defs, frame, 512)) ch.handlers.onPacket(characteristic, p)
    } else {
      ch.handlers.onPacket(characteristic, frame)
    }
  }

  const platform: BlePlatform = {
    available: true,
    requestDevice: vi.fn(async () => ({ id: 'b1', name: 'Board' })),
    knownDevices: vi.fn(async () => []),
    open: vi.fn(async (_device, _spec, handlers) => {
      const ch = {
        handlers,
        written: [] as Uint8Array[],
        close: vi.fn(async () => {}),
        reassembler: new Reassembler(defs),
        answerHello: options.autoAnswerHello ?? true,
      }
      channels.push(ch)

      const channel: BleChannel = {
        write: async (packet) => {
          ch.written.push(packet)
          const res = ch.reassembler.push(packet)
          if (!res || !('frame' in res)) return
          const frame = decodeFrame(defs, res.frame)
          if (!frame) return
          if (frame.kind === defs.kind.control && frame.data[0] === defs.control.hello && ch.answerHello) {
            queueMicrotask(() => {
              sendToLink(ch, defs.gatt.session, encodeHello(defs, { id: 1, bootId: 0x11223344, buildId: 0x55667788 }))
            })
          } else if (frame.kind === defs.kind.request) {
            const peersKey = catalog.service('SESSION').key
            if (frame.key === peersKey) {
              queueMicrotask(() => {
                sendToLink(
                  ch,
                  defs.gatt.session,
                  encodeFrame(defs, { kind: defs.kind.answer, src: 1, key: frame.key, seq: frame.seq }, new Uint8Array([0])),
                )
              })
            } else {
              queueMicrotask(() => {
                sendToLink(
                  ch,
                  defs.gatt.session,
                  encodeFrame(defs, { kind: defs.kind.answer, src: 1, key: frame.key, seq: frame.seq }, new Uint8Array([0xde, 0xad])),
                )
              })
            }
          }
        },
        close: ch.close,
      }
      return channel
    }),
  }

  return { defs, platform, channels, sendToLink }
}

describe('RunitLink', () => {
  it('connects, handles request/response, emits raw logs stream and sends NO_SESSION on disconnect', async () => {
    vi.useFakeTimers()
    const fake = makeFakePlatform()
    const link = new RunitLink(fake.platform, { reconnect: { openTimeoutMs: 500, delaysMs: [0], maxAttempts: 1 } })

    const logs: Uint8Array[] = []
    link.on('logs', (data) => logs.push(data))

    await link.connect({ id: 'b1', name: 'Board' })
    expect(link.state).toBe('connected')
    expect(link.session?.boardId).toBe(1)

    const answer = await link.request({ key: 99, body: new Uint8Array([1, 2]) })
    expect(answer).toEqual(new Uint8Array([0xde, 0xad]))

    const ch = fake.channels[0]!
    fake.sendToLink(
      ch,
      fake.defs.gatt.logs,
      encodeFrame(fake.defs, { kind: fake.defs.kind.push, src: 1, key: fake.defs.streams.logs, seq: 1 }, new Uint8Array([0x41, 0x42])),
    )
    expect(logs).toEqual([new Uint8Array([0x41, 0x42])])

    await link.disconnect()
    expect(link.state).toBe('idle')
    expect(ch.close).toHaveBeenCalledTimes(1)
    const lastFrame = ch.written.at(-1)!
    const decodedLast = decodeFrame(fake.defs, lastFrame.subarray(1))!
    expect(decodedLast.kind).toBe(fake.defs.kind.control)
    expect(decodedLast.data[0]).toBe(fake.defs.control.noSession)
  })

  it('does not let a stale reopenSession() failure recycle a newer connection', async () => {
    vi.useFakeTimers()
    const fake = makeFakePlatform()
    const link = new RunitLink(fake.platform, { reconnect: { openTimeoutMs: 500, delaysMs: [0], maxAttempts: 1 } })

    await link.connect({ id: 'b1', name: 'Board' })
    const ch1 = fake.channels[0]!
    // Stop answering HELLO on ch1 so reopenSession() stalls and times out
    ch1.answerHello = false
    fake.sendToLink(ch1, fake.defs.gatt.session, encodeControl(fake.defs, 1, fake.defs.control.noSession))
    expect(link.state).toBe('reconnecting')

    // Disconnect ch1 and connect a brand new channel before ch1's reopenSession() times out
    await link.disconnect()
    await link.connect({ id: 'b1', name: 'Board' })
    expect(link.state).toBe('connected')
    const ch2 = fake.channels[1]!

    // Advance past old openTimeoutMs (500ms) + retry margin
    await vi.advanceTimersByTimeAsync(1000)

    // ch2 must remain connected and unclosed
    expect(link.state).toBe('connected')
    expect(ch2.close).not.toHaveBeenCalled()

    await link.disconnect()
  })
})
