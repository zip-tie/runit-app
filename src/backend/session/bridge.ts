import { firmwareConst } from '@engine/generated/firmware'
import type { ServiceCatalog } from '../catalog/services'
import { decodeStruct, structOffset, structSize } from '../catalog/structCodec'
import { bundledEnumValue, bundledLimit } from '../definitions'
import type { LinkDefinitions } from '../definitions'
import { createDeviceCall, createProviderCall, lifecycleOf, PROVIDER_COMMANDS, serviceCall } from '../protocol/calls'
import type { ServiceCall } from '../protocol/calls'
import { decodeFrame, decodeHello, encodeFrame, encodeHello, requestFrame } from '../protocol/frame'
import { WATCH_COMMANDS } from '../protocol/watches'
import type { BleChannel, BleDeviceRef, BlePlatform, OpenHandlers, OpenSpec } from '../transport/types'
import { BRIDGE_BLE_PROVIDER, parseBleAddr } from './bleScan'
import type { BleBoardLink } from './bleScan'
import { CommandError } from './commands'
import type { RunitLink } from './link'
import { removeRecord, storeRecord } from './records'
import { Services } from './services'
import { isBoardPeer, SESSION_COMMANDS, Sessions } from './sessions'
import type { SessionPeer } from './sessions'

export {
  bleScanRead,
  bleScanStart,
  BRIDGE_BLE_PROVIDER,
  decodeBleScan,
  formatBleAddr,
  parseBleAddr,
} from './bleScan'
export type { BleBoardLink, ScannedBleBoard } from './bleScan'

/*
 * Links between boards, seen from one board the app has a link to: the board it is connected to, or one behind it. The
 * two ends are equal: their session is the same on both, and one end only makes the link (over a UART of its own or its
 * BLE central) and keeps it in its record.
 *
 *   BoardLinks       the links a board makes: made, released, stored in its record, settled after a Write
 *   ProxyPlatform    carries a `RunitLink`'s requests to the board on the other end of a session of the board the app
 *                    is connected to (`SESSION FORWARD`), and its streams back, whichever end made the link
 *
 *   const links = new BoardLinks(link, () => targets) const remote = new RunitLink(new ProxyPlatform(link, () =>
 *   target, links)) await remote.connect(REMOTE_BOARD, { retry: true })
 */

/**
 * The device ID of a board's link UART on UART1: the last one (`SYS_DEVICE_COUNT - 1`), which no project device is
 * given before every other is taken. A link on another UART takes the IDs under it, one per controller
 * (`bridgeDevice`), so several wired boards each have their own.
 */
export const BRIDGE_DEVICE = firmwareConst('SYS_DEVICE_COUNT') - 1

/** The device ID of a board's link UART on controller `uart` (UART1: `BRIDGE_DEVICE`, UART2: the one under it). */
export const bridgeDevice = (uart: number): number => BRIDGE_DEVICE + 1 - uart

/** A UART device's provider: this plus the device's ID (`AUTO_BASE` in `provider_uart.c`, published in `firmware.json`). */
export const UART_PROVIDER_BASE = firmwareConst('UART_PROVIDER_BASE')
/** The provider id of a board's link UART on controller `uart` (`UART_PROVIDER_BASE + bridgeDevice(uart)`). */
export const bridgeUartProvider = (uart: number): number => UART_PROVIDER_BASE + bridgeDevice(uart)
/** The controllers a link can be on: UART0 is the console's. */
const LINK_UARTS = [1, 2]

/** How a board makes a link to another: over a UART of its own, or its BLE central. */
export type LinkTarget =
  | { readonly kind: 'uart'; readonly wire: BridgeWire }
  | { readonly kind: 'ble'; readonly link: BleBoardLink }

/**
 * The board on the other end of a session of the board the app is connected to: on a link that one makes, or (`peer`)
 * the other board does.
 */
export type RemoteTarget = LinkTarget | { readonly kind: 'peer'; readonly board: number }

/** Resolves the UART controller device entry in `catalog` (via `controller.kind === 'uart'`). */
const uartDeviceType = (catalog: ServiceCatalog) => {
  const found = [...catalog.devices.values()].find((d) => d.controller?.kind === 'uart')
  if (!found) throw new Error('No UART controller device descriptor found in the catalog.')
  return found
}

