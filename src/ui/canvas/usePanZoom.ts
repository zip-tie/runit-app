import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import { canvasToScreen, DEFAULT_VIEWPORT, fitView, GRID, panInto, screenToCanvas, zoomAt } from './geometry'
import type { Point, Rect, Viewport } from './geometry'

/*
 * The view of a canvas: it pans (one finger or the mouse on the background) and zooms (wheel, pinch, the buttons) around the
 * pointer. What a press on the background means besides that (a selection, a box drawn with Shift) is the canvas's own: it hands
 * its pointer events over and is told when a press was a click.
 */

/** Every MAJOR-th grid point is drawn stronger. */
const MAJOR = 5
const WHEEL_ZOOM = 0.0015
const BUTTON_ZOOM = 1.25
/** A press that moves less than this is a click. */
export const CLICK_SLOP = 4
/** What a selected thing keeps from the edge of a surface that narrows. */
const KEEP_MARGIN = 16

export interface Size {
  readonly width: number
  readonly height: number
}

/** What outlives the canvas's screen: the view it is shown again with, and the size of its surface. */
export interface KeptView {
  readonly viewport: RefObject<Viewport | undefined>
  readonly surfaceSize: RefObject<Size>
}

export const useKeptView = (): KeptView => {
  const viewport = useRef<Viewport | undefined>(undefined)
  const surfaceSize = useRef<Size>({ width: 0, height: 0 })
  return useRef<KeptView>({ viewport, surfaceSize }).current
}

/** A press of one finger let go: where it began and ended on the surface. */
export interface Press {
  readonly from: Point
  readonly to: Point
  readonly click: boolean
}

export interface PanZoomOptions {
  readonly kept: KeptView
  /** What the canvas holds: the first view, and Show all, fit it. */
  readonly content: () => readonly Rect[]
  /** What stays in sight when a panel narrows the surface: the selected thing. */
  readonly keep?: () => Rect | undefined
  /** How far away it goes, where that is not the usual. */
  readonly least?: number
}

