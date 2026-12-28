import type { Point, Rect } from '@ui/canvas/geometry'
import { OUTWARDS } from './pieces'
import { partRect, pinPoint, PX } from './placement'
import type { SupplyNet } from './supply'
import { BOARD_PART } from './wiring'
import type { CanvasPart, CanvasPin, PinFit, PinRole, Wire } from './wiring'

/*
 * What the screen of the device canvas works out, pure: a part's whole drawing, where its names go, what is under a finger and which
 * pins a wire may end on.
 */

export type Places = ReadonlyMap<string, Point>

/* ---- drawing ---- */

/** A part's drawing in mm: its own, with its repeated piece as many times as it has, row under row. */
export const drawingOf = (part: Pick<CanvasPart, 'def' | 'pieces' | 'row'>): string => {
  const { def, row } = part
  const { repeat } = def
  if (!repeat) return def.svg
  const pieces = Array.from({ length: part.pieces }, (_, i) =>
    `<g transform="translate(${def.size.w + (i % row) * repeat.width} ${Math.floor(i / row) * def.size.h})">${repeat.svg}</g>`)
  return def.svg + pieces.join('')
}

/** `data-turn`'s "x y from to" as the element's transform; `share`: how far along its way it is, 0 to 1. */
export const turnOf = (spec: string, share: number): string => {
  const [x = 0, y = 0, from = 0, to = 0] = spec.trim().split(/\s+/).map(Number)
  return `translate(${x}px, ${y}px) rotate(${from + (to - from) * Math.min(1, Math.max(0, share))}deg) translate(${-x}px, ${-y}px)`
}

/** How far along its way a part is that reads `value`, between the config fields of its ends; half way while nothing is read. */
export const shareOf = (part: CanvasPart, config: Readonly<Record<string, unknown>>, value: unknown): number => {
  const { live } = part.def
  const [from, to] = [Number(config[live?.from ?? '']), Number(config[live?.to ?? ''])]
  // A servo that is let go gives no pulse: it is wherever it was.
  return typeof value === 'number' && value > 0 && to > from ? Math.min(1, Math.max(0, (value - from) / (to - from))) : 0.5
}

/* ---- names ---- */

export interface PinName {
  readonly key: string
  readonly text: string
  /** mm in the part. */
  readonly x: number
  readonly y: number
  readonly anchor: 'start' | 'middle' | 'end'
  readonly turned: boolean
}

/** From a pin to its name, mm; past the pads of a strip. */
const NAME_GAP = 1.7
const TAB_GAP = 2.6
/** Where a connector with a body of its own has the names instead: on it, or past its end, level, this far from the pin into the part. */
const ON_BODY: Partial<Record<CanvasPin['shape'], number>> = { screw: 3.8, terminal: 2.4, usb_c: 5.4, usb_micro: 4.6, xt60: 5.6 }
/** A name needs this much room beside its pin, mm. */
const NAME_ROOM = 4

/** The connectors of a part with their pins, in order. */
export const connectorsOf = (part: Pick<CanvasPart, 'def' | 'pins'>): readonly { readonly id: string; readonly label?: string; readonly pins: readonly CanvasPin[] }[] => {
  const groups = new Map<string, CanvasPin[]>()
  for (const pin of part.pins) groups.set(pin.connector, [...(groups.get(pin.connector) ?? []), pin])
  return [...groups].map(([id, pins]) => {
    const label = part.def.connectors.find((c) => c.id === id)?.label
    return { id, ...(label ? { label } : {}), pins }
  })
}

/** A name as it is printed on a part: that a pin is one shows. */
const printed = (pin: CanvasPin): string => pin.print ?? pin.label.replace(/ pin$/i, '')

/**
 * The names beside the pins, on the part: each pin's own, turned where they stand in a row along their edge. A row that runs into the
 * part leaves no room for them: it has its connector's name after its last pin, and so has a connector of one pin. Of two rows side by
 * side (a double header) each has its names on its own outer side. A terminal has them on its own body.
 */
export const namesOf = (part: Pick<CanvasPart, 'key' | 'def' | 'pins'>): PinName[] => connectorsOf(part).flatMap(({ id, label, pins }): PinName[] => {
  const [first, last] = [pins[0]!, pins[pins.length - 1]!]
  const { side, shape } = first
  const depth = ON_BODY[shape]
  if (depth !== undefined) {
    return pins.map((pin) => ({ key: pin.key, text: pins.length === 1 && label ? label : printed(pin), x: pin.x - OUTWARDS[side].x * depth, y: pin.y - OUTWARDS[side].y * depth, anchor: 'middle', turned: false }))
  }
  const gap = shape === 'tab' ? TAB_GAP : NAME_GAP
  const along = side === 'top' || side === 'bottom'
  const into = side === 'left' || side === 'top' ? 1 : -1
  const crowded = !along && part.pins.some((p) => p.connector !== id && p.y === first.y && (p.x - first.x) * into > 0 && (p.x - first.x) * into < NAME_ROOM)
  const inwards = crowded ? -into : into
  const beside = (key: string, text: string, pin: CanvasPin): PinName =>
    ({ key, text, x: pin.x + (along ? 0 : inwards * gap), y: pin.y + (along ? inwards * gap : 0), anchor: inwards > 0 ? 'start' : 'end', turned: along })
  if (along && pins.length > 1 && first.x === last.x) {
    const end = inwards > 0 === last.y > first.y ? last : first
    return [{ key: `${part.key}:${id}`, text: label ?? printed(first), x: end.x, y: end.y + inwards * NAME_GAP, anchor: 'middle', turned: false }]
  }
  const runsIn = !along && pins.length > 1 && first.y === last.y
  if (runsIn || (pins.length === 1 && label)) return [beside(`${part.key}:${id}`, label ?? printed(first), inwards > 0 === last.x > first.x ? last : first)]
  return pins.map((pin) => beside(pin.key, printed(pin), pin))
})

