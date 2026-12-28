import { firmwareConst } from '@backend'
import type { BleBoardLink, ServiceCatalog } from '@backend'
import { BOARD_ID_LAST, emptyPart, isBoardId, linkBetween, linksOf, withBoardEntry } from '../project/projectFile'
import type { BoardLink, BoardPart, BoardView, KnownBoardDevice, ProjectBoard, ProjectDevice, ProjectFile } from '../project/projectFile'
import { freshId } from '../project/references'
import { linkKey, linkName } from '../linkedBoards/linkedBoards'
import { boardDeviceId, boardType, configPins, nextDeviceId, usedDevices } from '../devices/devices'
import { isInterfaceType } from '../interfaces/interfaces'
import type { DeviceInfo, RemoteBoardContext } from '../devices/devices'
import { BOARD_KINDS, bundledBoard } from '../devices/boardDescriptor'
import type { BoardDescriptor } from '../devices/boardDescriptor'
import { defaultProfileId } from '../devices/profileLibrary'
import { sourcesOf } from '../screens/screenBindings'

/*
 * The boards of the project, pure (no link, no UI). They are equal: which one the app is connected to is told by the
 * board, and which one leads another follows from the aliases the user's program uses.
 *
 *   boardFound     which board of the project the app reaches, over its own connection or over a link
 *   idStep         what is done about its id: kept, taken by the project, given to the board
 *   rememberBoard  what the board says of itself, in the project
 *   aliases        a device of another board (`ProjectDevice.board`) is made there, and is an alias on this board
 *                  (devices.ts `remoteFrame`): every board has one of each device of the boards it is linked with, or
 *                  may be once linked
 */

/* ---- names ---- */

/** The longest board name: what the board keeps (`BOARD_NAME_SIZE - 1`, from `firmware.json`). */
export const BOARD_NAME_MAX = firmwareConst('BOARD_NAME_SIZE') - 1

