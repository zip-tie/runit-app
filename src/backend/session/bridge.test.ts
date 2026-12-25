import { afterEach, describe, expect, it, vi } from 'vitest'
import { bundledLinkDefinitions, bundledServiceCatalog } from '../definitions'
import { createDeviceCall, serviceCall } from '../protocol/calls'
import { requestFrame } from '../protocol/frame'
import { readDeviceFrame } from '../../test/storedFrames'
import type { Request } from '../protocol/frame'
import { BoardLinks, bridgeDevice, bridgeUartProvider, linkFrames, linksRecordId, ProxyPlatform, REMOTE_BOARD } from './bridge'
import type { LinkTarget, RemoteTarget } from './bridge'
import type { CommandOptions } from './commands'
import { RunitLink } from './link'
import { ACTIONS_COMMANDS, frameImage } from './records'
import { Watches } from './watches'

const OTHER = 2
const WIRE = { uart: 1, tx: 17, rx: 18, baud: 115200 }

describe('the board on the link', () => {
  const defs = bundledLinkDefinitions()
  const catalog = bundledServiceCatalog()
  const longest = new Uint8Array(defs.frameMax - defs.frameHead).fill(7)

  afterEach(() => {
    vi.useRealTimers()
  })

  /**
   * PEERS with one open session: [count] and a row, [provider][open][peer][safety][build u32][deadman u16][open_seq
   * u16][modules u8 x 8].
   */
  const peersWith = (peerId: number, openSeq: number) => Uint8Array.of(1, bridgeUartProvider(WIRE.uart), 1, peerId, 0, 4, 3, 2, 1, 0, 0, openSeq, 0, 0, 0, 0, 0, 0, 0, 0, 0)

  /** The link to the board on the connected board's UART, whose session there is with `peerId`. */
  const linkTo = (peerId: number, target: RemoteTarget = { kind: 'uart', wire: WIRE }, reconnect = false) => {
    const sessionKey = catalog.service('SESSION').key
    const forwardOp = catalog.command(catalog.service('SESSION'), 'FORWARD').op
    const board = { openSeq: 1, forwarded: [] as Uint8Array[] }
    const via = {
      state: 'connected',
      defs,
      catalog,
      session: { bootId: 1 },
      onStatus: () => () => undefined,
      onStream: () => () => undefined,
      request: async ({ key, body }: Request, _options?: CommandOptions) => {
        // FORWARD: [dir][op][board][the request: key ...]
        const forwarded = key === sessionKey && body[1] === forwardOp ? body[3] : undefined
        if (forwarded !== undefined) board.forwarded.push(body.slice(3))
        return forwarded === undefined || forwarded === sessionKey ? peersWith(peerId, board.openSeq) : longest
      },
    } as unknown as RunitLink
    const platform = new ProxyPlatform(via, () => target)
    const link = new RunitLink(platform, {
      defs: { ...defs, frameMax: defs.frameMax - 4 }, // as useLinkedBoards: room for FORWARD's head
      reconnect: reconnect ? { delaysMs: [0], openTimeoutMs: 1000 } : false,
      timeoutMs: 100,
    })
    return { link, platform, board }
  }

  it('gives its longest answer, longer than the longest frame that can be forwarded to it', async () => {
    const { link } = linkTo(OTHER)
    await link.connect(REMOTE_BOARD)

    const answer = await link.request({ key: 99, body: Uint8Array.of(0) })

    expect(answer).toEqual(longest)
    await link.disconnect()
  })

  it.each([['an app', defs.src.clientFirst], ['a board with no id to call it by', defs.src.none]])('is not %s that has a session there', async (_name, peerId) => {
    vi.useFakeTimers()
    const refused = expect(linkTo(peerId).link.connect(REMOTE_BOARD)).rejects.toThrow('No board answered')
    await vi.advanceTimersByTimeAsync(10_000)
    await refused
  })

  it('is found by its id when it is the one that made the link', async () => {
    const { link } = linkTo(OTHER, { kind: 'peer', board: OTHER })
    await link.connect(REMOTE_BOARD)
    expect(link.session?.boardId).toBe(OTHER)
    await link.disconnect()
  })

  it('is asked for its watches again once the session of the two boards started over', async () => {
    const { link, platform, board } = linkTo(OTHER, undefined, true)
    await link.connect(REMOTE_BOARD)
    const watches = new Watches(link)
    const read = { ...requestOf('SYS', 'SAFE'), label: 'SAFE' }
    await watches.follow(read, { trigger: 'every', periodMs: 100 }, () => undefined)
    const adds = () => board.forwarded.filter((f) => f[0] === defs.keys.watch).length
    expect(adds()).toBe(1)

    platform.seen({ provider: 1, open: true, peerId: OTHER, safety: false, buildId: 0, deadmanMs: 0, openSeq: board.openSeq, modules: [] })
    expect(link.state).toBe('connected')

    board.openSeq = 2
    const back = new Promise<void>((resolve) => { link.onStatus((status) => { if (status.state === 'connected') resolve() }) })
    const before = link.session?.bootId
    platform.seen({ provider: 1, open: true, peerId: OTHER, safety: false, buildId: 0, deadmanMs: 0, openSeq: 2, modules: [] })
    expect(link.state).not.toBe('connected')
    await back
    await vi.waitFor(() => expect(adds()).toBe(2))
    expect(link.session?.bootId).not.toBe(before)
    watches.close()
    await link.disconnect()
  })

  it('is reached again when it has another id', async () => {
    const { link, platform, board } = linkTo(OTHER, undefined, true)
    await link.connect(REMOTE_BOARD)
    platform.seen({ provider: 1, open: true, peerId: OTHER + 1, safety: false, buildId: 0, deadmanMs: 0, openSeq: board.openSeq, modules: [] })
    expect(link.state).not.toBe('connected')
    await link.disconnect()
  })

  const requestOf = (service: string, command: string) => serviceCall(catalog, service, command, undefined, 'read')
})

