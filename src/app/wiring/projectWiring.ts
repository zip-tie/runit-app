/*
 * What the project keeps of the device canvas, pure: only what the devices' settings do not say. A signal wire is the config's own
 * pin (wiring.ts), so it is not here. The app's own, like the blocks' canvas: the board never gets it. A device is named under the key
 * `device`, so a mention follows it when it gets another id (project/references.ts).
 */

/** How a part is turned: quarters of a turn to the right. */
export type Turn = 0 | 1 | 2 | 3

/** Where a device stands, in canvas units from the board's corner. */
export interface PartPlace {
  readonly device: number
  readonly x: number
  readonly y: number
  /** As the user turned it; absent: it faces the board by itself (placement.ts). */
  readonly turn?: Turn
}

/** The end of a supply wire: a pin of a part by its place there (`j1.0`); `device` absent: the board. */
export interface WireEnd {
  readonly device?: number
  readonly pin: string
}

/** A wire of a supply or the ground, from a device's terminal. */
export interface SupplyWire {
  readonly device: number
  readonly pin: string
  readonly to: WireEnd
}

/** Which model a device is (partLibrary.ts), how hard it works, or the user's own currents. */
export interface DeviceModel {
  readonly device: number
  readonly model?: string
  /** What a motor or a servo has to move while it runs, percent: 0 is nothing, 100 more than it can. Absent: the usual. */
  readonly load_pct?: number
  readonly run_mA?: number
  readonly peak_mA?: number
}

export interface ProjectWiring {
  readonly places: readonly PartPlace[]
  readonly supply: readonly SupplyWire[]
  readonly models: readonly DeviceModel[]
}

export const EMPTY_WIRING: ProjectWiring = { places: [], supply: [], models: [] }

/** The wiring without what is of device `id`: the device is gone. */
export const withoutDevice = (wiring: ProjectWiring, id: number): ProjectWiring => ({
  places: wiring.places.filter((p) => p.device !== id),
  supply: wiring.supply.filter((w) => w.device !== id && w.to.device !== id),
  models: wiring.models.filter((m) => m.device !== id),
})

export const withPlaces = (wiring: ProjectWiring, places: readonly PartPlace[]): ProjectWiring =>
  ({ ...wiring, places: [...wiring.places.filter((p) => !places.some((n) => n.device === p.device)), ...places] })

/** The device's terminal wired to `to`, in place of where it was; undefined: to nothing. */
export const withSupply = (wiring: ProjectWiring, device: number, pin: string, to: WireEnd | undefined): ProjectWiring =>
  ({ ...wiring, supply: [...wiring.supply.filter((w) => w.device !== device || w.pin !== pin), ...(to ? [{ device, pin, to }] : [])] })

export const withModel = (wiring: ProjectWiring, model: DeviceModel): ProjectWiring =>
  ({ ...wiring, models: [...wiring.models.filter((m) => m.device !== model.device), ...(Object.keys(model).length > 1 ? [model] : [])] })

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isId = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0
const isOptional = (value: unknown, is: (value: unknown) => boolean): boolean => value === undefined || is(value)
const isCurrent = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value) && value >= 0

const isPlace = (p: unknown): p is PartPlace => isObject(p) && isId(p.device) && Number.isFinite(p.x) && Number.isFinite(p.y) && isOptional(p.turn, (v) => [0, 1, 2, 3].includes(v as number))
const isSupply = (w: unknown): w is SupplyWire => isObject(w) && isId(w.device) && typeof w.pin === 'string' && isObject(w.to) && isOptional(w.to.device, isId) && typeof w.to.pin === 'string'
const isModel = (m: unknown): m is DeviceModel => isObject(m) && isId(m.device) && isOptional(m.model, (v) => typeof v === 'string') && isOptional(m.load_pct, (v) => isCurrent(v) && (v as number) <= 100) && isOptional(m.run_mA, isCurrent) && isOptional(m.peak_mA, isCurrent)

/** The wiring in a project's file: what is not readable is left out; undefined when it says nothing. */
export const readWiring = (raw: unknown): ProjectWiring | undefined => {
  if (!isObject(raw)) return undefined
  const list = <T>(value: unknown, is: (item: unknown) => item is T): T[] => (Array.isArray(value) ? value.filter(is) : [])
  const wiring: ProjectWiring = { places: list(raw.places, isPlace), supply: list(raw.supply, isSupply), models: list(raw.models, isModel) }
  return wiring.places.length + wiring.supply.length + wiring.models.length > 0 ? wiring : undefined
}
