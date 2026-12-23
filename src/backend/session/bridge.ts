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
import { SESSION_COMMANDS, Sessions } from './sessions'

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
 * The link to a board behind the one this app is connected to (the master), wired over a UART of the master's or wireless over
 * its BLE central: the master holds a slave session with it (`SYS_SESSION_SLAVE`), and `ProxyPlatform` carries a `RunitLink`'s
 * requests to that board over the master's session (`SESSION FORWARD`), its streams back.
 *
 *   const remote = new RunitLink(new ProxyPlatform(master, () => target))
 *   await remote.connect(REMOTE_BOARD, { retry: true })
 */

/**
 * The master's device ID of the bridge's UART on UART1: the last one (`SYS_DEVICE_COUNT - 1`), which no project device is
 * given before every other is taken. A board link on another UART takes the IDs under it, one per controller (`bridgeDevice`),
 * so several wired boards each have their own.
 */
export const BRIDGE_DEVICE = firmwareConst('SYS_DEVICE_COUNT') - 1

/** The master's device ID of the bridge's UART on controller `uart` (UART1: `BRIDGE_DEVICE`, UART2: the one under it). */
export const bridgeDevice = (uart: number): number => BRIDGE_DEVICE + 1 - uart

/** A UART device's provider: this plus the device's ID (`AUTO_BASE` in `provider_uart.c`, published in `firmware.json`). */
export const UART_PROVIDER_BASE = firmwareConst('UART_PROVIDER_BASE')
/** The provider id of the master's bridge/slave UART on controller `uart` (`UART_PROVIDER_BASE + bridgeDevice(uart)`). */
export const bridgeUartProvider = (uart: number): number => UART_PROVIDER_BASE + bridgeDevice(uart)

/** Which transport links the master to its slave board. */
export type RemoteTarget =
  | { readonly kind: 'uart'; readonly wire: BridgeWire }
  | { readonly kind: 'ble'; readonly link: BleBoardLink }

/** Resolves the UART controller device entry in `catalog` (via `controller.kind === 'uart'`). */
const uartDeviceType = (catalog: ServiceCatalog) => {
  const found = [...catalog.devices.values()].find((d) => d.controller?.kind === 'uart')
  if (!found) throw new Error('No UART controller device descriptor found in the catalog.')
  return found
}

/** The master's UART to the other board: its controller, rate, and the master's own GPIO pins. */
export interface BridgeWire {
  readonly uart: number
  /** The master's TX pin: it goes to the other board's RX. */
  readonly tx: number
  /** The master's RX pin: it comes from the other board's TX. */
  readonly rx: number
  /** The other board's console rate (`CONFIG_ESP_CONSOLE_UART_BAUDRATE`). */
  readonly baud: number
  /** The slave session's dead-man: the other board's silence that ends it (`deadman_ms`, sys_session.md); absent or 0: none. */
  readonly deadmanMs?: number
  /** Its end is a safety event (`SYS_SESSION_SAFETY`): this board goes to its safe state when the other board falls silent. */
  readonly safety?: boolean
}

/** The provider id of a link's transport on the master: its BLE central, or the UART's of its controller. */
const linkProvider = (target: RemoteTarget): number => (target.kind === 'ble' ? BRIDGE_BLE_PROVIDER : bridgeUartProvider(target.wire.uart))

/** The calls that make a link on the master: its transport (the BLE central, or the framed UART), then the slave session on it. */
const linkCalls = (defs: LinkDefinitions, catalog: ServiceCatalog, target: RemoteTarget): readonly ServiceCall[] => {
  const transport = target.kind === 'ble'
    ? createProviderCall(catalog, BRIDGE_BLE_PROVIDER, 'ble_central', {
      addr_type: target.link.addrType,
      addr: parseBleAddr(target.link.addr),
      svc: defs.gatt.service,
      chr: defs.gatt.session,
      telem: defs.gatt.telemetry,
      rx_flags: bundledEnumValue('cmd_send_flag', 'CMD_SEND_NOWAIT'),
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
    } as never)
  const { safety, deadmanMs } = target.kind === 'ble' ? target.link : target.wire
  const attach = serviceCall(catalog, 'SESSION', 'ATTACH', {
    provider: linkProvider(target),
    flags: bundledEnumValue('session_flag', 'SYS_SESSION_SLAVE') | (safety ? bundledEnumValue('session_flag', 'SYS_SESSION_SAFETY') : 0),
    deadman_ms: deadmanMs ?? 0,
    modules: new Uint8Array(0),
  }, 'write')
  return [transport, attach]
}

