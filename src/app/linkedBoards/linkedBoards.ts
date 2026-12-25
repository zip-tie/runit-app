import type { BlePlatform, LinkTarget, RemoteTarget } from '@backend'
import { linkBetween } from '../project/projectFile'
import type { BoardLink, BoardView, ProjectFile } from '../project/projectFile'
import type { RemoteBoard } from './useLinkedBoards'

/*
 * How a link between two boards is told apart, and what the app tells the user when the board on its other end does not
 * come. Pure.
 */

/**
 * The platform of a board's view while the app has no way to the board: nothing to open, so its view works on its part
 * of the project alone.
 */
export const AWAY_PLATFORM: BlePlatform = {
  available: false,
  requestDevice: () => Promise.reject(new Error('The board is not linked.')),
  knownDevices: () => Promise.resolve([]),
  open: () => Promise.reject(new Error('The board is not linked.')),
}

/** What a board has one link on: its controller (`uart:1`), or its BLE central to that board (`ble:AA:BB:…`). */
const transportKey = (target: LinkTarget): string => (target.kind === 'uart' ? `uart:${target.wire.uart}` : `ble:${target.link.addr.toUpperCase()}`)

/** A link's key in the project: the board that makes it and its transport there (`1/uart:1`). */
export const linkKey = (link: BoardLink): string => `${link.from}/${transportKey(link)}`

/** A link's transport as the user reads it: `UART1`, `Bluetooth`. */
export const linkName = (target: LinkTarget): string => (target.kind === 'uart' ? `UART${target.wire.uart}` : 'Bluetooth')

/** The board on the other end of a link board `id` is on; undefined while it is not known. */
export const farEnd = (link: BoardLink, id: number): number | undefined => (link.from === id ? link.to : link.from)

/**
 * The key of the link board `peer` makes to board `own`, which has a session of its with it over a wire or by radio
 * (`kind`) on none of its own links, when the project does not know yet where that link leads. Undefined when the two
 * have a link in the project (the session is on that one), when the link goes to the address of another board, or when
 * `peer` makes several that fit.
 */
export const linkMet = ({ boards, links }: Pick<ProjectFile, 'boards' | 'links'>, peer: number, own: number, kind: LinkTarget['kind']): string | undefined => {
  if (linkBetween(links, peer, own)) return undefined
  const sameAddr = (a: string | undefined, b: string) => a?.toUpperCase() === b.toUpperCase()
  const known = boards.find((b) => b.id === own)?.ble?.addr
  const leadsHere = (l: BoardLink) => l.kind === 'uart' || (known ? sameAddr(known, l.link.addr) : !boards.some((b) => sameAddr(b.ble?.addr, l.link.addr)))
  const open = links.filter((l) => l.from === peer && l.to === undefined && l.kind === kind && leadsHere(l))
  return open.length === 1 ? linkKey(open[0]!) : undefined
}

/**
 * The other board of a link as board `own` reaches it: over the transport `own` makes, or (the other one makes it) by
 * its session with that board.
 */
export const targetFrom = (link: BoardLink, own: number): RemoteTarget => {
  if (link.from !== own) return { kind: 'peer', board: link.from }
  return link.kind === 'uart' ? { kind: 'uart', wire: link.wire } : { kind: 'ble', link: link.link }
}

/**
 * A board linked to the connected one as the connection panel lists it: its name in the project once it is known which
 * board it is, else the BLE board's advertised name or address, else `Board on UART1`; and the link (`detail`): the BLE
 * address, or the UART.
 */
export const linkedBoardRow = (link: BoardLink, name: string | undefined): { name: string; detail: string } =>
  link.kind === 'ble'
    ? { name: name ?? (link.link.name || link.link.addr), detail: link.link.addr }
    : { name: name ?? `Board on ${linkName(link)}`, detail: linkName(link) }

/**
 * How the board of a view reaches board `id` (CREATE_REMOTE's link, sys_device_remote.md): by radio, or over a wire.
 * Not linked: a wire.
 */
export const boardLinkKind = (view: Pick<BoardView, 'id' | 'links'>, id: number): 'wired' | 'wireless' =>
  linkBetween(view.links, view.id, id)?.kind === 'ble' ? 'wireless' : 'wired'

/**
 * What a link does now, in words. `remote`: it among the connected board's links; `known`: the app is connected to a
 * board of the project; `maker`: the name of the board that makes it. A link of two other boards is known by the
 * project alone.
 */
export const linkStatus = (remote: Pick<RemoteBoard, 'state' | 'reason' | 'linkError' | 'detecting'> | undefined, known: boolean, maker: string): string => {
  if (!known) return 'Not known: the app is connected to no board'
  if (!remote) return `Between two other boards: ${maker} makes it when it is written`
  if (remote.state === 'connected') return remote.detecting ? 'Linked, detecting the board…' : 'Linked'
  const reason = remote.linkError ?? remote.reason
  return `Linking…${reason ? ` · ${reason}` : ''}`
}

/**
 * Why the board on the other end of a link is not there. `heard`: packets that came from it in the last attempt. A
 * board that is heard but opens no session does not hear the connected one (it greets by itself, once a second); one
 * not heard at all is not on the line.
 */
export const remoteReason = (reason: string | undefined, heard: number, connected: boolean): string | undefined => {
  if (!connected) return 'Waiting for the connected board.'
  if (!reason) return undefined
  if (heard > 0) {
    return `The other board is heard but does not answer: check the wire from the connected board's TX to its RX. A USB-UART bridge on that board drives its RX too: unplug its UART USB and power it another way. (${reason})`
  }
  return `Nothing comes from the other board: check its power, both wires, the pins and the rate. (${reason})`
}