/** The UART of a wired link on the board that makes it: its controller, rate, and that board's GPIO pins. */
export interface BridgeWire {
  readonly uart: number
  /** Its TX pin: it goes to the other board's RX. */
  readonly tx: number
  /** Its RX pin: it comes from the other board's TX. */
  readonly rx: number
  /** The other board's console rate (`CONFIG_ESP_CONSOLE_UART_BAUDRATE`). */
  readonly baud: number
  /** The session's dead-man: the other board's silence that ends it (`deadman_ms`, sys_session.md); absent or 0: none. */
  readonly deadmanMs?: number
  /** Its end is a safety event (`SYS_SESSION_SAFETY`): this board goes to its safe state when the other board falls silent. */
  readonly safety?: boolean
}

/**
 * The provider id of a link's transport on the board that makes it: its BLE central, or the UART's of its controller.
 */
const linkProvider = (target: LinkTarget): number => (target.kind === 'ble' ? BRIDGE_BLE_PROVIDER : bridgeUartProvider(target.wire.uart))

/**
 * The calls that make a link on a board: its transport (the BLE central, or the framed UART, which the REMOVE sweep of
 * a Write leaves: the Write may come over it), then the session on it.
 */
const linkCalls = (defs: LinkDefinitions, catalog: ServiceCatalog, target: LinkTarget): readonly ServiceCall[] => {
  const transport = target.kind === 'ble'
    ? createProviderCall(catalog, BRIDGE_BLE_PROVIDER, 'ble_central', {
      addr_type: target.link.addrType,
      addr: parseBleAddr(target.link.addr),
      svc: defs.gatt.service,
      chr: defs.gatt.session,
      rx_flags: bundledEnumValue('cmd_send_flag_e', 'CMD_SEND_NOWAIT'),
    })
    : createDeviceCall(catalog, bridgeDevice(target.wire.uart), uartDeviceType(catalog).id, {
      uart_num: target.wire.uart,
      mode: bundledEnumValue('sys_uart_mode_e', 'SYS_UART_MODE_FRAMED'),
      baud: target.wire.baud,
      parity: bundledEnumValue('sys_uart_parity_e', 'SYS_UART_PARITY_NONE'),
      stop_bits: 1,
      tx_pin: { device: 0, pin: target.wire.tx },
      rx_pin: { device: 0, pin: target.wire.rx },
      rts_pin: null,
      cts_pin: null,
    } as never, 'keep')
  const { safety, deadmanMs } = target.kind === 'ble' ? target.link : target.wire
  const attach = serviceCall(catalog, 'SESSION', 'ATTACH', {
    provider: linkProvider(target),
    flags: safety ? bundledEnumValue('sys_session_flag_e', 'SYS_SESSION_SAFETY') : 0,
    deadman_ms: deadmanMs ?? 0,
    modules: new Uint8Array(0), // a board's are the firmware's; the link is no client's
  }, 'write')
  return [transport, attach]
}

/** The id of the settings record that holds the board's links to others (`SYS_ACTIONS_ID_LINKS`). */
export const linksRecordId = (): number => bundledEnumValue('settings_record', 'SYS_ACTIONS_ID_LINKS')

/** The frames of the links record: what makes every link of `targets`, run by the board at each boot, so it reaches them with no app. */
export const linkFrames = (defs: LinkDefinitions, catalog: ServiceCatalog, targets: readonly LinkTarget[]): Uint8Array[] =>
  targets.flatMap((target) => linkCalls(defs, catalog, target)).map((call) => requestFrame(call.request))

/** The one reference of a board behind the connected one: which board it is, its hello says. */
export const REMOTE_BOARD: BleDeviceRef = { id: 'bridge', name: 'Remote board' }

/**
 * Offset applied to proxied remote watch IDs so they never collide with the connected board's `sys_watch_client` slots
 * (`1..SYS_WATCH_CLIENT_MAX`).
 */
const PROXY_WATCH_ID_OFFSET = Math.max(64, bundledLimit('SYS_WATCH_CLIENT_MAX') + 1)
const PROXY_WATCH_ID_SPAN = 255 - PROXY_WATCH_ID_OFFSET

const WATCH_HDR_SIZE = structSize('sys_watch_entry_hdr')
const WATCH_OWNER_OFF = structOffset('sys_watch_entry_hdr', 'owner')
const WATCH_ID_OFF = structOffset('sys_watch_entry_hdr', 'id')
const SERVICE_FRAME_HDR_SIZE = structSize('cmd_service_frame_hdr')

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const NOT_CONNECTED = 'The app is not connected to a board.'
/** For the calls that take a link's parts off a board, each of which may be gone already. */
const RELEASE = { side: 'write', timeoutMs: 1000 } as const

