import { lifecycleOf, Services, Sessions } from '@backend'
import type { RemoteTarget, RunitLink, ServiceCatalog } from '@backend'
import { bundledBoard } from '../devices/boardDescriptor'
import { withBoard } from '../devices/boardEditor'
import { readBoardProfile } from '../devices/boardProfile'
import { readProjectTag, writeProjectTag } from '../devices/boardSync'
import type { ProjectTag } from '../devices/boardSync'
import { DEVICE_COMMANDS, deviceList } from '../devices/devices'
import { storedBoard } from '../devices/useBoardProfile'
import { boardView, isBoardId } from '../project/projectFile'
import type { BoardProfile, KnownBoardDevice, ProjectBoard, ProjectFile } from '../project/projectFile'
import { statusRuns } from '../useVm'
import { addBoard, boardFound, boardNameError, freeBoardId, idStep, linkedBoardDevices, partOf, rememberBoard } from './boards'
import type { BoardFacts, FoundBoard } from './boards'

/*
 * The app meets a board, the same way over its own connection and over a link of the connected board:
 *
 *   1. which board of the project it is (boards.ts `boardFound`); one the project does not have is added
 *   2. its id: the board takes the project's with no restart, or the project the board's (`idStep`). With a program
 *      running and other boards linked the user is asked first, since their sessions with it start over
 *   3. what it says of itself goes in the project (`rememberBoard`), and the name the project has for it goes on the
 *      board
 *
 * Nothing here is thrown: a board that does not answer is met again when its link opens again.
 */

/** The project as meeting a board reads and changes it. */
export interface MeetProject {
  readonly project: ProjectFile
  /** The open project's id in the app's list. */
  readonly current: string
  readonly editReported: (change: (project: ProjectFile) => ProjectFile) => void
}

export interface MeetContext {
  readonly catalog: ServiceCatalog
  /** The open project as it is now. */
  readonly now: () => MeetProject
  /** Board `from` of the project has the id `to`, wherever the app names it. */
  readonly renumber: (from: number, to: number) => void
  /** The user's word on giving the board on `link` the id `id` while its program runs. */
  readonly ask: (link: RunitLink, id: number) => Promise<boolean>
  /** Another project of the list, by its id. */
  readonly readProject: (id: string) => ProjectFile | undefined
  /** What was last done about the id of the board met at each place: the same is not done twice in a row. */
  readonly given: Map<string, string>
}

/** Whether the program on `link`'s board runs. A board that does not say runs none. */
const programRuns = async (link: RunitLink, catalog: ServiceCatalog): Promise<boolean> => {
  try {
    const { value } = await new Services(link, catalog).call('VM', 'STATUS', undefined, { timeoutMs: 1500, label: 'VM STATUS' })
    return statusRuns(value)
  } catch {
    return false
  }
}

/** The name the board on `link` keeps with its id (none while it says none). */
const readBoardName = async (link: RunitLink, catalog: ServiceCatalog): Promise<string | undefined> => {
  const { name } = await new Sessions(link, new Services(link, catalog)).identity()
  return name || undefined
}

type ListRow = { readonly id: unknown; readonly type_id: unknown; readonly remote: unknown }

const listDevices = async (link: RunitLink, catalog: ServiceCatalog): Promise<readonly ListRow[]> => {
  if (catalog.allDevices === undefined) return []
  const { value } = await new Services(link, catalog).deviceHere(catalog.allDevices, lifecycleOf(catalog).id, DEVICE_COMMANDS.list, undefined, { side: 'read', label: 'board devices LIST' })
  return value as readonly ListRow[]
}

const settled = <T>(result: PromiseSettledResult<T>): T | undefined => (result.status === 'fulfilled' ? result.value : undefined)

/**
 * The id of the board after the step about it, and whether the board was given another one (its links to other boards
 * open again).
 */
interface Settled {
  readonly board: number
  readonly given: boolean
}

/**
 * Settles the id of the board on `link`, which is `board` of the project. `at`: where it is; `linked`: other boards
 * have sessions with it.
 */
