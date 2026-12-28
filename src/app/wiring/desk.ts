import { GRID, nearestFreeSpot, overlaps, union } from '@ui/canvas/geometry'
import type { Point, Rect } from '@ui/canvas/geometry'
import type { BoardDescriptor } from '../devices/boardDescriptor'
import type { BoardLink, BoardPlace } from '../project/projectFile'
import { linkName } from '../linkedBoards/linkedBoards'
import { partRect, wireEnd } from './placement'
import type { WireEndAt } from './placement'
import type { Scene } from './scene'
import { BOARD_PART } from './wiring'
import type { CanvasPin } from './wiring'

/*
 * The desk: every board of the project on one canvas, pure. A board stands on it with its devices round it, as on the canvas of its
 * own; the project keeps where (`ProjectFile.desk`). One of them is worked on, the canvas is in its own measure; the others stand
 * beside it as far as their places on the desk are from its place.
 *
 *   deskPlaces   where each board stands, those nobody has put anywhere one after another from the left
 *   settled      the free place nearest to where a board is let go
 *   linksOn      the links between the boards, from pin to pin where both ends are known
 */

export interface DeskBoard {
  readonly id: number
  readonly name: string
  readonly board: BoardDescriptor
  readonly scene: Scene
}

/** The room between two boards with all that is round them. */
const GAP = 6 * GRID

const at = (rect: Rect, by: Point): Rect => ({ ...rect, x: rect.x + by.x, y: rect.y + by.y })
export const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })

/** What a board takes of the desk with its corner at `corner`: a rectangle for each part. */
export const rectsOf = ({ parts, places }: Scene, corner: Point = { x: 0, y: 0 }): Rect[] => parts.map((p) => at(partRect(p, places.get(p.key)!), corner))

export const deskPlaces = (boards: readonly DeskBoard[], kept: readonly BoardPlace[] = []): ReadonlyMap<number, Point> => {
  const places = new Map<number, Point>()
  for (const { id } of boards) {
    const place = kept.find((p) => p.board === id)
    if (place) places.set(id, { x: place.x, y: place.y })
  }
  for (const { id, scene } of boards) {
    if (places.has(id)) continue
    const taken = boards.flatMap((b) => { const place = places.get(b.id); return place ? rectsOf(b.scene, place) : [] })
    const own = union(rectsOf(scene))
    places.set(id, taken.length === 0 ? { x: 0, y: 0 } : { x: Math.max(...taken.map((r) => r.x + r.width)) + GAP - own.x, y: 0 })
  }
  return places
}

/** The place nearest to `to` where the board covers none of `taken`. */
export const settledBoard = (scene: Scene, to: Point, taken: readonly Rect[]): Point => {
  const rects = rectsOf(scene, to)
  if (!rects.some((a) => taken.some((b) => overlaps(a, b)))) return to
  const box = union(rects)
  const spot = nearestFreeSpot(box, { left: 0, width: box.width, height: box.height }, taken)
  return { x: to.x + spot.x - box.x, y: to.y + spot.y - box.y }
}

/** The console's pins, which a link over a wire comes in on: the board's profile has them among those nothing else may take. */
export const consolePins = ({ reservedPins }: BoardDescriptor): { readonly tx?: number; readonly rx?: number } => {
  const named = (label: string) => reservedPins.find((p) => p.label === label)?.pin
  const [tx, rx] = [named('UART0 TX'), named('UART0 RX')]
  return { ...(tx !== undefined ? { tx } : {}), ...(rx !== undefined ? { rx } : {}) }
}

/** A line of a link: a wire between two pins, or, over the air and where a pin is on no connector, between the boards themselves. */
export interface LinkLine {
  readonly key: string
  readonly link: BoardLink
  readonly name: string
  readonly from: WireEndAt | Point
  readonly to: WireEndAt | Point
  readonly pins?: true
}

const chipPin = ({ parts }: Scene, pin: number | undefined): CanvasPin | undefined => {
  const chip = parts.find((p) => p.key === BOARD_PART)
  // The chip's own pins are the board's: those of an expander have another device.
  return pin === undefined ? undefined : chip?.pins.find((p) => p.role.kind === 'pin' && p.role.at.pin === pin && p.role.at.device === chipOf(chip.pins))
}
const chipOf = (pins: readonly CanvasPin[]): number => Math.min(...pins.flatMap((p) => (p.role.kind === 'pin' ? [p.role.at.device] : [])))

/** The middles of the sides of two boards that face each other. */
const facingSides = (a: Rect, b: Rect): readonly [Point, Point] => {
  const middle = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })
  const [ma, mb] = [middle(a), middle(b)]
  if (Math.abs(ma.x - mb.x) >= Math.abs(ma.y - mb.y)) {
    const right = mb.x > ma.x
    return [{ x: right ? a.x + a.width : a.x, y: ma.y }, { x: right ? b.x : b.x + b.width, y: mb.y }]
  }
  const below = mb.y > ma.y
  return [{ x: ma.x, y: below ? a.y + a.height : a.y }, { x: mb.x, y: below ? b.y : b.y + b.height }]
}

export const linksOn = (boards: readonly DeskBoard[], places: ReadonlyMap<number, Point>, links: readonly BoardLink[]): LinkLine[] => links.flatMap((link): LinkLine[] => {
  const from = boards.find((b) => b.id === link.from)
  const to = boards.find((b) => b.id === link.to)
  if (!from || !to) return []
  const key = `${link.from}-${link.to}-${linkName(link)}`
  const name = linkName(link)
  if (link.kind === 'uart') {
    const console = consolePins(to.board)
    // What one sends the other hears.
    const pairs = [[chipPin(from.scene, link.wire.tx), chipPin(to.scene, console.rx)], [chipPin(from.scene, link.wire.rx), chipPin(to.scene, console.tx)]] as const
    const end = ({ id, scene }: DeskBoard, pin: CanvasPin) => wireEnd(scene.parts.find((p) => p.key === BOARD_PART)!, pin, places.get(id)!)
    if (pairs.every(([a, b]) => a && b)) return pairs.map(([a, b], i) => ({ key: `${key}-${i}`, link, name, from: end(from, a!), to: end(to, b!), pins: true }))
  }
  const rect = ({ id, scene }: DeskBoard) => at(partRect(scene.parts.find((p) => p.key === BOARD_PART)!, { x: 0, y: 0 }), places.get(id)!)
  const [a, b] = facingSides(rect(from), rect(to))
  return [{ key, link, name, from: a, to: b }]
})
