import { useLayoutEffect, useState } from 'react'

/** The room kept round the display on the stage, px of the window. */
const STAGE_MARGIN = 48
/** The zoom's range: a small panel grows to fill the stage, a large one shrinks to fit it. */
const ZOOM_MIN = 0.25
const ZOOM_MAX = 4

/** The stage a display stands on (`takeStage`: its ref) and the zoom that fits a display of `size` px in it. */
export const useStage = (size: { readonly w: number; readonly h: number } | undefined) => {
  const [stage, takeStage] = useState<HTMLDivElement | null>(null)
  const [room, setRoom] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    if (!stage) return
    const observer = new ResizeObserver(() => setRoom({ w: stage.clientWidth, h: stage.clientHeight }))
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])
  const zoom = size && size.w > 0 && size.h > 0
    ? Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, (room.w - STAGE_MARGIN) / size.w, (room.h - STAGE_MARGIN * 1.5) / size.h))
    : 1
  return { stage, takeStage, zoom }
}