/** The links the board of `link` makes to other boards (`links`: all of them), on the board and in its record. */
export class BoardLinks {
  private readonly services: Services
  private readonly sessions: Sessions

  constructor(
    private readonly link: RunitLink,
    private readonly links: () => readonly LinkTarget[],
  ) {
    this.services = new Services(link)
    this.sessions = new Sessions(link, this.services)
  }

  /** Makes the link when the board has no session on its transport; one that is there is left as it is. */
  async ensure(target: LinkTarget): Promise<void> {
    if (!(await this.providers()).has(linkProvider(target))) await this.attach(target)
  }

  /** Makes the link anew and stores it in the board's record, so the board makes it at every boot. */
  async attach(target: LinkTarget): Promise<void> {
    if (this.link.state !== 'connected') throw new Error(NOT_CONNECTED)
    await this.make(target)
    await this.store([...this.others(target), target])
  }

  /** Takes the link's session and its transport off the board, and the link out of its record. */
  async release(target: LinkTarget): Promise<void> {
    await this.takeOff(linkProvider(target))
    await this.store(this.others(target))
  }

  /**
   * After a Write, which stored the record and left the links as they were: those the project no longer has are
   * released, those that are missing or not as in `before` (the frames of the record before the Write) are made. The
   * others are not touched: the Write may have come over one.
   */
  async settle(before: readonly Uint8Array[]): Promise<void> {
    const wanted = this.links()
    const there = await this.providers()
    const provided = new Set(wanted.map(linkProvider))
    for (const provider of [BRIDGE_BLE_PROVIDER, ...LINK_UARTS.map(bridgeUartProvider)]) {
      if (there.has(provider) && !provided.has(provider)) await this.takeOff(provider)
    }
    const stored = new Set(before.map(String))
    for (const target of wanted) {
      const same = linkFrames(this.link.defs, this.link.catalog, [target]).every((frame) => stored.has(String(frame)))
      if (!same || !there.has(linkProvider(target))) await this.make(target)
    }
  }

  /** The providers the board has a session on. */
  private async providers(): Promise<ReadonlySet<number>> {
    if (this.link.state !== 'connected') throw new Error(NOT_CONNECTED)
    return new Set((await this.sessions.peers({ timeoutMs: 1500 })).map((p) => p.provider))
  }

  /** The links but this one: a link is told by its transport, of which the board has one each. */
  private others(target: LinkTarget): readonly LinkTarget[] {
    return this.links().filter((l) => linkProvider(l) !== linkProvider(target))
  }

  private async make(target: LinkTarget): Promise<void> {
    await this.takeOff(linkProvider(target))
    for (const call of linkCalls(this.link.defs, this.link.catalog, target)) await this.services.send(call)
  }

  private async store(targets: readonly LinkTarget[]): Promise<void> {
    const { link } = this
    if (targets.length > 0) await storeRecord(link, link.catalog, linksRecordId(), linkFrames(link.defs, link.catalog, targets))
    else await removeRecord(link, link.catalog, linksRecordId()).catch(() => undefined)
  }

  /** Takes the session on `provider` and its transport off the board; nothing when it has none. */
  private async takeOff(provider: number): Promise<void> {
    await this.services.call('SESSION', 'DETACH', { provider }, { ...RELEASE, label: 'link SESSION DETACH' }).catch(() => undefined)
    if (provider === BRIDGE_BLE_PROVIDER) await this.removeCentral()
    else await this.removeUart(provider - UART_PROVIDER_BASE)
  }

  private async removeCentral(): Promise<void> {
    const remove = serviceCall(this.link.catalog, PROVIDER_COMMANDS.service, PROVIDER_COMMANDS.remove, undefined, 'write', BRIDGE_BLE_PROVIDER)
    await this.services.send(remove, { timeoutMs: RELEASE.timeoutMs, label: 'BLE central PROVIDER REMOVE' }).catch(() => undefined)
  }

  /** The link UART with device ID `id`, and with it its provider. */
  private async removeUart(id: number): Promise<void> {
    const { catalog } = this.link
    const lifecycle = lifecycleOf(catalog)
    const { value } = await this.services.device(catalog.allDevices!, lifecycle.id, 'LIST', undefined, { side: 'read', label: 'devices LIST (links)' })
    const there = (value as readonly Record<string, unknown>[]).find((row) => Number(row.id) === id)
    if (!there) return
    if (Number(there.type_id) !== uartDeviceType(catalog).typeId) throw new Error(`Device ${id} is not a UART: a link to another board needs that ID.`)
    await this.services.device(id, lifecycle.id, 'REMOVE', undefined, { side: 'write', label: 'link UART REMOVE' })
  }
}

