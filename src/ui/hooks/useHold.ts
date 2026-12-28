import { useEffect, useRef, useState } from 'react'
import type { MouseEvent, PointerEvent } from 'react'

/** How long a press is held before it is no click, ms. */
export const HOLD_MS = 500

/** The handlers of a button that does `run` on a right click or a long press; the click a long press ends with does nothing. */
export const holdHandlers = (run: () => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  let held = false
  const stop = () => { clearTimeout(timer); timer = undefined }
  const hold = () => { stop(); held = true; run() }
  return {
    onPointerDown: (event: Pick<PointerEvent, 'button'>) => {
      stop()
      held = false
      if (event.button === 0) timer = setTimeout(hold, HOLD_MS)
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (event: Pick<MouseEvent, 'preventDefault'>) => {
      event.preventDefault()
      // A finger held brings the menu too, before or after the press counts as long: it is one press.
      if (timer !== undefined) hold()
      else if (!held) run()
    },
    onClickCapture: (event: Pick<MouseEvent, 'detail' | 'preventDefault' | 'stopPropagation'>) => {
      // A click from the keyboard (detail 0) follows no press.
      if (!held || event.detail === 0) return
      held = false
      event.preventDefault()
      event.stopPropagation()
    },
  }
}

/** `holdHandlers` for a component; none without `run`. */
export function useHold(run: (() => void) | undefined): Partial<ReturnType<typeof holdHandlers>> {
  const latest = useRef(run)
  latest.current = run
  const [handlers] = useState(() => holdHandlers(() => latest.current?.()))
  useEffect(() => handlers.onPointerCancel, [handlers])
  return run ? handlers : {}
}
