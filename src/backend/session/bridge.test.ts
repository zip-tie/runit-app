import { afterEach, describe, expect, it, vi } from 'vitest'
import { bundledLinkDefinitions, bundledServiceCatalog } from '../definitions'
import { requestFrame } from '../protocol/frame'
import type { Request } from '../protocol/frame'
import { bridgeUartProvider, linkFrames, linksRecordId, ProxyPlatform, REMOTE_BOARD } from './bridge'
import type { RemoteTarget } from './bridge'
import type { CommandOptions } from './commands'
import { RunitLink } from './link'
import { ACTIONS_COMMANDS, frameImage } from './records'

const OTHER = 2
const WIRE = { uart: 1, tx: 17, rx: 18, baud: 115200 }

describe('the board on the link', () => {
  const defs = bundledLinkDefinitions()
  const catalog = bundledServiceCatalog()
  const longest = new Uint8Array(defs.frameMax - defs.frameHead).fill(7)

  afterEach(() => {
    vi.useRealTimers()
  })

  /** PEERS with one open session: [count] and a row, [provider][open][peer][safety][build u32][deadman u16][modules u8 x 8]. */
  const peersWith = (peerId: number) => Uint8Array.of(1, bridgeUartProvider(WIRE.uart), 1, peerId, 0, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)

  /** The link to the board on a main board's UART, whose session there is with `peerId`. */
  const linkTo = (peerId: number) => {
    const sessionKey = catalog.service('SESSION').key
    const forwardOp = catalog.command(catalog.service('SESSION'), 'FORWARD').op
    const main = {
      state: 'connected',
      defs,
      catalog,
      session: { bootId: 1 },
      onStatus: () => () => undefined,
      onStream: () => () => undefined,
      request: async ({ key, body }: Request, _options?: CommandOptions) => {
        // FORWARD: [dir][op][board][the request: key ...]
        const forwarded = key === sessionKey && body[1] === forwardOp ? body[3] : undefined
        return forwarded === undefined || forwarded === sessionKey ? peersWith(peerId) : longest
      },
    } as unknown as RunitLink
    return new RunitLink(new ProxyPlatform(main, () => ({ kind: 'uart', wire: WIRE }), () => []), {
      defs: { ...defs, frameMax: defs.frameMax - 4 }, // as useRemotes: room for FORWARD's head
      reconnect: false,
      timeoutMs: 100,
    })
  }

  it('gives its longest answer, longer than the longest frame that can be forwarded to it', async () => {
    const link = linkTo(OTHER)
    await link.connect(REMOTE_BOARD)

    const answer = await link.request({ key: 99, body: Uint8Array.of(0) })

    expect(answer).toEqual(longest)
    await link.disconnect()
  })

  it.each([['an app', defs.src.clientFirst], ['a board with no id to call it by', defs.src.none]])('is not %s that has a session there', async (_name, peerId) => {
    vi.useFakeTimers()
    const refused = expect(linkTo(peerId).connect(REMOTE_BOARD)).rejects.toThrow('No board answered')
    await vi.advanceTimersByTimeAsync(10_000)
    await refused
  })
})

describe('the links record of the main board', () => {
  const defs = bundledLinkDefinitions()
  const catalog = bundledServiceCatalog()
  const uart1: RemoteTarget = { kind: 'uart', wire: { ...WIRE, deadmanMs: 500, safety: true } }
  const uart2: RemoteTarget = { kind: 'uart', wire: { ...WIRE, uart: 2, tx: 4, rx: 5 } }
  const ble: RemoteTarget = { kind: 'ble', link: { addr: 'AA:BB:CC:DD:EE:FF', addrType: 0 } }

  /** A main board with no device that answers every command with nothing and keeps what it was sent. */
  const makeMain = () => {
    const sent: { label: string; frame: Uint8Array }[] = []
    const link = {
      state: 'connected',
      defs,
      catalog,
      request: async (request: Request, options?: CommandOptions) => {
        sent.push({ label: options?.label ?? '', frame: requestFrame(request) })
        return new Uint8Array(0)
      },
    } as unknown as RunitLink
    const actions = catalog.service(ACTIONS_COMMANDS.service)
    const opOf = (command: string) => catalog.command(actions, command).op
    /** The frames of the ACTIONS command, their arguments only. */
    const args = (command: string) => sent.filter((s) => s.frame[0] === actions.key && s.frame[2] === opOf(command)).map((s) => s.frame.subarray(3))
    /** The image stored last: the WRITEs' data, each after its offset (u16). */
    const stored = () => Uint8Array.from(args(ACTIONS_COMMANDS.write).flatMap((a) => [...a.subarray(2)]))
    return { link, sent, args, stored }
  }
  const idBytes = Uint8Array.of(linksRecordId() & 0xff, (linksRecordId() >> 8) & 0xff, (linksRecordId() >> 16) & 0xff, linksRecordId() >>> 24)

  it.each([['UART', uart1, uart2], ['BLE', ble, uart1]])('keeps a new %s link with the ones there, made at boot as it is made now', async (_name, target, other) => {
    const main = makeMain()
    await new ProxyPlatform(main.link, () => target, () => [other, target]).attachLink()

    expect(main.args(ACTIONS_COMMANDS.begin)[0]!.subarray(0, 4)).toEqual(idBytes)
    expect(main.stored()).toEqual(frameImage(linkFrames(defs, catalog, [other, target])))
    const made = linkFrames(defs, catalog, [target])
    expect(made).toHaveLength(2)
    for (const frame of made) expect(main.sent.map((s) => s.frame)).toContainEqual(frame)
  })

  it('replaces the link on the same transport', async () => {
    const main = makeMain()
    const moved: RemoteTarget = { kind: 'uart', wire: { ...WIRE, tx: 21 } }
    await new ProxyPlatform(main.link, () => moved, () => [uart1, uart2]).attachLink()
    expect(main.stored()).toEqual(frameImage(linkFrames(defs, catalog, [uart2, moved])))
  })

  it('takes a released link out of the record, and the record with the last one', async () => {
    const first = makeMain()
    await new ProxyPlatform(first.link, () => uart1, () => [uart1, ble]).release()
    expect(first.stored()).toEqual(frameImage(linkFrames(defs, catalog, [ble])))
    expect(first.args(ACTIONS_COMMANDS.remove)).toEqual([])

    const last = makeMain()
    await new ProxyPlatform(last.link, () => uart1, () => [uart1]).release()
    expect(last.stored()).toHaveLength(0)
    expect(last.args(ACTIONS_COMMANDS.remove)).toEqual([idBytes])
  })
})