/**
 * Proxies a `RunitLink` session to the board on the other end of a session of the connected board (`via`), whichever
 * end made the link, with `SESSION FORWARD` and the relayed `errors`/`events`/`watches`/`vm` streams. The boards'
 * session is never torn down when switching views, so their programs keep calling each other's devices with no
 * interruption.
 */
export class ProxyPlatform implements BlePlatform {
  readonly available = true
  private readonly catalog: ServiceCatalog
  private readonly sessions: Sessions
  private frames = 0
  /** The open channel: the board it goes to, the opening of the boards' session it runs on, and its end. */
  private channel: { readonly boardId: number; readonly openSeq: number; readonly end: (reason: string) => void } | undefined

  constructor(
    private readonly via: RunitLink,
    private readonly target: () => RemoteTarget,
    /** The links the connected board makes; without them the link is only looked for. */
    private readonly links?: BoardLinks,
  ) {
    this.catalog = via.catalog
    this.sessions = new Sessions(via)
  }

  /**
   * The connected board's session on this link among `peers`: on the link's transport, or with the board that made it.
   */
  sessionOf(peers: readonly SessionPeer[]): SessionPeer | undefined {
    const target = this.target()
    return target.kind === 'peer'
      ? peers.find((p) => isBoardPeer(p, this.via.defs.src) && p.peerId === target.board)
      : peers.find((p) => p.provider === linkProvider(target))
  }

  /**
   * What PEERS says of the session now. The other board forgets what it kept for this app (its watches) when the
   * session of the two ends, which the app's own link does not show: another opening closes the channel, and what opens
   * it again adds them. So does another id of the board: requests go to it by its id.
   */
  seen(session: SessionPeer | undefined): void {
    const { channel } = this
    if (channel && (session?.openSeq !== channel.openSeq || session.peerId !== channel.boardId)) channel.end('The two boards started their session again.')
  }

  get heard(): number {
    return this.frames
  }

  requestDevice(): Promise<BleDeviceRef> {
    return Promise.resolve(REMOTE_BOARD)
  }

  knownDevices(): Promise<readonly BleDeviceRef[]> {
    return Promise.resolve([REMOTE_BOARD])
  }