const settleId = async (ctx: MeetContext, link: RunitLink, at: string, project: ProjectFile, board: ProjectBoard, found: FoundBoard & { readonly tag?: ProjectTag }, linked: boolean, refused = false): Promise<Settled> => {
  const { current } = ctx.now()
  const step = idStep(project, current, board, found, refused)
  if (step.kind === 'kept') {
    ctx.given.delete(at)
    return { board: board.id, given: false }
  }
  if (step.kind === 'taken') {
    ctx.renumber(board.id, step.to)
    return { board: step.to, given: false }
  }
  const change = `${found.id}>${step.id}`
  if (ctx.given.get(at) === change) return { board: board.id, given: false }
  ctx.given.set(at, change)
  if (linked && await programRuns(link, ctx.catalog) && !(await ctx.ask(link, step.id))) return { board: board.id, given: false }
  try {
    await new Sessions(link).setBoardId(step.id)
  } catch {
    return { board: board.id, given: false }
  }
  if (step.id !== board.id) {
    ctx.renumber(board.id, step.id)
    if (found.tag?.project === current) await writeProjectTag(link, ctx.catalog, { ...found.tag, board: step.id }).catch(() => undefined)
  }
  return { board: step.id, given: true }
}

/**
 * Puts what board `id` says of itself in the project, and gives it the name the project has for it when it says
 * another.
 */
const remember = async (ctx: MeetContext, link: RunitLink, id: number, said: string | undefined, facts: BoardFacts): Promise<void> => {
  const { project, editReported } = ctx.now()
  const next = rememberBoard(project, id, facts)
  editReported((p) => rememberBoard(p, id, facts))
  const name = next.boards.find((b) => b.id === id)?.name
  const boardId = link.session?.boardId
  if (!said || !name || name === said || !isBoardId(boardId) || boardNameError(next, name, id)) return
  await new Sessions(link).setIdentity(boardId, name).catch(() => undefined)
}

/** The board's BLE entry: what the project knows of it at that address, and its name. */
const bleEntry = (project: ProjectFile, id: number, addr: string, name: string | undefined, addrType = 0) => {
  const was = project.boards.find((b) => b.id === id)?.ble
  return { addr, addrType: was?.addr === addr ? was.addrType : addrType, ...(name ? { name } : was?.addr === addr && was.name ? { name: was.name } : {}) }
}

/** The board the app is connected to: board `board` of the project (useConnectedBoard.ts). */
export interface OwnBoard {
  readonly link: RunitLink
  readonly board: number
  readonly address?: string
  readonly tag?: ProjectTag
  /** Other boards are linked with it. */
  readonly linked: boolean
  /** It refuses a linked board that says its id. */
  readonly refused: boolean
}

export const OWN_PLACE = 'own'

/** Meets the board the app is connected to. */
export const meetOwn = async (ctx: MeetContext, { link, board, address, tag, linked, refused }: OwnBoard): Promise<void> => {
  const { project, current } = ctx.now()
  const entry = project.boards.find((b) => b.id === board)
  const id = link.session?.boardId
  if (!entry || id === undefined) return
  const settledId = await settleId(ctx, link, OWN_PLACE, project, entry, { id, ...(address ? { address } : {}), ...(tag ? { tag } : {}) }, linked, refused)
  // It holds the devices of the project it was written with: another one's are not this board's.
  const foreign = tag !== undefined && tag.project !== current
  const [nameResult, listResult] = await Promise.allSettled([readBoardName(link, ctx.catalog), foreign ? Promise.resolve([]) : listDevices(link, ctx.catalog)])
  const now = ctx.now()
  if (link.state !== 'connected' || now.current !== current) return
  const name = settled(nameResult)
  const view = boardView(now.project, settledId.board)
  const descriptor = storedBoard(view.profile, ctx.catalog)
  const knownDevices = linkedBoardDevices(ctx.catalog, [], settled(listResult) ?? [], deviceList(view, ctx.catalog, descriptor), descriptor.platform)
  await remember(ctx, link, settledId.board, name, {
    ...(name ? { name } : {}),
    ...(address ? { ble: bleEntry(now.project, settledId.board, address, name) } : {}),
    ...(knownDevices.length > 0 ? { knownDevices } : {}),
  })
}

