import { describe, expect, it, vi } from 'vitest'
import { bundledLinkDefinitions, bundledServiceCatalog } from '../definitions'
import { decodeFrame, decodeHello, encodeFrame, encodeHello } from '../protocol/frame'
import type { Hello } from '../protocol/frame'
import type { BleChannel, BlePlatform, OpenHandlers } from '../transport/types'
import { RunitLink } from './link'
import type { LinkStatus } from './link'

const BOARD = { id: 1, bootId: 0x11223344, buildId: 0x55667788 }

/** A platform whose board follows the hello's rules (sys_session.md "Flow") and answers requests on an open session only. */
function makeFakePlatform() {
  const defs = bundledLinkDefinitions()
  const catalog = bundledServiceCatalog()
  const channels: {
    handlers: OpenHandlers
    written: Uint8Array[]
    close: ReturnType<typeof vi.fn>
    answerHello: boolean
    /** The session is open at the board. */
    open: boolean
    /** The board ends the connection after a SYS BYE. */
    leaves: boolean
  }[] = []

  const sendToLink = (ch: (typeof channels)[number], characteristic: number, frame: Uint8Array) => {
    ch.handlers.onFrame(characteristic, frame)
  }
  const boardHello = (ch: (typeof channels)[number], hello: Pick<Hello, 'peerBootId' | 'open'> & Partial<Hello>) =>
    sendToLink(ch, defs.gatt.session, encodeHello(defs, { ...BOARD, ...hello }))
  /** The hellos the link wrote, in order. */
  const hellos = (ch: (typeof channels)[number]): Hello[] =>
    ch.written.flatMap((bytes) => {
      const frame = decodeFrame(defs, bytes)
      return (frame && decodeHello(defs, frame)) ?? []
    })

  const bye = catalog.command(catalog.service('SYS'), 'BYE')
  const isBye = (bytes: Uint8Array): boolean => {
    const frame = decodeFrame(defs, bytes)
    return frame?.kind === defs.kind.request && frame.key === defs.keys.sys && frame.data[0] === defs.dir.write && frame.data[1] === bye.op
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
        answerHello: true,
        open: false,
        leaves: true,
      }
      channels.push(ch)

      const channel: BleChannel = {
        write: async (bytes) => {
          ch.written.push(bytes)
          const frame = decodeFrame(defs, bytes)
          if (!frame) return
          const hello = decodeHello(defs, frame)
          if (hello && ch.answerHello) {
            ch.open = hello.peerBootId === BOARD.bootId
            const open = ch.open
            if (!hello.open || !open) queueMicrotask(() => boardHello(ch, { peerBootId: hello.bootId, open }))
          } else if (frame.kind === defs.kind.request && ch.open) {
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
                if (isBye(bytes) && ch.leaves) ch.handlers.onClosed('The board disconnected.')
              })
            }
          }
        },
        close: ch.close,
      }
      return channel
    }),
  }

  return { defs, platform, channels, sendToLink, boardHello, hellos, isBye }
}

