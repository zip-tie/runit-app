import { useEffect, useState } from 'react'
import { readStored, writeStored } from '../hooks/useStorage'
import { clampWidth, COLLAPSED_WIDTH, fitPanels, FRAME_GAP, leftAfter, leftIsOpen, MAX_RIGHT_PANEL, viewWidth } from './panelWidth'
import type { FrameWants, LeftOpen } from './panelWidth'

/** A remembered panel width. */
function usePanelWidth(key: string, fallback: number) {
  const [width, setWidth] = useState(() => readStored(key, (raw) => (Number.isFinite(Number(raw)) ? Number(raw) : undefined), fallback))
  return [width, (next: number) => { setWidth(next); writeStored(key, String(next)) }] as const
}

/** The window's width, kept current: the panels are clamped against it. */
function useViewWidth(): number {
  const [width, setWidth] = useState(viewWidth)
  useEffect(() => {
    const onResize = () => setWidth(viewWidth())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return width
}

/**
 * The two side panels of the frame: open or collapsed, how wide, being dragged. The left one is the explorer (open at first), the
 * right one the details (collapsed at first). Widths are remembered; each panel leaves the centre its minimum. `fit` says how they
 * are drawn beside what the bars hold now. `leftUnused`: the centre has no use for the left panel, so it is collapsed until the user
 * opens it or the centre has a use for it again.
 */
export function usePanels(leftUnused: boolean) {
  const view = useViewWidth()
  const [left, setLeft] = useState<LeftOpen>({ usual: true, anyway: false })
  // Opened while unused holds for that time only.
  if (!leftUnused && left.anyway) setLeft({ ...left, anyway: false })
  const leftOpen = leftIsOpen(left, leftUnused)
  const [rightOpen, setRightOpen] = useState(false)
  const [leftWidth, setLeftWidth] = usePanelWidth('runit.leftWidth', 260)
  const [rightWidth, setRightWidth] = usePanelWidth('runit.rightWidth', 440)
  const [resizing, setResizing] = useState(false)

  return {
    rightOpen,
    resizing,
    setLeftOpen: (open: boolean) => setLeft((now) => leftAfter(now, leftUnused, open)),
    setRightOpen,
    setResizing,
    fit: (bars: Pick<FrameWants, 'leftButtons' | 'rightButtons' | 'pills'>) => {
      const { left, right, leftFits, leftShown } = fitPanels({ view, leftOpen, rightOpen, leftWidth, rightWidth, ...bars })
      const besideRight = leftShown ? left : COLLAPSED_WIDTH
      return {
        left,
        right,
        leftFits,
        leftShown,
        /** Dragging the left edge to `x`. */
        dragLeft: (x: number) => setLeftWidth(clampWidth(x - FRAME_GAP, rightOpen ? right : COLLAPSED_WIDTH, view)),
        /** Dragging the right edge to `x` (a position in the window; the width is what is left of it, short of the frame's edge). */
        dragRight: (x: number) => setRightWidth(clampWidth(view - x - FRAME_GAP, besideRight, view, MAX_RIGHT_PANEL)),
        /** Opens the right panel as wide as it may be (the connection panel wants room). */
        widenRight: () => setRightWidth(clampWidth(MAX_RIGHT_PANEL, besideRight, view, MAX_RIGHT_PANEL)),
      }
    },
  }
}