export function usePanZoom({ kept, content, keep, least }: PanZoomOptions) {
  const surface = useRef<HTMLDivElement>(null)
  // Drawn from this state; the ref is what handlers read between renders, and `kept` has it for the next time the canvas shows.
  const [viewport, setState] = useState<Viewport>(kept.viewport.current ?? DEFAULT_VIEWPORT)
  const now = useRef(viewport)
  const [panning, setPanning] = useState(false)
  const pointers = useRef(new Map<number, Point>())
  const pressAt = useRef<Point | undefined>(undefined)
  // The surface's observer reads it when a panel opens, after the render that selected something.
  const keeps = useRef(keep)
  keeps.current = keep

  /** The window's width when the view was fitted, while nobody has moved it since. */
  const fittedIn = useRef<number | undefined>(undefined)

  const set = (next: Viewport) => {
    fittedIn.current = undefined
    now.current = next
    kept.viewport.current = next
    setState(next)
  }
  const local = (clientX: number, clientY: number): Point => {
    const rect = surface.current!.getBoundingClientRect()
    return { x: clientX - rect.left, y: clientY - rect.top }
  }
  const size = (): Size => ({ width: surface.current?.clientWidth ?? 0, height: surface.current?.clientHeight ?? 0 })
  const fit = () => {
    set(fitView(content(), size(), least))
    fittedIn.current = window.innerWidth
  }
  const refit = useRef(fit)
  refit.current = fit
  const zoomBy = (factor: number) => set(zoomAt(now.current, factor, { x: size().width / 2, y: size().height / 2 }, least))

  // First shown in this session: everything it holds (the origin when that is nothing).
  useLayoutEffect(() => {
    if (!kept.viewport.current && surface.current) fit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The surface narrows and widens with the panels beside it: what is on it stays where it is on the screen. Only a move of the
  // surface's own corner (the left panel resized) is made up for; a panel opening on the right just covers less or more. What is to
  // be kept is the exception: a panel that would cover it moves the view just enough to keep it in sight.
  useEffect(() => {
    const element = surface.current
    if (!element || typeof ResizeObserver === 'undefined') return
    let corner = element.getBoundingClientRect()
    const observer = new ResizeObserver(() => {
      const before = kept.surfaceSize.current
      const after = size()
      kept.surfaceSize.current = after
      // Its screen is hidden: it has no room and no place, the view waits as it is.
      if (after.width === 0) return
      const back = before.width === 0
      // The window itself is of another size (the app's zoom comes just after its start), or the view was fitted while its screen was hidden:
      // one nobody has moved is fitted again.
      if (fittedIn.current !== undefined && (fittedIn.current !== window.innerWidth || back)) {
        corner = element.getBoundingClientRect()
        refit.current()
        return
      }
      const moved = element.getBoundingClientRect()
      if (back) { corner = moved; return }
      const dx = moved.left - corner.left
      const dy = moved.top - corner.top
      corner = moved
      let view = now.current
      if (dx || dy) view = { ...view, x: view.x - dx, y: view.y - dy }
      const held = keeps.current?.()
      if (held && after.width < before.width) {
        const left = held.x * view.zoom + view.x
        const over = left + held.width * view.zoom - (after.width - KEEP_MARGIN)
        if (over > 0) view = { ...view, x: view.x - Math.min(over, Math.max(0, left - KEEP_MARGIN)) }
      }
      if (view !== now.current) set(view)
    })
    observer.observe(element)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Wheel zoom needs a listener that is not passive, to keep the page from scrolling.
  useEffect(() => {
    const element = surface.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      set(zoomAt(now.current, Math.exp(-event.deltaY * WHEEL_ZOOM), local(event.clientX, event.clientY), least))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return {
    surface,
    viewport,
    panning,
    fit,
    zoomIn: () => zoomBy(BUTTON_ZOOM),
    zoomOut: () => zoomBy(1 / BUTTON_ZOOM),
    actualSize: () => zoomBy(1 / now.current.zoom),
    /** A screen point on the surface, and on the canvas. */
    local,
    toCanvas: (clientX: number, clientY: number): Point => screenToCanvas(now.current, local(clientX, clientY)),
    fromSurface: (point: Point): Point => screenToCanvas(now.current, point),
    toSurface: (point: Point): Point => canvasToScreen(now.current, point),
    /** Moves the view just enough to show `rect`. */
    show: (rect: Rect) => {
      const view = panInto(now.current, rect, size())
      if (view !== now.current) set(view)
    },
    /** Is where another canvas with the same things on it was. */
    goOn: set,
    /** Goes to `rects`: all of them in the middle, as near as they fit. */
    goTo: (rects: readonly Rect[]) => set(fitView(rects, size(), least)),
    /** A finger pressed the background: where on the surface, and whether it is the only one. `pan` false: a lone finger does not move the view. */
    press: (event: React.PointerEvent<HTMLDivElement>, pan = true): { readonly at: Point; readonly alone: boolean } => {
      event.currentTarget.setPointerCapture(event.pointerId)
      const at = local(event.clientX, event.clientY)
      pointers.current.set(event.pointerId, at)
      const alone = pointers.current.size === 1
      pressAt.current = alone ? at : undefined
      setPanning(pan || !alone)
      return { at, alone }
    },
    /** How many fingers are on the background, when this event's is one of them. */
    fingers: (event: React.PointerEvent): number => (pointers.current.has(event.pointerId) ? pointers.current.size : 0),
    /** A finger on the background moved: one pans, two pinch. `still`: it is only followed. */
    move: (event: React.PointerEvent, still = false): void => {
      const point = local(event.clientX, event.clientY)
      const previous = pointers.current.get(event.pointerId)
      if (!previous) return
      const others = [...pointers.current].filter(([id]) => id !== event.pointerId).map(([, at]) => at)
      pointers.current.set(event.pointerId, point)
      if (still) return
      setPanning(true)
      const view = now.current
      if (others.length === 1) {
        // Pinch: zoom by the change in finger distance around their midpoint, pan by the midpoint's move.
        const other = others[0]!
        const before = Math.hypot(previous.x - other.x, previous.y - other.y)
        const after = Math.hypot(point.x - other.x, point.y - other.y)
        const middle = { x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 }
        const zoomed = before > 0 ? zoomAt(view, after / before, middle, least) : view
        set({ ...zoomed, x: zoomed.x + (point.x - previous.x) / 2, y: zoomed.y + (point.y - previous.y) / 2 })
      } else if (others.length === 0) {
        set({ ...view, x: view.x + point.x - previous.x, y: view.y + point.y - previous.y })
      }
    },
    /** A finger left the background; what it did when it was the only one. */
    release: (event: React.PointerEvent): Press | undefined => {
      const from = pressAt.current
      const alone = pointers.current.size === 1 && pointers.current.has(event.pointerId)
      pressAt.current = undefined
      pointers.current.delete(event.pointerId)
      if (pointers.current.size === 0) setPanning(false)
      if (!from || !alone) return undefined
      const to = local(event.clientX, event.clientY)
      return { from, to, click: Math.hypot(to.x - from.x, to.y - from.y) < CLICK_SLOP }
    },
  }
}

export type PanZoom = ReturnType<typeof usePanZoom>

/** The dots on the grid points (each layer shifted half a tile so a dot sits on the origin); the minor dots drop out when they would crowd. */
export const gridStyle = (viewport: Viewport): CSSProperties => {
  const cell = GRID * viewport.zoom
  const major = cell * MAJOR * (cell * MAJOR >= 20 ? 1 : MAJOR)
  const layers = [{ size: major, color: 'var(--canvas-dot-major)', radius: 1.4 }, ...(cell >= 8 ? [{ size: cell, color: 'var(--canvas-dot)', radius: 1 }] : [])]
  return {
    backgroundImage: layers.map((l) => `radial-gradient(circle, ${l.color} ${l.radius}px, transparent ${l.radius + 0.4}px)`).join(', '),
    backgroundSize: layers.map((l) => `${l.size}px ${l.size}px`).join(', '),
    backgroundPosition: layers.map((l) => `${viewport.x - l.size / 2}px ${viewport.y - l.size / 2}px`).join(', '),
  }
}

/** The transform of the layer that holds what is on the canvas. */
export const worldStyle = (viewport: Viewport): CSSProperties => {
  const origin = canvasToScreen(viewport, { x: 0, y: 0 })
  return { transform: `translate(${origin.x}px, ${origin.y}px) scale(${viewport.zoom})` }
}