  async open(_device: BleDeviceRef, spec: OpenSpec, handlers: OpenHandlers): Promise<BleChannel> {
    this.frames = 0
    if (this.via.state !== 'connected') throw new Error(NOT_CONNECTED)
    const t = this.target()
    if (t.kind !== 'peer') await this.links?.ensure(t)

    const defs = this.via.defs
    /** The board on the link, once the two boards have each other's hello and it has an id to be called by. */
    const boardOn = (peers: readonly SessionPeer[]) => {
      const session = this.sessionOf(peers)
      return session && isBoardPeer(session, defs.src) && session.peerId !== undefined ? session : undefined
    }
    let peer = boardOn(await this.sessions.peers({ timeoutMs: 1500 }))
    const deadline = Date.now() + (t.kind === 'uart' ? 6000 : 8000)
    while (!peer && Date.now() < deadline && this.via.state === 'connected') {
      await sleep(250)
      peer = boardOn(await this.sessions.peers({ timeoutMs: 1500 }).catch(() => []))
    }
    if (!peer || peer.peerId === undefined) {
      throw new Error(t.kind === 'peer' ? 'The board has no session with the connected one.' : t.kind === 'ble' ? 'No board answered over Bluetooth.' : `No board answered on UART${t.wire.uart}.`)
    }

    const boardId = peer.peerId
    const buildId = peer.buildId
    const { openSeq } = peer
    const bootId = ((this.via.session?.bootId ?? 1) ^ (boardId << 8) ^ (buildId & 0xff) ^ (openSeq << 16)) >>> 0 || 1 // 0 is a hello's "none"
    let clientId = defs.src.clientFirst
    let closed = false

    const deliverSession = (raw: Uint8Array) => {
      if (closed) return
      this.frames++
      handlers.onFrame(spec.write, raw)
    }

    const end = (reason: string) => {
      if (closed) return
      closed = true
      cleanup()
      handlers.onClosed(reason)
    }
    const offStatus = this.via.onStatus((status) => {
      if (status.state !== 'connected') end('The connected board went away.')
    })

    // The streams of `boardId` that the connected board passes on to this app; any other board's are its own link's.
    const offStream = this.via.onStream((sf) => {
      if (closed || sf.src !== boardId) return
      if (sf.name === 'watches' && sf.data.length >= WATCH_HDR_SIZE) {
        const rawId = sf.data[WATCH_ID_OFF]!
        if (rawId <= PROXY_WATCH_ID_OFFSET) return
        const copy = sf.data.slice()
        copy[WATCH_OWNER_OFF] = clientId
        copy[WATCH_ID_OFF] = rawId - PROXY_WATCH_ID_OFFSET
        const raw = encodeFrame(defs, { kind: defs.kind.push, flags: sf.urgent ? defs.flags.urgent : 0, src: boardId, key: sf.key, seq: sf.seq ?? 0 }, copy)
        this.frames++
        handlers.onFrame(defs.gatt.telemetry, raw)
        return
      }
      if (sf.name === 'errors' || sf.name === 'events' || sf.name === 'vm') {
        const raw = encodeFrame(defs, { kind: defs.kind.push, flags: sf.urgent ? defs.flags.urgent : 0, src: boardId, key: sf.key, seq: sf.seq ?? 0 }, sf.data)
        deliverSession(raw)
      }
    })

    const channel = { boardId, openSeq, end }
    this.channel = channel
    const cleanup = () => {
      offStatus()
      offStream()
      if (this.channel === channel) this.channel = undefined
    }

    const shiftWatchId = (id: number): number => ((id - 1) % PROXY_WATCH_ID_SPAN) + 1 + PROXY_WATCH_ID_OFFSET
    const opOf = (service: string, command: string) => this.catalog.command(this.catalog.service(service), command).op
    const bye = opOf('SYS', 'BYE')
    const watchEntry = this.catalog.service(WATCH_COMMANDS.service)
    const watchIdOffsetByOp = new Map<number, number>()
    for (const cmdName of [WATCH_COMMANDS.add, WATCH_COMMANDS.remove]) {
      const cmd = this.catalog.command(watchEntry, cmdName)
      const idField = cmd.write?.args?.fields.find((f) => f.id === WATCH_COMMANDS.id)
      if (idField) watchIdOffsetByOp.set(cmd.op, SERVICE_FRAME_HDR_SIZE + idField.offset)
    }

    const forwardRequest = async (key: number, seq: number, body: Uint8Array) => {
      // Never forward SYS BYE: it would end the session of the two boards, not this app's.
      const bodyHdr = decodeStruct('cmd_service_body_hdr', body, 0)
      if (key === defs.keys.sys && bodyHdr && Number(bodyHdr.dir) === defs.dir.write && Number(bodyHdr.op) === bye) {
        deliverSession(encodeFrame(defs, { kind: defs.kind.answer, src: boardId, key, seq }, new Uint8Array(0)))
        return
      }
      const inner = requestFrame({ key, body })
      const innerHdr = decodeStruct('cmd_service_frame_hdr', inner, 0)
      if (key === defs.keys.watch && innerHdr && Number(innerHdr.dir) === defs.dir.write) {
        const idAt = watchIdOffsetByOp.get(Number(innerHdr.op))
        if (idAt !== undefined && idAt < inner.length) {
          inner[idAt] = shiftWatchId(inner[idAt]!)
        }
      }
      const forward = serviceCall(this.catalog, SESSION_COMMANDS.service, SESSION_COMMANDS.forward, { [SESSION_COMMANDS.boardId]: boardId, [SESSION_COMMANDS.request]: inner }, 'write')
      try {
        const answer = await this.via.request(forward.request, { timeoutMs: 4500, label: `${forward.label} (${boardId})` })
        deliverSession(encodeFrame(defs, { kind: defs.kind.answer, src: boardId, key, seq }, answer))
      } catch (err) {
        if (err instanceof CommandError && err.raw) {
          deliverSession(encodeFrame(defs, { kind: defs.kind.answer, error: true, src: boardId, key, seq }, err.raw))
        }
      }
    }

    return {
      write: async (bytes: Uint8Array) => {
        if (closed) throw new Error('The proxy channel is closed.')
        const frame = decodeFrame(defs, bytes)
        if (!frame) return
        if (frame.kind === defs.kind.control) {
          const hello = decodeHello(defs, frame)
          if (hello && !hello.open) {
            clientId = hello.id
            deliverSession(encodeHello(defs, { id: boardId, bootId, buildId, peerBootId: hello.bootId, open: true }))
          }
          return
        }
        if (frame.kind === defs.kind.request) {
          void forwardRequest(frame.key, frame.seq, frame.data)
        }
      },
      close: async () => {
        if (closed) return
        closed = true
        cleanup()
      },
    }
  }
}