describe('RunitLink', () => {
  const options = { reconnect: { openTimeoutMs: 5000, delaysMs: [0], maxAttempts: 1 } }
  const device = { id: 'b1', name: 'Board' }

  it('opens the session with a hello that names the board, before its first request', async () => {
    const fake = makeFakePlatform()
    const link = new RunitLink(fake.platform, options)
    await link.connect(device)

    const ch = fake.channels[0]!
    const [first, second, ...more] = fake.hellos(ch)
    expect(first).toMatchObject({ id: link.clientId, buildId: 0, peerBootId: 0, open: false })
    expect(first!.bootId).toBeGreaterThan(0)
    expect(second).toEqual({ ...first, peerBootId: BOARD.bootId, open: true })
    expect(more).toEqual([])
    expect(ch.written.map((bytes) => decodeFrame(fake.defs, bytes)!.kind)).toEqual([fake.defs.kind.control, fake.defs.kind.control, fake.defs.kind.request])
    expect(link.session).toMatchObject({ boardId: BOARD.id, bootId: BOARD.bootId, buildId: BOARD.buildId })
    await link.disconnect()
  })

  it('names the board it knows when the link comes back, so the session needs no second hello', async () => {
    const fake = makeFakePlatform()
    const link = new RunitLink(fake.platform, options)
    await link.connect(device)
    fake.channels[0]!.handlers.onClosed('out of range')
    await vi.waitFor(() => expect(link.state).toBe('connected'))

    const [before] = fake.hellos(fake.channels[0]!)
    expect(fake.hellos(fake.channels[1]!)).toEqual([{ ...before, peerBootId: BOARD.bootId, open: false }])
    await link.disconnect()
  })

  it('answers a hello that does not name it while the session opens, and opens on the one that does', async () => {
    const fake = makeFakePlatform()
    const link = new RunitLink(fake.platform, options)
    const connecting = link.connect(device)
    await vi.waitFor(() => expect(fake.channels).toHaveLength(1))
    const ch = fake.channels[0]!
    ch.answerHello = false // the board has not heard this client yet: what it says is its own first hello
    await vi.waitFor(() => expect(fake.hellos(ch)).toHaveLength(1))
    fake.boardHello(ch, { peerBootId: 0, open: false })
    expect(fake.hellos(ch)[1]).toMatchObject({ peerBootId: BOARD.bootId, open: false })
    expect(link.session).toBeUndefined()
    expect(link.state).toBe('connecting')

    ch.open = true
    fake.boardHello(ch, { peerBootId: fake.hellos(ch)[0]!.bootId, open: true })
    await connecting
    expect(fake.hellos(ch)).toHaveLength(2) // the board is open: nothing more to say
    await link.disconnect()
  })

  it.each([
    ['the board restarted', 7, 'The board restarted.'],
    ['the board ended its side', BOARD.bootId, 'The board ended the session.'],
  ])('opens the session again when %s', async (_name, bootId, reason) => {
    const fake = makeFakePlatform()
    const link = new RunitLink(fake.platform, options)
    await link.connect(device)
    const ch = fake.channels[0]!
    const said = fake.hellos(ch).length
    const statuses: LinkStatus[] = []
    link.onStatus((status) => statuses.push(status))
    fake.boardHello(ch, { bootId, peerBootId: 0, open: false })
    expect(statuses).toEqual([{ state: 'reconnecting', reason, attempt: 0 }])
    await vi.waitFor(() => expect(link.state).toBe('connected'))
    expect(fake.hellos(ch)[said]).toMatchObject({ peerBootId: bootId, open: false })
    expect(fake.channels).toHaveLength(1) // on the same channel
    await link.disconnect()
  })

  it.each([
    ['is silent', false, /did not open a session within 5000 ms/],
    ['says hello but never names this client', true, /another app is probably connected/],
  ])('gives up on a board that %s', async (_case, heard, reason) => {
    vi.useFakeTimers()
    try {
      const fake = makeFakePlatform()
      const open = fake.platform.open
      fake.platform.open = async (...args) => {
        const channel = await open(...args)
        fake.channels.at(-1)!.answerHello = false
        return channel
      }
      const link = new RunitLink(fake.platform, options)
      const refused = expect(link.connect(device)).rejects.toThrow(reason)
      await vi.advanceTimersByTimeAsync(1000)
      if (heard) fake.boardHello(fake.channels[0]!, { peerBootId: 0, open: false })
      await vi.advanceTimersByTimeAsync(60_000)
      await refused
      expect(link.session).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the session through the other hellos of the board', async () => {
    const fake = makeFakePlatform()
    const link = new RunitLink(fake.platform, options)
    await link.connect(device)
    const ch = fake.channels[0]!
    const [me] = fake.hellos(ch)
    const said = ch.written.length

    fake.boardHello(ch, { peerBootId: me!.bootId, open: true }) // said twice
    expect(ch.written).toHaveLength(said)
    fake.boardHello(ch, { id: 9, peerBootId: me!.bootId, open: true }) // another id
    expect(link.session?.boardId).toBe(9)
    expect(ch.written).toHaveLength(said)
    fake.boardHello(ch, { id: 9, peerBootId: me!.bootId, open: false }) // the hello that opens the board's side was lost
    expect(ch.written).toHaveLength(said + 1)
    expect(fake.hellos(ch).at(-1)).toEqual({ ...me, peerBootId: BOARD.bootId, open: true })
    expect(link.state).toBe('connected')
    await link.disconnect()
  })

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
    const decodedLast = decodeFrame(fake.defs, lastFrame)!
    expect(decodedLast.kind).toBe(fake.defs.kind.control)
    expect(decodedLast.data[0]).toBe(fake.defs.control.noSession)
  })

  it('says goodbye after a change of the table and opens the link again, on a platform that holds it', async () => {
    const fake = makeFakePlatform()
    const link = new RunitLink({ ...fake.platform, holdsTable: true }, options)
    await link.connect(device)
    await link.setDeadman(1000)
    await link.changeTable(() => link.request({ key: 99, body: new Uint8Array([1]) }))

    // A goodbye, not a NO_SESSION: that one ends the session as a lost link does, and the board goes into its safe state.
    const [first, second] = fake.channels
    expect(fake.isBye(first!.written.at(-1)!)).toBe(true)
    expect(first!.close).not.toHaveBeenCalled()
    expect(link.state).toBe('connected')
    // The goodbye turned the dead-man off: it is as it was.
    expect(link.session?.deadmanMs).toBe(1000)
    expect(decodeFrame(fake.defs, second!.written.at(-1)!)!.key).toBe(fake.defs.keys.sys)
    await link.disconnect()
  })

  it('opens the link again itself when the board does not end the connection', async () => {
    vi.useFakeTimers()
    const fake = makeFakePlatform()
    const link = new RunitLink({ ...fake.platform, holdsTable: true }, options)
    await link.connect(device)
    fake.channels[0]!.leaves = false
    const changed = link.changeTable(async () => undefined)
    await vi.advanceTimersByTimeAsync(1000)
    await changed
    expect(fake.channels[0]!.close).toHaveBeenCalledTimes(1)
    expect(fake.channels).toHaveLength(2)
    expect(link.state).toBe('connected')
    await link.disconnect()
    vi.useRealTimers()
  })

  it('opens the link again when the change of the table failed half way, and says why it failed', async () => {
    const fake = makeFakePlatform()
    const link = new RunitLink({ ...fake.platform, holdsTable: true }, options)
    await link.connect(device)
    await expect(link.changeTable(() => Promise.reject(new Error('refused')))).rejects.toThrow('refused')
    expect(fake.channels).toHaveLength(2)
    expect(link.state).toBe('connected')
    await link.disconnect()
  })

  it('keeps the link through a change of the table on any other platform', async () => {
    const fake = makeFakePlatform()
    const link = new RunitLink(fake.platform, options)
    await link.connect(device)
    await link.changeTable(async () => undefined)
    expect(fake.channels).toHaveLength(1)
    await link.disconnect()
  })

  it('does not let a stale reopenSession() failure recycle a newer connection', async () => {
    vi.useFakeTimers()
    const fake = makeFakePlatform()
    const link = new RunitLink(fake.platform, { reconnect: { openTimeoutMs: 500, delaysMs: [0], maxAttempts: 1 } })

    await link.connect({ id: 'b1', name: 'Board' })
    const ch1 = fake.channels[0]!
    // Stop answering HELLO on ch1 so reopenSession() stalls and times out
    ch1.answerHello = false
    fake.boardHello(ch1, { peerBootId: 0, open: false })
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