/** The id of the settings record that holds the master's links (`SYS_ACTIONS_ID_LINKS`). */
export const linksRecordId = (): number => bundledEnumValue('settings_record', 'SYS_ACTIONS_ID_LINKS')

/** The frames of the links record: what makes every link of `targets`, run by the master at each boot, so it reaches them with no app. */
export const linkFrames = (defs: LinkDefinitions, catalog: ServiceCatalog, targets: readonly RemoteTarget[]): Uint8Array[] =>
  targets.flatMap((target) => linkCalls(defs, catalog, target)).map((call) => requestFrame(call.request))

/** The one reference of the board behind the master: which board it is, its hello says. */
export const REMOTE_BOARD: BleDeviceRef = { id: 'bridge', name: 'Remote board' }

/** Offset applied to proxied remote watch IDs so they never collide with master's `sys_watch_client` slots (`1..SYS_WATCH_CLIENT_MAX`). */
const PROXY_WATCH_ID_OFFSET = Math.max(64, bundledLimit('SYS_WATCH_CLIENT_MAX') + 1)
const PROXY_WATCH_ID_SPAN = 255 - PROXY_WATCH_ID_OFFSET

const WATCH_HDR_SIZE = structSize('sys_watch_entry_hdr')
const WATCH_OWNER_OFF = structOffset('sys_watch_entry_hdr', 'owner')
const WATCH_ID_OFF = structOffset('sys_watch_entry_hdr', 'id')
const SERVICE_FRAME_HDR_SIZE = structSize('cmd_service_frame_hdr')

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Proxies a `RunitLink` session to the slave board (wired over UART or wireless over BLE central) through the master's
 * already-open `SYS_SESSION_SLAVE` session using `SESSION FORWARD` (and relayed `errors`/`events`/`watches`/`vm` streams).
 * Master's slave session is never torn down when switching perspectives, so master's VM keeps calling the slave's devices
 * with zero interruption.
 */
export class ProxyPlatform implements BlePlatform {
  readonly available = true
  private readonly catalog: ServiceCatalog
  private readonly services: Services
  private readonly sessions: Sessions
  private frames = 0

  constructor(
    private readonly master: RunitLink,
    private readonly target: () => RemoteTarget,
    /** Every link the master keeps (its record holds them all), with or without this one. */
    private readonly links: () => readonly RemoteTarget[],
  ) {
    this.catalog = master.catalog
    this.services = new Services(master)
    this.sessions = new Sessions(master, this.services)
  }