describe('the links a board makes', () => {
  const defs = bundledLinkDefinitions()
  const catalog = bundledServiceCatalog()
  const uart1: LinkTarget = { kind: 'uart', wire: { ...WIRE, deadmanMs: 500, safety: true } }
  const uart2: LinkTarget = { kind: 'uart', wire: { ...WIRE, uart: 2, tx: 4, rx: 5 } }
  const ble: LinkTarget = { kind: 'ble', link: { addr: 'AA:BB:CC:DD:EE:FF', addrType: 0 } }
  const uartType = [...catalog.devices.values()].find((d) => d.controller?.kind === 'uart')!.typeId!

  /** A board with sessions on `providers` and link UARTs of its own (`uarts`) that keeps what it was sent. */
  const makeBoard = (providers: readonly number[] = [], uarts: readonly number[] = []) => {
    const sent: { label: string; frame: Uint8Array }[] = []
    const peers = providers.flatMap((provider) => [provider, 1, OTHER, 0, ...new Array<number>(16).fill(0)])
    const link = {
      state: 'connected',
      defs,
      catalog,
      request: async (request: Request, options?: CommandOptions) => {
        const label = options?.label ?? ''
        sent.push({ label, frame: requestFrame(request) })
        if (label.startsWith('SESSION PEERS')) return Uint8Array.of(providers.length, ...peers)
        // LIST: [id][type u16][suspended][remote]
        if (label.startsWith('devices LIST')) return Uint8Array.from(uarts.flatMap((uart) => [bridgeDevice(uart), uartType & 0xff, uartType >> 8, 0, 0]))
        return new Uint8Array(0)
      },
    } as unknown as RunitLink
    const actions = catalog.service(ACTIONS_COMMANDS.service)
    const opOf = (command: string) => catalog.command(actions, command).op
    /** The frames of the ACTIONS command, their arguments only. */
    const args = (command: string) => sent.filter((s) => s.frame[0] === actions.key && s.frame[2] === opOf(command)).map((s) => s.frame.subarray(3))
    /** The image stored last: the WRITEs' data, each after its offset (u16). */
    const stored = () => Uint8Array.from(args(ACTIONS_COMMANDS.write).flatMap((a) => [...a.subarray(2)]))
    /** Whether the board was sent every frame that makes `target`. */
    const made = (target: LinkTarget) => linkFrames(defs, catalog, [target]).every((frame) => sent.some((s) => String(s.frame) === String(frame)))
    const labels = () => sent.map((s) => s.label)
    return { link, sent, args, stored, made, labels }
  }
  const idBytes = Uint8Array.of(linksRecordId() & 0xff, (linksRecordId() >> 8) & 0xff, (linksRecordId() >> 16) & 0xff, linksRecordId() >>> 24)

  it.each([['UART', uart1, uart2], ['BLE', ble, uart1]])('keeps a new %s link with the ones there, made at boot as it is made now', async (_name, target, other) => {
    const board = makeBoard()
    await new BoardLinks(board.link, () => [other, target]).attach(target)

    expect(board.args(ACTIONS_COMMANDS.begin)[0]!.subarray(0, 4)).toEqual(idBytes)
    expect(board.stored()).toEqual(frameImage(linkFrames(defs, catalog, [other, target])))
    expect(linkFrames(defs, catalog, [target])).toHaveLength(2)
    expect(board.made(target)).toBe(true)
  })

  it('replaces the link on the same transport', async () => {
    const board = makeBoard()
    const moved: LinkTarget = { kind: 'uart', wire: { ...WIRE, tx: 21 } }
    await new BoardLinks(board.link, () => [uart1, uart2]).attach(moved)
    expect(board.stored()).toEqual(frameImage(linkFrames(defs, catalog, [uart2, moved])))
  })

  it('leaves a link the board has a session on, and makes one it has none on', async () => {
    const board = makeBoard([bridgeUartProvider(1)], [1])
    const links = new BoardLinks(board.link, () => [uart1, ble])
    await links.ensure(uart1)
    expect(board.made(uart1)).toBe(false)
    await links.ensure(ble)
    expect(board.made(ble)).toBe(true)
  })

  it('takes a released link out of the record, and the record with the last one', async () => {
    const first = makeBoard()
    await new BoardLinks(first.link, () => [uart1, ble]).release(uart1)
    expect(first.stored()).toEqual(frameImage(linkFrames(defs, catalog, [ble])))
    expect(first.args(ACTIONS_COMMANDS.remove)).toEqual([])

    const last = makeBoard()
    await new BoardLinks(last.link, () => [uart1]).release(uart1)
    expect(last.stored()).toHaveLength(0)
    expect(last.args(ACTIONS_COMMANDS.remove)).toEqual([idBytes])
  })

  it('has its UARTs left by the sweep of a Write, which may come over one', () => {
    const [create] = linkFrames(defs, catalog, [uart1])
    const plain = requestFrame(createDeviceCall(catalog, bridgeDevice(1), uartType, readDeviceFrame(catalog, create!)!.create!.config).request)
    const differs = [...create!].flatMap((byte, i) => (byte === plain[i] ? [] : [[plain[i], byte]]))
    expect(differs).toEqual([[0, catalog.createFlags.keep]])
  })

  it('settles after a Write: a link as it was is not touched, a changed or missing one is made, one gone is released', async () => {
    const on = [bridgeUartProvider(1), bridgeUartProvider(2)]
    const before = linkFrames(defs, catalog, [uart1, uart2])

    const same = makeBoard(on, [1, 2])
    await new BoardLinks(same.link, () => [uart1, uart2]).settle(before)
    expect(same.labels()).toEqual(['SESSION PEERS'])

    const moved: LinkTarget = { kind: 'uart', wire: { ...WIRE, tx: 21 } }
    const changed = makeBoard(on, [1, 2])
    await new BoardLinks(changed.link, () => [moved, uart2, ble]).settle(before)
    expect([changed.made(moved), changed.made(uart2), changed.made(ble)]).toEqual([true, false, true])

    const gone = makeBoard(on, [1, 2])
    await new BoardLinks(gone.link, () => [uart1]).settle(before)
    const removes = gone.sent.filter((s) => s.label === 'link UART REMOVE').map((s) => readDeviceFrame(catalog, s.frame)!.device)
    expect(removes).toEqual([bridgeDevice(2)])
    expect(gone.args(ACTIONS_COMMANDS.begin)).toEqual([]) // the Write stored the record
  })
})
