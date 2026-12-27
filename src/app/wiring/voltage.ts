import type { SupplyRange } from '@backend'
import { modelIn } from './partLibrary'
import type { PartModel } from './partLibrary'
import type { DeviceModel } from './projectWiring'
import type { CanvasPart, CanvasPin } from './wiring'

/* The voltages a part takes, pure: by its model and its descriptor, and whether a supply suits it. */

/** The model a device is: the one the user picked, else the first of its package. */
export const modelOf = (models: readonly DeviceModel[], item: CanvasPart): PartModel | undefined =>
  modelIn(item.def, models.find((m) => m.device === item.device?.id)?.model)

/** The voltages all of these take; undefined: none says. */
export const overlap = (ranges: readonly (SupplyRange | undefined)[]): SupplyRange | undefined | 'none' => {
  const known = ranges.filter((r) => r !== undefined)
  if (known.length === 0) return undefined
  const min = Math.max(...known.map((r) => r.min))
  const max = Math.min(...known.map((r) => r.max))
  const nominal = known.map((r) => r.nominal).find((n) => n !== undefined && n >= min && n <= max)
  return min > max ? 'none' : { min, max, ...(nominal !== undefined ? { nominal } : {}) }
}

/** The voltages a part takes at a terminal: its descriptor's and its model's. */
export const rangeOf = (models: readonly DeviceModel[], item: CanvasPart, pin: CanvasPin): SupplyRange | undefined => {
  const terminal = pin.role.kind === 'load' ? pin.role.terminal : undefined
  const both = overlap([item.device?.type?.powerPins?.find((p) => p.name === terminal)?.voltage, modelOf(models, item)?.mV])
  return both === 'none' ? undefined : both
}

/** Whether a source is of a voltage a part's terminal takes: a fixed supply of a board may not be; one that is set is set for it. Of any other two pins there is nothing to say. */
export const suits = (models: readonly DeviceModel[], parts: readonly CanvasPart[], a: CanvasPin, b: CanvasPin): boolean => {
  const [load, source] = a.role.kind === 'load' ? [a, b] : [b, a]
  const item = parts.find((p) => p.key === load.part)
  const mV = source.role.kind === 'source' ? parts.find((p) => p.key === source.part)?.def.supplies[source.role.supply] : undefined
  const range = load.role.kind === 'load' && item?.device ? rangeOf(models, item, load) : undefined
  return mV === undefined || range === undefined || (mV >= range.min && mV <= range.max)
}