/** A board on a link of the connected one. */
export interface LinkedPlace {
  readonly key: string
  readonly target: RemoteTarget
  readonly link: RunitLink
  /** The boards the app reaches some other way now: it is none of them. */
  readonly present: () => ReadonlySet<number>
}

/** A linked board as last read: the profile it holds (none: it keeps none) and its devices. */
export interface LinkedBoard {
  readonly id: number
  readonly profile?: BoardProfile
  /** The profile could not be read. */
  readonly unread?: boolean
  readonly devices: readonly KnownBoardDevice[]
}

/**
 * Which board of the project is at `place`; one the project does not have is added, under the id it says when that is
 * free.
 */
const boardAt = (ctx: MeetContext, place: LinkedPlace, found: FoundBoard): { readonly project: ProjectFile; readonly board: ProjectBoard } | undefined => {
  const { project, current, editReported } = ctx.now()
  const { target } = place
  if (target.kind === 'peer') {
    const board = project.boards.find((b) => b.id === target.board)
    return board && { project, board }
  }
  const board = boardFound(project, current, found, { key: place.key }, place.present())
  if (board) return { project, board }
  const id = isBoardId(found.id) && !project.boards.some((b) => b.id === found.id) ? found.id : freeBoardId(project)
  editReported((p) => addBoard(p, id))
  const added = addBoard(project, id)
  return { project: added, board: added.boards.find((b) => b.id === id)! }
}

/**
 * Meets the board on a link of the connected one: it, as read, and its id in the project. Undefined when it is to be
 * met again: it was given another id, so its link opens again, or the link dropped or the project changed meanwhile.
 */
export const meetLinked = async (ctx: MeetContext, place: LinkedPlace): Promise<LinkedBoard | undefined> => {
  const { link, target } = place
  const id = link.session?.boardId
  if (id === undefined) return undefined
  const { current } = ctx.now()
  const tag = await readProjectTag(link, ctx.catalog)
  if (link.state !== 'connected' || ctx.now().current !== current) return undefined
  const address = target.kind === 'ble' ? target.link.addr : undefined
  const found = { id, ...(address ? { address } : {}), ...(tag ? { tag } : {}) }
  const at = boardAt(ctx, place, found)
  if (!at) return undefined
  const { board, given } = await settleId(ctx, link, place.key, at.project, at.board, found, true)
  if (given) return undefined
  const [profileResult, listResult, nameResult] = await Promise.allSettled([readBoardProfile(link, ctx.catalog), listDevices(link, ctx.catalog), readBoardName(link, ctx.catalog)])
  const now = ctx.now()
  if (link.state !== 'connected' || now.current !== current) return undefined
  const stored = settled(profileResult)
  const base = bundledBoard()
  const profile = stored && withBoard(stored, base)
  const planned = now.project.boards.find((b) => b.id === board)?.part.devices ?? []
  const devices = linkedBoardDevices(ctx.catalog, (stored?.devices ?? []).map((d) => ({ id: d.id, type: d.type, name: d.name })), settled(listResult) ?? [], planned, profile?.platform ?? base.platform)
  const said = settled(nameResult)
  const name = said ?? profile?.name
  // Written with another project of the list: it brings the part it runs, while its own here holds nothing.
  const other = tag && tag.project !== current ? ctx.readProject(tag.project) : undefined
  const part = other && partOf(other, tag!.board)
  await remember(ctx, link, board, said, {
    ...(name ? { name } : {}),
    ...(target.kind === 'ble' ? { ble: bleEntry(now.project, board, target.link.addr, said, target.link.addrType) } : {}),
    ...(devices.length > 0 ? { knownDevices: devices } : {}),
    ...(part ? { part } : {}),
  })
  return { id: board, ...(profile ? { profile } : {}), ...(profileResult.status === 'rejected' ? { unread: true } : {}), devices }
}
