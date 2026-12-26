import { GRID, nearestFreeSpot } from '@ui/canvas/geometry'
import type { Point, Rect } from '@ui/canvas/geometry'
import { OUTWARDS } from './pieces'
import type { PartPlace, Turn } from './projectWiring'
import { BOARD_PART, isSupply } from './wiring'
import type { CanvasPart, CanvasPin, Wire } from './wiring'

/*
 * Where the parts stand on the canvas and how a wire runs, pure. Every part is drawn at one scale, so they are as big beside each
 * other as they are on a desk; the pins of a header (2.54 mm) are far enough apart for a finger.
 */

/** Canvas units per mm. */
export const PX = 8
/** The name over a part. */
export const NAME_HEIGHT = 24
/** The room a part leaves for its wires to the next. */
const GAP = 7 * GRID

/** What a part takes of the canvas, its name included; `at` is the corner of its drawing. */
export const partRect = (part: CanvasPart, at: Point): Rect => ({ x: at.x, y: at.y - NAME_HEIGHT, width: part.w * PX, height: part.h * PX + NAME_HEIGHT })

export const pinPoint = (pin: CanvasPin, at: Point): Point => ({ x: at.x + pin.x * PX, y: at.y + pin.y * PX })

/** The free place nearest to `wanted` for a part: it covers none of `taken`. */
export const freePlace = (part: CanvasPart, wanted: Point, taken: readonly Rect[]): Point => {
  const spot = nearestFreeSpot({ x: wanted.x, y: wanted.y - NAME_HEIGHT }, { left: 0, width: part.w * PX, height: part.h * PX + NAME_HEIGHT }, taken)
  return { x: spot.x, y: spot.y + NAME_HEIGHT }
}

/** Where every part stands: the board at the origin, a device where the project has it, else beside the board, level with the pin it is wired to. */
export const placesOf = (parts: readonly CanvasPart[], wires: readonly Wire[], kept: readonly PartPlace[]): ReadonlyMap<string, Point> => {
  const places = new Map<string, Point>([[BOARD_PART, { x: 0, y: 0 }]])
  for (const part of parts) {
    const place = kept.find((p) => p.device === part.device?.id)
    if (place) places.set(part.key, { x: place.x, y: place.y })
  }
  const taken = () => parts.flatMap((p) => { const at = places.get(p.key); return at ? [partRect(p, at)] : [] })
  const board = parts.find((p) => p.key === BOARD_PART)
  for (const part of parts) {
    if (places.has(part.key)) continue
    const to = wires.find((w) => w.from.part === part.key && w.to.part === BOARD_PART)?.to
    const left = to !== undefined && board !== undefined && to.x < board.w / 2
    const x = left ? -GAP - part.w * PX : (board?.w ?? 0) * PX + GAP
    const y = to ? to.y * PX - (part.h * PX) / 2 : 0
    places.set(part.key, freePlace(part, { x, y }, taken()))
  }
  return places
}

const CLOCKWISE: readonly CanvasPin['side'][] = ['top', 'right', 'bottom', 'left']

/** A part a quarter of a turn to the right. */
const quarter = (part: CanvasPart): CanvasPart => ({
  ...part, w: part.h, h: part.w, turn: ((part.turn + 1) % 4) as Turn,
  pins: part.pins.map((pin) => ({ ...pin, x: part.h - pin.y, y: pin.x, side: CLOCKWISE[(CLOCKWISE.indexOf(pin.side) + 1) % 4]! })),
})
export const turned = (part: CanvasPart, turn: number): CanvasPart => (turn <= 0 ? part : turned(quarter(part), turn - 1))

/** The parts as the user turned them. */
export const asTurned = (parts: readonly CanvasPart[], kept: readonly PartPlace[]): CanvasPart[] => parts.map((part) => turned(part, kept.find((p) => p.device === part.device?.id)?.turn ?? 0))

/** What a part gets when it is turned once more: how it is turned then, and its corner, its middle staying where it is. */
export const turnedOnce = (part: CanvasPart, at: Point): { readonly part: CanvasPart; readonly at: Point } => {
  const next = quarter(part)
  return { part: next, at: { x: at.x + ((part.w - next.w) * PX) / 2, y: at.y + ((part.h - next.h) * PX) / 2 } }
}

/** The parts as they face the board: one the user has not turned is turned round when its own pins would be on its far side, so no wire runs across it. */
export const facing = (parts: readonly CanvasPart[], places: ReadonlyMap<string, Point>, kept: readonly PartPlace[]): CanvasPart[] => {
  const board = parts.find((p) => p.key === BOARD_PART)
  return parts.map((part) => {
    const at = places.get(part.key)
    if (!part.device || !board || !at || kept.some((p) => p.device === part.device!.id && p.turn !== undefined)) return part
    const right = at.x + (part.w * PX) / 2 >= (board.w * PX) / 2
    // What it is wired by, not the pins it has for others.
    const own = part.pins.filter((p) => ['use', 'line', 'motor'].includes(p.role.kind) || isSupply(p))
    const on = (side: CanvasPin['side']) => own.filter((p) => p.side === side).length
    return on(right ? 'right' : 'left') > on(right ? 'left' : 'right') ? turned(part, 2) : part
  })
}

/** A wire from `a` to `b`: it leaves each pin to the side its connector faces; with no side at its end (it is being drawn) it just arrives. */
export const wirePath = (a: Point, from: CanvasPin['side'], b: Point, to?: CanvasPin['side']): string => {
  const reach = Math.min(160, Math.max(28, Math.hypot(b.x - a.x, b.y - a.y) / 2.5))
  const c1 = { x: a.x + OUTWARDS[from].x * reach, y: a.y + OUTWARDS[from].y * reach }
  const c2 = to ? { x: b.x + OUTWARDS[to].x * reach, y: b.y + OUTWARDS[to].y * reach } : b
  return `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`
}