/* ---- what is where ---- */

/** The pin nearest to a point, within `reach`, of those `takes` lets in. */
export const pinNear = (parts: readonly CanvasPart[], places: Places, at: Point, reach: number, takes: (pin: CanvasPin) => boolean = () => true): CanvasPin | undefined => {
  let best: CanvasPin | undefined
  let least = reach
  for (const part of parts) {
    const corner = places.get(part.key)
    if (!corner) continue
    for (const pin of part.pins) {
      const p = pinPoint(pin, corner)
      const far = Math.hypot(p.x - at.x, p.y - at.y)
      if (far <= least && takes(pin)) { best = pin; least = far }
    }
  }
  return best
}

export const partAt = (parts: readonly CanvasPart[], places: Places, at: Point): CanvasPart | undefined =>
  [...parts].reverse().find((part) => {
    const corner = places.get(part.key)
    if (!corner) return false
    const r = partRect(part, corner)
    return at.x >= r.x && at.x <= r.x + r.width && at.y >= r.y && at.y <= r.y + r.height
  })

/** The pins a wire from `from` is offered: those it may end on, but for a supply of the wrong voltage (`suits`). */
export const fitting = (parts: readonly CanvasPart[], from: CanvasPin, fit: (a: CanvasPin, b: CanvasPin) => PinFit, suits: (a: CanvasPin, b: CanvasPin) => boolean = () => true): ReadonlySet<string> =>
  new Set(parts.flatMap((p) => (p.key === from.part ? [] : p.pins)).filter((pin) => fit(from, pin).ok && suits(from, pin)).map((pin) => pin.key))

const sameRole = (a: PinRole, b: PinRole): boolean => JSON.stringify(a) === JSON.stringify(b)

/** The pins to choose from when a wire is let go on a part, not on a pin: of those that do the same (its grounds) only the one nearest to `at`. */
export const choicesOn = (part: CanvasPart, corner: Point, at: Point, fits: ReadonlySet<string>): CanvasPin[] => {
  const far = (pin: CanvasPin) => { const p = pinPoint(pin, corner); return Math.hypot(p.x - at.x, p.y - at.y) }
  const open = part.pins.filter((pin) => fits.has(pin.key))
  return open.filter((pin) => !open.some((other) => other !== pin && sameRole(other.role, pin.role) && (far(other) < far(pin) || (far(other) === far(pin) && other.key < pin.key))))
}

/** How a pin is called on its part: with its connector's name when that says more. */
export const pinName = (part: CanvasPart, pin: CanvasPin): string => {
  const label = part.def.connectors.find((c) => c.id === pin.connector)?.label
  return `${label && label !== pin.label ? `${label}, ` : ''}${pin.label}`
}
export const pinTitle = (part: CanvasPart, pin: CanvasPin): string => `${part.label}: ${pinName(part, pin)}`

/** What to show to wire `pin`: it, and the nearest pin it may go to, each with room round it. */
export const linkView = (parts: readonly CanvasPart[], places: Places, pin: CanvasPin, fits: ReadonlySet<string>): Rect[] => {
  const at = pinPoint(pin, places.get(pin.part)!)
  const to = pinNear(parts, places, at, Infinity, (p) => fits.has(p.key))
  const room = 15 * PX
  return [at, ...(to ? [pinPoint(to, places.get(to.part)!)] : [])].map((p) => ({ x: p.x - room, y: p.y - room, width: 2 * room, height: 2 * room }))
}

/** The line of a supply: what stays lit on the canvas while the rest is greyed. All by their keys. */
export interface SupplyLine {
  readonly wires: ReadonlySet<string>
  readonly pins: ReadonlySet<string>
  /** What is fed; the board only where the supply feeds the board itself. */
  readonly parts: ReadonlySet<string>
}

export const lineOf = (net: Pick<SupplyNet, 'wires' | 'cable'>, wires: readonly Wire[]): SupplyLine => {
  const { cable } = net
  const carrying = wires.filter((w) => net.wires.includes(w.key))
  return {
    wires: new Set(net.wires),
    pins: new Set([...carrying.flatMap((w) => [w.from.key, w.to.key]), ...(cable ? [cable.pin.key, ...(cable.ground ? [cable.ground.key] : [])] : [])]),
    parts: new Set([...carrying.flatMap((w) => [w.from.part, w.to.part]).filter((key) => key !== BOARD_PART), ...(cable ? [cable.pin.part] : [])]),
  }
}

/** What the view goes to for the line of a supply: the parts on it, and round its pins on the others. */
export const lineView = (parts: readonly CanvasPart[], places: Places, line: SupplyLine): Rect[] => {
  const room = 8 * PX
  return parts.flatMap((part) => (line.parts.has(part.key) ? [partRect(part, places.get(part.key)!)] : part.pins.filter((p) => line.pins.has(p.key)).map((pin) => {
    const { x, y } = pinPoint(pin, places.get(part.key)!)
    return { x: x - room, y: y - room, width: 2 * room, height: 2 * room }
  })))
}

/** The size of a part on the canvas. */
export const partSizePx = (part: CanvasPart): { readonly width: number; readonly height: number } => ({ width: part.w * PX, height: part.h * PX })
