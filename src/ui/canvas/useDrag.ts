import { useState } from 'react'
import { dragged } from './geometry'
import type { Point } from './geometry'

/**
 * A thing dragged on the canvas from `origin`: `at` while it is held. It moves from grid point to grid point, or with `free` stays under
 * the pointer. A press that moved less than `slop` on the screen is a click. `release` says where it was let go, and whether it moved.
 */
export function useDrag(origin: Point, zoom: number, { slop = 0, free = false }: { readonly slop?: number; readonly free?: boolean } = {}) {
  const [drag, setDrag] = useState<{ start: Point; origin: Point; at: Point; moved: boolean }>()
  return {
    at: drag?.at,
    press: (event: React.PointerEvent) => {
      event.stopPropagation()
      event.currentTarget.setPointerCapture(event.pointerId)
      setDrag({ start: { x: event.clientX, y: event.clientY }, origin, at: origin, moved: false })
    },
    /** When this move changed its place: the place, and how far that is from where it was pressed. */
    move: (event: React.PointerEvent): { readonly to: Point; readonly by: Point } | undefined => {
      if (!drag) return undefined
      const pointer = { x: event.clientX, y: event.clientY }
      if (!drag.moved && Math.hypot(pointer.x - drag.start.x, pointer.y - drag.start.y) < slop) return undefined
      const to = dragged(drag.origin, drag.start, pointer, zoom, free)
      const same = to.x === drag.at.x && to.y === drag.at.y
      if (same && (drag.moved || !slop)) return undefined
      setDrag({ ...drag, at: to, moved: true })
      return same ? undefined : { to, by: { x: to.x - drag.origin.x, y: to.y - drag.origin.y } }
    },
    release: (): { readonly at: Point; readonly moved: boolean; readonly displaced: boolean } | undefined => {
      setDrag(undefined)
      return drag && { at: drag.at, moved: drag.moved, displaced: drag.at.x !== drag.origin.x || drag.at.y !== drag.origin.y }
    },
    cancel: () => setDrag(undefined),
  }
}
