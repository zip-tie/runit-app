import { GRID, nearestFreeSpot } from '@ui/canvas/geometry'
import type { Point, Rect } from '@ui/canvas/geometry'
import { OUTWARDS } from './pieces'
import type { PartPlace, Turn } from './projectWiring'
import { BOARD_PART, isSignal, isSupply } from './wiring'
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
    const own = part.pins.filter((p) => isSignal(p) || isSupply(p))
    const on = (side: CanvasPin['side']) => own.filter((p) => p.side === side).length
    return on(right ? 'right' : 'left') > on(right ? 'left' : 'right') ? turned(part, 2) : part
  })
}

/* ---- wires ---- */

/** How far past its connector's last pin a wire is seen before it may go under the parts, mm: over the part's edge. */
const EXIT = 2.8
/** The same of a connector farther in, from the part's edge: it stands on the part, so its wire lies on the part up to there. */
const PAST_EDGE = 1.5
/** Where the pins of another connector are in the way the wire runs between their rows, mm: how far beside its own, and after how much it is there. */
const BETWEEN = 1.27
const TURN_IN = 2
/** How far apart those of one row run, mm: as a flat cable. */
const LANE = 0.85

/** The end of a wire: its pin, where it comes out of the connector, and which way. */
export interface WireEndAt {
  readonly pin: Point
  readonly exit: Point
  readonly side: CanvasPin['side']
  /** Where it has turned in between the pins that are in its way. */
  readonly between?: Point
}

/** Pins in a line with the way their wires leave (a servo header) would have them on top of each other: each gets a lane of its own. */
export const wireEnd = (part: CanvasPart, pin: CanvasPin, at: Point): WireEndAt => {
  const out = OUTWARDS[pin.side]
  const far = (p: CanvasPin) => p.x * out.x + p.y * out.y
  const off = (p: CanvasPin) => (out.x ? p.y : p.x)
  const row = part.pins.filter((p) => p.connector === pin.connector && Math.abs(off(p) - off(pin)) < 0.01).sort((a, b) => far(a) - far(b))
  const lane = (row.findIndex((p) => p.key === pin.key) - (row.length - 1) / 2) * LANE
  const last = row[row.length - 1]!
  const edge = out.x ? (out.x > 0 ? part.w - last.x : last.x) : out.y > 0 ? part.h - last.y : last.y
  const reach = far(last) - far(pin) + (edge <= EXIT ? EXIT : edge + PAST_EDGE)
  const blocked = part.pins.some((p) => p.connector !== pin.connector && Math.abs(off(p) - off(pin)) < BETWEEN && far(p) > far(pin))
  const aside = blocked ? BETWEEN : lane
  const from = pinPoint(pin, at)
  const on = (by: number): Point => ({ x: from.x + (out.x * by + (out.x ? 0 : aside)) * PX, y: from.y + (out.y * by + (out.x ? aside : 0)) * PX })
  return { pin: from, side: pin.side, exit: on(reach), ...(blocked ? { between: on(TURN_IN) } : {}) }
}

const ahead = (p: Point, side: CanvasPin['side'], by: number): Point => ({ x: p.x + OUTWARDS[side].x * by, y: p.y + OUTWARDS[side].y * by })
const xy = (p: Point): string => `${p.x} ${p.y}`

/** The piece of a wire on its connector, from the pin out. */
export const stubPath = ({ pin, exit, side, between }: WireEndAt): string => {
  const out = between ?? exit
  return `M ${xy(pin)} C ${xy(ahead(pin, side, PX))}, ${xy(ahead(out, side, -PX))}, ${xy(out)}${between ? ` L ${xy(exit)}` : ''}`
}

/** How far the light on a wire stands from its middle, to the left and up, px (Wiring.css: 0.16 of its thickness). */
const LIGHT_OFF = 0.8
/**
 * The same piece as it is drawn over the part, its edge, its colour and its light each to an end of its own. It lies on the wire that
 * goes on under the part, and every end is a soft line: the edge's is under the colour, and the light's is where the colour's is, so
 * none of them shows.
 */
export const endPaths = (at: WireEndAt): { readonly edge: string; readonly line: string; readonly light: string } => {
  const edge = stubPath(at)
  const out = OUTWARDS[at.side]
  const on = (by: number) => `${edge} L ${xy(ahead(at.exit, at.side, by))}`
  return { edge, line: on(1), light: on(1 + (out.x + out.y) * LIGHT_OFF) }
}

/** A wire from end to end; `to` a point: it is being drawn and just arrives there. */
export const wirePath = (from: WireEndAt, to: WireEndAt | Point): string => {
  const end = 'pin' in to ? to : undefined
  const last = end?.exit ?? (to as Point)
  const reach = Math.min(160, Math.max(12, Math.hypot(last.x - from.exit.x, last.y - from.exit.y) / 2.5))
  const back = !end ? '' : `${end.between ? ` L ${xy(end.between)}` : ''} C ${xy(ahead(end.between ?? end.exit, end.side, -PX))}, ${xy(ahead(end.pin, end.side, PX))}, ${xy(end.pin)}`
  return `${stubPath(from)} C ${xy(ahead(from.exit, from.side, reach))}, ${xy(end ? ahead(last, end.side, reach) : last)}, ${xy(last)}${back}`
}

/** A cable from outside ends past any screen: it comes from the edge. */
const OUTSIDE = 20_000
/**
 * A cable from the edge to a pin. Those of the board come straight in; a device's pins face the board, so with `under` it comes from
 * the other side, under the device, and turns round at the pin: that many units beside it, so that two do not meet.
 */
export const outsidePath = (end: WireEndAt, under?: number): string => {
  const { exit, side } = end
  if (under === undefined) return `${stubPath(end)} L ${xy(ahead(exit, side, OUTSIDE))}`
  const across = OUTWARDS[side].x ? { x: 0, y: under } : { x: under, y: 0 }
  const back = { x: exit.x + across.x, y: exit.y + across.y }
  const bend = Math.abs(under) * 1.3
  return `${stubPath(end)} C ${xy(ahead(exit, side, bend))}, ${xy(ahead(back, side, bend))}, ${xy(back)} L ${xy(ahead(back, side, -OUTSIDE))}`
}

/** What of a cable from outside is worth seeing: its plug and its name. */
const PLUG_ROOM = 42
export const cableRect = (pin: CanvasPin, at: Point): Rect => {
  const [from, to] = [pinPoint(pin, at), ahead(pinPoint(pin, at), pin.side, PLUG_ROOM * PX)]
  const wide = 12 * PX
  return { x: Math.min(from.x, to.x) - wide, y: Math.min(from.y, to.y) - wide, width: Math.abs(to.x - from.x) + 2 * wide, height: Math.abs(to.y - from.y) + 2 * wide }
}
