import { decodeEvent, lifecycleOf } from '@backend'
import type { RunitLink, Services } from '@backend'
import type { BoardView, ProjectDevice } from '../project/projectFile'
import { DEVICE_COMMANDS, DEVICE_EVENTS, usedDevices } from './devices'

/*
 * What the boards say of the devices of one board's view. A device is asked for where it is: an alias by the board its
 * device is on (`RunitLink.deviceRoute`), so what the view shows of it is the device, not the alias. What this board
 * has under each id, aliases too, is kept apart (`here`): it says which ids are taken there and which aliases it lacks.
 */

/** What a board has under an id. */
export interface InstalledDevice {
  readonly typeId: number
  readonly suspended: boolean
}

/**
 * A device as its board says: there, of which type, suspended or not; not there; or on a board the app does not reach
 * now.
 */
export type LiveDevice =
  | ({ readonly state: 'present' } & InstalledDevice)
  | { readonly state: 'missing' }
  | { readonly state: 'away' }

/**
 * Every device of the board of `services`: one LIST to the id that addresses no device, not an INFO to each (an error
 * for every one it lacks).
 */
const installedOn = async (services: Services): Promise<ReadonlyMap<number, InstalledDevice>> => {
  const { catalog } = services
  if (catalog.allDevices === undefined) return new Map()
  const { value } = await services.deviceHere(catalog.allDevices, lifecycleOf(catalog).id, DEVICE_COMMANDS.list, undefined, { side: 'read', label: 'devices LIST (probe)' })
  return new Map((value as readonly Record<string, unknown>[]).map((r) => [Number(r.id), { typeId: Number(r.type_id), suspended: r.suspended === true || Number(r.suspended) === 1 }]))
}

/**
 * What this board has (`here`), and what the board of each device `ids` of the view says of it (`live`). Fails when
 * this board does not answer.
 */
export const readDevices = async (services: Services, ids: readonly number[]): Promise<{ readonly here: ReadonlyMap<number, InstalledDevice>; readonly live: ReadonlyMap<number, LiveDevice> }> => {
  const here = await installedOn(services)
  const lists = new Map<RunitLink, Promise<ReadonlyMap<number, InstalledDevice> | undefined>>([[services.link, Promise.resolve(here)]])
  const live = await Promise.all(ids.map(async (id): Promise<readonly [number, LiveDevice]> => {
    const at = services.at(id)
    if (!at) return [id, { state: 'away' }]
    const { link } = at.services
    if (!lists.has(link)) lists.set(link, installedOn(at.services).catch(() => undefined))
    const rows = await lists.get(link)
    if (!rows) return [id, { state: 'away' }]
    const row = rows.get(at.device)
    return [id, row ? { state: 'present', ...row } : { state: 'missing' }]
  }))
  return { here, live: new Map(live) }
}

/**
 * A device was suspended or resumed (`all`: every device of its board at once, by a sweep: the safe state, a critical
 * fault).
 */
export interface SuspendedChange {
  readonly suspended: boolean
  /** On this board. */
  readonly here: boolean
  readonly all: boolean
  /** The devices of the view it is about. */
  readonly ids: readonly number[]
  /** Its id on its board. */
  readonly source: number
}

/** Follows the devices `ids` being suspended and resumed, on every board they are on. Returns what ends it. */
export const onSuspended = (services: Services, ids: readonly number[], listener: (change: SuspendedChange) => void): (() => void) => {
  const { catalog } = services
  const lifecycle = lifecycleOf(catalog)
  const places = ids.flatMap((id) => {
    const at = services.at(id)
    return at ? [{ id, link: at.services.link, device: at.device }] : []
  })
  const offs = [...new Set([services.link, ...places.map((p) => p.link)])].map((link) => link.on('events', (data, frame) => {
    if (link.session && frame.src !== link.session.boardId) return
    const event = decodeEvent(catalog, data)
    if (!event?.event || event.contract !== lifecycle) return
    if (event.event.id !== DEVICE_EVENTS.suspended && event.event.id !== DEVICE_EVENTS.resumed) return
    const { source } = event
    listener({
      suspended: event.event.id === DEVICE_EVENTS.suspended,
      here: link === services.link,
      all: source === catalog.allDevices,
      ids: places.filter((p) => p.link === link && p.device === source).map((p) => p.id),
      source,
    })
  }))
  return () => offs.forEach((off) => off())
}

/**
 * This board has started: the devices of its profile and its project are there. A link can be up before them (over USB it always is), so
 * what was read of the devices until then is read again. Returns what ends it.
 */
export const onStarted = ({ link, catalog }: Services, listener: () => void): (() => void) => {
  const started = catalog.service('SYS').events.find((e) => e.id === 'STARTED')?.code
  return link.on('events', (data, frame) => {
    if ((!link.session || frame.src === link.session.boardId) && started !== undefined && decodeEvent(catalog, data)?.code === started) listener()
  })
}

/** The aliases what runs on the board names (`usedDevices`) that it does not have: only those are put on it. */
export const missingAliases = (view: BoardView, here: ReadonlyMap<number, unknown>): (ProjectDevice & { readonly board: number })[] => {
  const used = usedDevices(view)
  return view.devices.flatMap((d) => (d.board !== undefined && view.boards.some((b) => b.id === d.board) && used.has(d.id) && !here.has(d.id) ? [{ ...d, board: d.board }] : []))
}