const sameName = (a: string) => (b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The names of the project's boards but board `self`. */
const otherNames = (project: ProjectFile, self: number | undefined): string[] => project.boards.filter((b) => b.id !== self).map((b) => b.name)

/**
 * Why `name` cannot be the name of board `self`, or none: it is kept on the board (1 to `BOARD_NAME_MAX` printable
 * ASCII characters) and is its BLE and MQTT name, so no two boards of the project share one (case apart).
 */
export const boardNameError = (project: ProjectFile, name: string, self: number): string | undefined => {
  const trimmed = name.trim()
  if (!trimmed) return 'A board needs a name.'
  if (trimmed.length > BOARD_NAME_MAX) return `A board name is at most ${BOARD_NAME_MAX} characters.`
  if (!/^[ -~]+$/.test(trimmed)) return 'A board name is plain ASCII: letters, digits, spaces and punctuation.'
  const taken = otherNames(project, self).find(sameName(trimmed))
  return taken !== undefined ? `Another board of the project is called ${taken}.` : undefined
}

/** `wanted`, or (it is taken) the first of `wanted-2`, `wanted-3`, … no other board of the project than `self` has. */
export const freeBoardName = (project: ProjectFile, wanted: string, self?: number): string => {
  const base = wanted.trim().slice(0, BOARD_NAME_MAX) || 'runit'
  const names = otherNames(project, self)
  let name = base
  for (let n = 2; names.some(sameName(name)); n++) name = `${base.slice(0, BOARD_NAME_MAX - String(n).length - 1)}-${n}`
  return name
}

/** A name the app made (`addBoard`), not the user. */
const isMadeBoardName = (name: string): boolean => /^Board \d+$/.test(name)

/** The name of a board of the project by its id. */
export const boardNameOf = (project: Pick<ProjectFile, 'boards'>, id: number | undefined): string | undefined =>
  id === undefined ? undefined : project.boards.find((b) => b.id === id)?.name

/* ---- which board it is ---- */

/** What a board says of itself when the app reaches it. */
export interface FoundBoard {
  /** Its id (0: it was given none). */
  readonly id: number
  /** Its BLE address, where the way to it tells one. */
  readonly address?: string
  /** The project it was written with, and which board of it it is (boardSync.ts `ProjectTag`). */
  readonly tag?: { readonly project: string; readonly board: number }
}

/** Where it was found: on link `key`, or (`shown`, the board whose view is open) at the app's own connection. */
export type FoundAt = { readonly key: string } | { readonly shown: number }

/** The app never reached this board: no BLE address, no devices read from it (made with it away, `addBoard`). */
export const neverMet = (b: ProjectBoard): boolean => !b.ble && !b.knownDevices

/**
 * The board of the open project (`current`) the app has found, the surest sign first: the one its tag names, the one
 * with its BLE address, the one with its id (when no other address is known of it), the one the link names; then the
 * first never met that is on no link. The app's own connection is always one: the shown board, when it was never met or
 * nothing else fits. `present`: the boards the app reaches some other way, which it cannot be. Undefined: a board the
 * project does not have.
 */
export function boardFound(project: ProjectFile, current: string, found: FoundBoard, at: { readonly shown: number }, present?: ReadonlySet<number>): ProjectBoard
export function boardFound(project: ProjectFile, current: string, found: FoundBoard, at: FoundAt, present?: ReadonlySet<number>): ProjectBoard | undefined
export function boardFound(project: ProjectFile, current: string, found: FoundBoard, at: FoundAt, present: ReadonlySet<number> = new Set()): ProjectBoard | undefined {
  const boards = project.boards.filter((b) => !present.has(b.id))
  const byId = (id: number | undefined) => boards.find((b) => b.id === id)
  const isOther = (b: ProjectBoard | undefined) => !!found.address && !!b?.ble && b.ble.addr !== found.address
  const named = byId(found.id)
  const known = (found.tag?.project === current ? byId(found.tag.board) : undefined)
    ?? (found.address ? boards.find((b) => b.ble?.addr === found.address) : undefined)
    ?? (isOther(named) ? undefined : named)
  if (known) return known
  const unmet = boards.filter(neverMet)
  const unlinked = unmet.find((b) => linksOf(project.links, b.id).length === 0)
  if ('shown' in at) return unmet.find((b) => b.id === at.shown) ?? unlinked ?? unmet[0] ?? byId(at.shown) ?? project.boards[0]!
  const linked = byId(project.links.find((l) => linkKey(l) === at.key)?.to)
  return linked && !isOther(linked) ? linked : unlinked
}

/** The boards the parts name: those their aliases are of, and those whose values their screens show. */
const namedBoards = (project: ProjectFile): ReadonlySet<number> => new Set(project.boards.flatMap(({ part }) => [
  ...part.devices.map((d) => d.board),
  ...(part.screens?.objects ?? []).flatMap((o) => sourcesOf(o).map((s) => s.board)),
]).filter((id) => id !== undefined))

/** The id of a new board: the lowest no board of the project has, nor `taken`, nor a part still names (a forgotten board's). */
export const freeBoardId = (project: ProjectFile, taken?: number): number =>
  freshId(1, BOARD_ID_LAST, new Set([...project.boards.map((b) => b.id), ...(taken !== undefined ? [taken] : [])]), namedBoards(project)) ?? BOARD_ID_LAST + 1

/** What is done about the id a board says: nothing, the project's board takes it (`to`), or the board is given `id`. */
export type IdStep = { readonly kind: 'kept' } | { readonly kind: 'taken'; readonly to: number } | { readonly kind: 'given'; readonly id: number }

/**
 * What is done about the id board `found` says, being board `board` of the project (`current`). The project's id wins,
 * but a board never met, nor written with this project, keeps a free id of its own. `refused`: the board refuses a
 * linked one that says the same id (`ERR_SESSION_ID_TAKEN`). That one is not reachable then, so this one is given
 * another, and the project's board follows it.
 */
export const idStep = (project: ProjectFile, current: string, board: ProjectBoard, found: FoundBoard, refused = false): IdStep => {
  if (refused && found.id === board.id) return { kind: 'given', id: freeBoardId(project, found.id) }
  if (found.id === board.id) return { kind: 'kept' }
  const free = !refused && isBoardId(found.id) && !project.boards.some((b) => b.id === found.id)
  return free && neverMet(board) && found.tag?.project !== current ? { kind: 'taken', to: found.id } : { kind: 'given', id: board.id }
}

/**
 * What is done about the project a board that connects was written with (its tag): `stay` in the open one (it is that one, or
 * `settled`: that project was opened for a board, written to one or turned down before, so a link that comes back or a
 * board that restarts changes nothing under the user's hands), `open` it, or `ask` the user first (OtherProject.tsx): the
 * app does not have it, or the open project was changed since it was opened (`changed`).
 */
export const projectOfTag = (
  tag: { readonly project: string } | undefined,
  { current, settled, changed, has }: { readonly current: string; readonly settled: string | undefined; readonly changed: boolean; readonly has: (project: string) => boolean },
): 'stay' | 'open' | 'ask' =>
  !tag || tag.project === current || tag.project === settled ? 'stay' : changed || !has(tag.project) ? 'ask' : 'open'

/* ---- the project's boards ---- */

/**
 * The project with a board on no link yet: `id` (the lowest free one), a name of its own, the default profile and
 * nothing else.
 */
export const addBoard = (project: ProjectFile, id = freeBoardId(project)): ProjectFile => {
  if (project.boards.some((b) => b.id === id)) return project
  let n = project.boards.length + 1
  while (project.boards.some((b) => sameName(`Board ${n}`)(b.name))) n++
  return { ...project, boards: [...project.boards, { id, name: `Board ${n}`, part: { ...emptyPart(), profile: defaultProfileId() } }] }
}

/** The project without board `id` and the links it makes; a link to it has no known end. The last board stays. */
export const forgetBoard = (project: ProjectFile, id: number): ProjectFile => {
  const boards = project.boards.filter((b) => b.id !== id)
  if (boards.length === 0 || boards.length === project.boards.length) return project
  return { ...project, boards, links: withoutEnd(project.links.filter((l) => l.from !== id), (l) => l.to === id), ...(project.desk ? { desk: project.desk.filter((p) => p.board !== id) } : {}) }
}

/** `links` with no known end on those `which` says. */
const withoutEnd = (links: readonly BoardLink[], which: (link: BoardLink) => boolean): BoardLink[] => links.map((l) => {
  if (!which(l)) return l
  const { to: _to, ...rest } = l
  return rest
})

/** Board `id` is the one on the other end of link `key`, and of no other link of the board that makes it. */
export const withLinkEnd = (project: ProjectFile, key: string, id: number | undefined): ProjectFile => {
  const link = project.links.find((l) => linkKey(l) === key)
  if (!link || link.to === id || link.from === id) return project
  const links = withoutEnd(project.links, (l) => l === link || (id !== undefined && l.to === id && l.from === link.from))
  return { ...project, links: id === undefined ? links : links.map((l) => (linkKey(l) === key ? { ...l, to: id } : l)) }
}

/** What a board says of itself once it is known which board of the project it is. */
export interface BoardFacts {
  /** The name it keeps. */
  readonly name?: string
  readonly ble?: BleBoardLink
  readonly knownDevices?: readonly KnownBoardDevice[]
  /** Its part in the project it was written with, when that is another one (`partOf`). */
  readonly part?: BoardPart
}

/** Whether a board's part holds nothing yet: no device, no block, no variable, no action, no screen. */
const isEmptyPart = (part: BoardPart): boolean =>
  part.devices.length === 0 && part.program.blocks.length === 0 && part.program.variables.length === 0 && part.actions.length === 0 && !part.screens?.objects.length

/**
 * The project with what board `id` says of itself. The name the user gave it stays; one the app made gives way to the
 * board's own the first time it is met. Its part of another project is taken while its own holds nothing. The same
 * project when nothing changes.
 */
export const rememberBoard = (project: ProjectFile, id: number, facts: BoardFacts): ProjectFile => withBoardEntry(project, id, (board) => {
  const next: ProjectBoard = {
    ...board,
    ...(facts.name && neverMet(board) && isMadeBoardName(board.name) ? { name: freeBoardName(project, facts.name, id) } : {}),
    ...(facts.ble ? { ble: facts.ble } : {}),
    ...(facts.knownDevices?.length ? { knownDevices: facts.knownDevices } : {}),
    ...(facts.part && isEmptyPart(board.part) ? { part: facts.part } : {}),
  }
  return JSON.stringify(next) === JSON.stringify(board) ? board : next
})

/** What board `id` runs of `project`, with no aliases: what a board written with another project brings with it. */
export const partOf = (project: ProjectFile, id: number): BoardPart | undefined => {
  const part = project.boards.find((b) => b.id === id)?.part
  if (!part) return undefined
  const devices = part.devices.filter((d) => d.board === undefined)
  return { ...part, devices, pinAliases: part.pinAliases.filter((a) => !part.devices.some((d) => d.board !== undefined && d.id === a.device)) }
}

/**
 * Whether boards `a` and `b` do not meet: both are linked, and not with each other. A board on no link yet may be
 * linked with any (it was made with it away), and so may one whose link's other end is not known.
 */
export const elsewhere = (links: readonly BoardLink[], a: number, b: number): boolean => {
  const placed = (id: number) => linksOf(links, id).length > 0 && linksOf(links, id).every((l) => l.to !== undefined)
  return placed(a) && placed(b) && !linkBetween(links, a, b)
}

/**
 * What is wrong with the boards for the one of this view: a name twice, two links between the same two boards (their
 * sessions refuse each other), a device or a value of a board it does not meet, a device using a pin of a device on
 * another board (a pin is wired on its own board).
 */
export const boardProblems = (view: BoardView, catalog: ServiceCatalog): string[] => {
  const problems: string[] = []
  const boards = [{ id: view.id, name: view.name }, ...view.boards]
  boards.forEach((b, i) => {
    const twin = boards.findIndex((o) => sameName(o.name)(b.name))
    if (twin !== i) problems.push(`Two boards are called ${boards[twin]!.name}: each needs a name of its own.`)
  })
  for (const other of view.boards) {
    const [first, second] = view.links.filter((l) => linkBetween([l], view.id, other.id))
    if (first && second) problems.push(`${view.name} and ${other.name} have two links (${linkName(first)}, ${linkName(second)}): two boards take one, disconnect the other.`)
  }
  /** Why this board has nothing of board `id`; undefined when it can. */
  const away = (id: number): string | undefined => {
    const other = view.boards.find((b) => b.id === id)
    return !other ? `a board the project does not have (${id})` : elsewhere(view.links, view.id, id) ? `${other.name}, which has no link with ${view.name}` : undefined
  }
  const used = usedDevices(view)
  const boardOf = (device: number) => view.devices.find((d) => d.id === device)?.board
  for (const d of view.devices) {
    if (d.board !== undefined) {
      const why = used.has(d.id) ? away(d.board) : undefined
      if (why) problems.push(`${d.name} is on ${why}.`)
      continue
    }
    for (const use of configPins(catalog.devices.get(d.type), d.config)) {
      if (boardOf(use.pin.device) !== undefined) problems.push(`${d.name}: ${use.use} is a pin of another board: a device uses the pins of its own board.`)
    }
  }
  for (const object of view.screens?.objects ?? []) {
    const why = sourcesOf(object).map((s) => (s.board === undefined ? undefined : away(s.board))).find(Boolean)
    if (why) problems.push(`${object.name} shows a value of ${why}.`)
  }
  return problems
}

/* ---- devices on another board ---- */

/** The aliases of board `id`'s devices in a board's part. */
export const devicesOn = (part: BoardPart, id: number): ProjectDevice[] => part.devices.filter((d) => d.board === id)

/**
 * The devices another board has: those of its profile (with the names the profile gives them), then those it made since (a row
 * of its registry's LIST, `{ id, type_id, remote }`, a type id read as the variant of the board's MCU `platform`), named by that
 * board's own project when present, else by their type and id. A row whose type this app does not know is left out, and so is a
 * device of a third board (`remote`): the firmware refuses its use through another board.
 */
export const linkedBoardDevices = (
  catalog: ServiceCatalog,
  profile: readonly KnownBoardDevice[],
  rows: readonly { readonly id: unknown; readonly type_id: unknown; readonly remote: unknown }[],
  projectDevices: readonly { readonly id: number; readonly name: string }[] = [],
  platform?: string,
): KnownBoardDevice[] => {
  const found = [...profile]
  for (const row of rows) {
    const id = Number(row.id)
    if (row.remote || found.some((d) => d.id === id)) continue
    const type = catalog.typeOf(Number(row.type_id), platform)
    if (!type) continue
    const ownName = projectDevices.find((d) => d.id === id)?.name.trim()
    found.push({ id, type: type.id, name: ownName || `${type.label} ${id}` })
  }
  return found
}

/**
 * The devices board `other` has once its part of the project is written: those of its profile and of its part (`planned`, its
 * view's `deviceList`, made with the board away or not), then those last read from it (`knownDevices`) that are not among them.
 */
export const boardDevicesOf = (other: ProjectBoard, planned: readonly DeviceInfo[] = []): KnownBoardDevice[] => {
  const found: KnownBoardDevice[] = planned.filter((d) => d.board === undefined && d.type).map((d) => ({ id: d.id, type: d.type!.id, name: d.name }))
  for (const known of other.knownDevices ?? []) if (!found.some((d) => d.id === known.id)) found.push(known)
  return found
}

/** The name an alias of `known` on board `other` gets here. */
const aliasName = (other: ProjectBoard, known: KnownBoardDevice): string =>
  known.name.toLowerCase().includes(other.name.toLowerCase()) ? known.name : `${other.name} ${known.name}`

/** Whether an alias's name is one made for its type (the type's, or a bundled board's name for it), not one the user gave. */
const isMadeName = (catalog: ServiceCatalog, other: ProjectBoard, alias: ProjectDevice): boolean => {
  const label = catalog.devices.get(alias.type)?.label
  const names = BOARD_KINDS.flatMap((kind) => bundledBoard(kind).devices.filter((d) => boardType(catalog, d.descriptor)?.id === alias.type).map((d) => d.name))
  if (label) names.push(label, `${label} ${boardDeviceId(alias)}`)
  return names.some((name) => alias.name === name || alias.name === aliasName(other, { id: 0, type: alias.type, name }))
}

/** What `withBoardAliases` needs of the view: which board it is, the others and the links. */
export type AliasPlace = Pick<BoardView, 'id' | 'boards' | 'links'>

/**
 * The part of a board with the aliases matching the devices each board it may meet has (`boardDevicesOf`, but its bus
 * and port controllers, which stay its own). A device not there yet gets the next free id here and the board's name in
 * its own; an alias of a device now of another type takes that type, and its name unless the user gave one; an alias of
 * a device that is gone goes, with its pin aliases (not while nothing is known of the board). One of a board gone from
 * the project, or linked elsewhere only, goes unless something here uses it (`boardProblems` tells then). `planned`:
 * each board's devices by its part of the project. The same part when nothing changes.
 */
export const withBoardAliases = (part: BoardPart, { id, boards, links }: AliasPlace, catalog: ServiceCatalog, board: BoardDescriptor, planned: readonly RemoteBoardContext[] = []): BoardPart => {
  const used = usedDevices(part)
  let next = part
  const drop = (gone: (alias: ProjectDevice) => boolean) => {
    const dropped = new Set(next.devices.filter((d) => d.board !== undefined && gone(d)).map((d) => d.id))
    if (dropped.size > 0) next = { ...next, devices: next.devices.filter((d) => !dropped.has(d.id)), pinAliases: next.pinAliases.filter((a) => !dropped.has(a.device)) }
  }
  const met = boards.filter((b) => !elsewhere(links, id, b.id))
  drop((d) => !met.some((b) => b.id === d.board) && !used.has(d.id))
  for (const other of met) {
    const there = boardDevicesOf(other, planned.find((p) => p.boardId === other.id)?.devices)
    if (there.length === 0) continue
    drop((d) => d.board === other.id && !there.some((known) => known.id === boardDeviceId(d)))
    for (const alias of devicesOn(next, other.id)) {
      const known = there.find((d) => d.id === boardDeviceId(alias))
      if (!known || known.type === alias.type || !catalog.devices.get(known.type)) continue
      const retyped = { ...alias, type: known.type, name: isMadeName(catalog, other, alias) ? aliasName(other, known) : alias.name }
      next = { ...next, devices: next.devices.map((d) => (d.id === alias.id ? retyped : d)) }
    }
    for (const known of there) {
      const type = catalog.devices.get(known.type)
      if (!type || isInterfaceType(type) || devicesOn(next, other.id).some((d) => boardDeviceId(d) === known.id)) continue
      next = { ...next, devices: [...next.devices, { id: nextDeviceId(next, board), type: known.type, name: aliasName(other, known), board: other.id, remoteId: known.id }] }
    }
  }
  return next
}

/**
 * Whether an alias comes back by itself (`withBoardAliases`), so it is not removed here: a board this one may meet has
 * its device (`boardDevicesOf`: last read, or of its part of the project, `remoteDevices` of a hydrated alias).
 */
export const isKnownRemoteDevice = (view: AliasPlace, device: { readonly id: number; readonly board?: number; readonly remoteId?: number; readonly remoteDevices?: readonly DeviceInfo[] }): boolean => {
  const target = view.boards.find((b) => b.id === device.board)
  if (!target || elsewhere(view.links, view.id, target.id)) return false
  return boardDevicesOf(target, device.remoteDevices).some((known) => known.id === boardDeviceId(device))
}

/** One section of the Devices explorer for another board: the board's id, its name, and the devices on it. */
export interface RemoteBoardGroup<T extends { readonly board?: number }> {
  readonly id: number
  readonly name: string
  readonly devices: readonly T[]
}

/**
 * The aliases, one section per board: every other board this one may meet (in order, even while empty), then the boards
 * other aliases are of.
 */
export const remoteBoardGroups = <T extends { readonly board?: number }>(view: AliasPlace, devices: readonly T[]): RemoteBoardGroup<T>[] => {
  const on = (id: number) => devices.filter((d) => d.board === id)
  const groups = view.boards.map((b) => ({ id: b.id, name: b.name.trim() || `Board ${b.id}`, devices: on(b.id) }))
    .filter((g) => g.devices.length > 0 || !elsewhere(view.links, view.id, g.id))
  const gone = [...new Set(devices.map((d) => d.board))].filter((id): id is number => id !== undefined && !view.boards.some((b) => b.id === id))
  return [...groups, ...gone.map((id) => ({ id, name: `Board ${id}`, devices: on(id) }))]
}

/**
 * Concise label for a remote device inside its own board's section: strips a leading `<boardName> ` prefix when something remains,
 * so the section header is not repeated on every row.
 */
export const remoteDeviceLabel = (deviceName: string, boardName: string): string => {
  const prefix = boardName.trim()
  if (!prefix) return deviceName
  if (deviceName.length > prefix.length + 1 && deviceName.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase() && deviceName[prefix.length] === ' ') {
    const rest = deviceName.slice(prefix.length + 1).trim()
    if (rest) return rest
  }
  return deviceName
}
