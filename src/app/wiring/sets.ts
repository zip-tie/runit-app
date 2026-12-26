import type { BoardPart } from '../project/projectFile'
import { withSupply, EMPTY_WIRING } from './projectWiring'
import { modelOf } from './supply'
import { BOARD_PART, isSupply, partsOf, pinFit, wiresOf } from './wiring'
import type { CanvasPart, CanvasPin, WiringContext } from './wiring'

/*
 * What goes together with a signal, pure: a device wired to the board gets its supply and its ground at once, when they come with
 * no connector and the board has a supply of its own that the device takes. (The lines of a bus are one setting: wiring one wires them
 * all.) A supply the user wired stays; a regulator is never chosen for them.
 */

const distance = (a: CanvasPin, b: CanvasPin): number => Math.hypot(a.x - b.x, a.y - b.y)

/** The part of the project with the supply of the device of a wire just made. */
export const withSet = <T extends BoardPart>(part: T, ctx: WiringContext, parts: readonly CanvasPart[], a: CanvasPin, b: CanvasPin): T => {
  const fit = pinFit(ctx, parts, a, b)
  if (!fit.ok || (fit.from.role.kind !== 'use' && fit.from.role.kind !== 'line') || fit.to.part !== BOARD_PART) return part
  const { from, to } = fit
  const item = parts.find((p) => p.key === from.part)!
  const board = parts.find((p) => p.key === BOARD_PART)!
  const device = item.device!
  const made = { ...ctx, devices: ctx.devices.map((d) => { const own = part.devices.find((o) => o.id === d.id); return d.id === device.id && own ? { ...d, config: own.config ?? {} } : d }) }
  // With the device as it is now: the connector it has just been plugged into may give it all it needs.
  const { wires } = wiresOf(made, partsOf(made), part.wiring?.supply ?? [])
  let wiring = part.wiring ?? EMPTY_WIRING
  for (const pin of item.pins) {
    if (!isSupply(pin) || wires.some((w) => w.from.key === pin.key)) continue
    const terminal = pin.role.kind === 'load' ? pin.role.terminal : undefined
    const takes = [device.type?.powerPins?.find((p) => p.name === terminal)?.voltage, modelOf(part, item)?.mV].filter((r) => r !== undefined)
    const fits = board.pins.filter((p) => {
      if (pin.role.kind === 'ground') return p.role.kind === 'ground'
      const mV = p.role.kind === 'source' ? board.def.supplies[p.role.supply] : undefined
      return mV !== undefined && takes.length > 0 && takes.every((r) => mV >= r.min && mV <= r.max)
    })
    const nearest = [...fits].sort((p, q) => distance(p, to) - distance(q, to))[0]
    if (nearest) wiring = withSupply(wiring, device.id, pin.id, { pin: nearest.id })
  }
  return wiring === (part.wiring ?? EMPTY_WIRING) ? part : { ...part, wiring }
}
