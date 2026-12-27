/*
 * The geometry every canvas of the app shares, pure: the grid, the viewport (screen = canvas × zoom + offset), rectangles, and
 * where a thing can go without covering another.
 */

/** Canvas units per grid cell (px at 100 % zoom). */
export const GRID = 20
const ZOOM_MIN = 0.25
const ZOOM_MAX = 2

export interface Point {
  readonly x: number
  readonly y: number
}

export interface Viewport {
  /** Screen position of the canvas origin, px. */
  readonly x: number
  readonly y: number
  readonly zoom: number
}

export const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 }

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** What a block takes of the canvas with the chips docked on its sides: `width` in all, `left` of it before the block's own corner. */
export interface Extent {
  readonly left: number
  readonly width: number
  readonly height: number
}

/** The nearest grid point. */
export const snap = (value: number, grid = GRID): number => Math.round(value / grid) * grid
export const snapPoint = (point: Point, grid = GRID): Point => ({ x: snap(point.x, grid), y: snap(point.y, grid) })

export const screenToCanvas = (viewport: Viewport, point: Point): Point => ({ x: (point.x - viewport.x) / viewport.zoom, y: (point.y - viewport.y) / viewport.zoom })
export const canvasToScreen = (viewport: Viewport, point: Point): Point => ({ x: point.x * viewport.zoom + viewport.x, y: point.y * viewport.zoom + viewport.y })

/** Where a thing pressed at `origin` is once the pointer went from `start` to `now` (screen px): on the grid, or `free` just under it. */
export const dragged = (origin: Point, start: Point, now: Point, zoom: number, free = false): Point => {
  const to = { x: origin.x + (now.x - start.x) / zoom, y: origin.y + (now.y - start.y) / zoom }
  return free ? to : snapPoint(to)
}

/** Zoom by `factor`, keeping the canvas point under `anchor` (screen px) where it is; `least`: how far away the canvas may go. */
export const zoomAt = (viewport: Viewport, factor: number, anchor: Point, least = ZOOM_MIN): Viewport => {
  const zoom = Math.min(ZOOM_MAX, Math.max(least, viewport.zoom * factor))
  const under = screenToCanvas(viewport, anchor)
  return { zoom, x: anchor.x - under.x * zoom, y: anchor.y - under.y * zoom }
}

/** Where a window that is wanted at `at` stands so that none of it is cut off: `margin` px clear of the edges of a surface of `room`. */
export const keepInside = (at: Point, size: { readonly width: number; readonly height: number }, room: { readonly width: number; readonly height: number }, margin = 8): Point => {
  const inside = (value: number, length: number, all: number) => (all > 0 ? Math.max(margin, Math.min(value, all - length - margin)) : value)
  return { x: inside(at.x, size.width, room.width), y: inside(at.y, size.height, room.height) }
}

export const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** Whether any of `moved` covers any of `taken`. */
export const collides = (moved: readonly Rect[], taken: readonly Rect[]): boolean => moved.some((a) => taken.some((b) => overlaps(a, b)))

export const union = (rects: readonly Rect[]): Rect => {
  const x = Math.min(...rects.map((r) => r.x))
  const y = Math.min(...rects.map((r) => r.y))
  return { x, y, width: Math.max(...rects.map((r) => r.x + r.width)) - x, height: Math.max(...rects.map((r) => r.y + r.height)) - y }
}

/** The rectangle of a block whose corner is at `at`, with its chips. */
export const extentRect = (at: Point, extent: Extent): Rect => ({ x: at.x - extent.left, y: at.y, width: extent.width, height: extent.height })

/** A spot near `wanted` where a block of this extent covers none of `taken`: moved down past what it would cover. */
export const freeSpot = (wanted: Point, extent: Extent, taken: readonly Rect[]): Point => {
  let spot = snapPoint(wanted)
  for (let tries = 0; tries < 200; tries++) {
    const here = extentRect(spot, extent)
    const hit = taken.find((rect) => overlaps(here, rect))
    if (!hit) break
    spot = { x: spot.x, y: snap(hit.y + hit.height + GRID) }
  }
  return spot
}

/** The free spot nearest to `wanted` for a block of this extent: beside, above or below what it would cover, a grid step clear of it. */
export const nearestFreeSpot = (wanted: Point, extent: Extent, taken: readonly Rect[]): Point => {
  const start = snapPoint(wanted)
  const free = (p: Point): boolean => !taken.some((rect) => overlaps(extentRect(p, extent), rect))
  if (free(start)) return start
  const xs = [start.x, ...taken.flatMap((r) => [snap(r.x - (extent.width - extent.left) - GRID), snap(r.x + r.width + extent.left + GRID)])]
  const ys = [start.y, ...taken.flatMap((r) => [snap(r.y - extent.height - GRID), snap(r.y + r.height + GRID)])]
  let best: Point | undefined
  let bestDistance = Infinity
  for (const x of xs) for (const y of ys) {
    const distance = (x - start.x) ** 2 + (y - start.y) ** 2
    if (distance < bestDistance && free({ x, y })) { best = { x, y }; bestDistance = distance }
  }
  return best ?? start
}

/** The view moved just enough to show `rect` (canvas units) inside a surface of `size` px, `margin` px clear of its edges; its start when it does not fit. */
export const panInto = (view: Viewport, rect: Rect, size: { readonly width: number; readonly height: number }, margin = 24): Viewport => {
  const shift = (from: number, length: number, room: number) =>
    (from < margin || length > room - 2 * margin ? margin - from : Math.min(0, room - margin - (from + length)))
  const at = canvasToScreen(view, rect)
  const dx = shift(at.x, rect.width * view.zoom, size.width)
  const dy = shift(at.y, rect.height * view.zoom, size.height)
  return dx === 0 && dy === 0 ? view : { ...view, x: view.x + dx, y: view.y + dy }
}

/** The view that shows all of `rects` in the middle of a surface of `size` px, at 100 % at most; the origin when there are none. */
export const fitView = (rects: readonly Rect[], size: { readonly width: number; readonly height: number }, least = ZOOM_MIN, margin = 40): Viewport => {
  const box = rects.length ? union(rects) : { x: 0, y: 0, width: 0, height: 0 }
  const room = (length: number, over: number) => (over > 0 ? Math.max(0, length - 2 * margin) / over : 1)
  const zoom = Math.max(least, Math.min(1, room(size.width, box.width), room(size.height, box.height)))
  return { zoom, x: Math.round(size.width / 2 - (box.x + box.width / 2) * zoom), y: Math.round(size.height / 2 - (box.y + box.height / 2) * zoom) }
}