  /** Provider id of the slave transport (`BRIDGE_BLE_PROVIDER`, or the bridge UART's of its controller). */
  activeProvider(): number {
    return linkProvider(this.target())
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

  /** Ensures master has its slave transport attached as `SYS_SESSION_SLAVE` without disturbing an already-attached session. */
  async ensureSlave(): Promise<void> {
    if (this.master.state !== 'connected') throw new Error('The main board is not connected.')
    const provider = this.activeProvider()
    const list = await this.sessions.peers({ timeoutMs: 1500 })
    const existing = list.find((p) => p.provider === provider)
    if (existing) return
    await this.attachSlave()
  }

  /** Forces a fresh `SYS_SESSION_SLAVE` attach and stores the link in the master's record, so the master makes it at every boot. */
  async attachSlave(): Promise<void> {
    if (this.master.state !== 'connected') throw new Error('The main board is not connected.')
    const t = this.target()
    await this.releaseTransport(t)
    for (const call of linkCalls(this.master.defs, this.catalog, t)) await this.services.send(call)
    await storeRecord(this.master, this.catalog, linksRecordId(), linkFrames(this.master.defs, this.catalog, [...this.otherLinks(), t]))
  }

  /** The master's links but this one: a link is told by its transport, of which the master has one each. */
  private otherLinks(): readonly RemoteTarget[] {
    return this.links().filter((l) => linkProvider(l) !== this.activeProvider())
  }

  private releaseTransport(t: RemoteTarget): Promise<void> {
    return t.kind === 'ble' ? this.releaseBle() : this.releaseUart(t.wire)
  }

  private async releaseBle(): Promise<void> {
    await this.services.call('SESSION', 'DETACH', { provider: BRIDGE_BLE_PROVIDER }, { side: 'write', timeoutMs: 1000, label: 'BLE slave SESSION DETACH' }).catch(() => undefined)
    const remove = serviceCall(this.catalog, PROVIDER_COMMANDS.service, PROVIDER_COMMANDS.remove, undefined, 'write', BRIDGE_BLE_PROVIDER)
    await this.services.send(remove, { timeoutMs: 1000, label: 'BLE central PROVIDER REMOVE' }).catch(() => undefined)
  }

  /** Takes the wire's slave session and UART off the master (with the UART its provider); nothing when the master has none. */
  private async releaseUart(wire: BridgeWire): Promise<void> {
    await this.services.call('SESSION', 'DETACH', { provider: bridgeUartProvider(wire.uart) }, { side: 'write', timeoutMs: 1000, label: 'bridge SESSION DETACH' }).catch(() => undefined)
    const lifecycle = lifecycleOf(this.catalog)
    const { value } = await this.services.device(this.catalog.allDevices!, lifecycle.id, 'LIST', undefined, { side: 'read', label: 'devices LIST (bridge)' })
    const id = bridgeDevice(wire.uart)
    const there = (value as readonly Record<string, unknown>[]).find((row) => Number(row.id) === id)
    if (!there) return
    if (Number(there.type_id) !== uartDeviceType(this.catalog).typeId) throw new Error(`The main board's device ${id} is not a UART: the bridge needs that ID.`)
    await this.services.device(id, lifecycle.id, 'REMOVE', undefined, { side: 'write', label: 'bridge UART REMOVE' })
  }

  /** Releases the active slave session and its transport on master, and takes the link out of the master's record. */
  async release(): Promise<void> {
    await this.releaseTransport(this.target())
    const others = this.otherLinks()
    if (others.length > 0) await storeRecord(this.master, this.catalog, linksRecordId(), linkFrames(this.master.defs, this.catalog, others))
    else await removeRecord(this.master, this.catalog, linksRecordId()).catch(() => undefined)
  }

  async open(_device: BleDeviceRef, spec: OpenSpec, handlers: OpenHandlers): Promise<BleChannel> {
    this.frames = 0
    if (this.master.state !== 'connected') throw new Error('The main board is not connected.')
    await this.ensureSlave()

    const t = this.target()
    const provider = this.activeProvider()
    // Wait for master's slave session to complete its HELLO handshake with the board behind it.
    let peer = (await this.sessions.peers({ timeoutMs: 1500 })).find((p) => p.provider === provider && p.open && p.peerId !== undefined && p.peerId > 0)
    const deadline = Date.now() + (t.kind === 'ble' ? 8000 : 6000)
    while (!peer && Date.now() < deadline && this.master.state === 'connected') {
      await sleep(250)
      peer = (await this.sessions.peers({ timeoutMs: 1500 }).catch(() => [])).find((p) => p.provider === provider && p.open && p.peerId !== undefined && p.peerId > 0)
    }
    if (!peer || peer.peerId === undefined) {
      throw new Error(t.kind === 'ble' ? 'No BLE slave board answered on the master BLE session.' : 'No wired board answered on the master UART session.')
    }

    const boardId = peer.peerId
    const buildId = peer.buildId
    const bootId = ((this.master.session?.bootId ?? 1) ^ (boardId << 8) ^ (buildId & 0xff)) >>> 0 || 1 // 0 is a hello's "none"
    const defs = this.master.defs
    let clientId = defs.src.clientFirst
    let closed = false

    const deliverSession = (raw: Uint8Array) => {
      if (closed) return
      this.frames++
      handlers.onFrame(spec.write, raw)
    }

    const offStatus = this.master.onStatus((status) => {
      if (status.state !== 'connected' && !closed) {
        closed = true
        cleanup()
        handlers.onClosed('The main board disconnected.')
      }
    })

    // Relay PUSH streams originating from `boardId` that master forwards up over BLE.
    const offStream = this.master.onStream((sf) => {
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

    const cleanup = () => {
      offStatus()
      offStream()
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
      // Never forward SYS BYE over master's slave session: that would end master's session with the slave!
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
        const answer = await this.master.request(forward.request, { timeoutMs: 4500, label: `${forward.label} (${boardId})` })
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
