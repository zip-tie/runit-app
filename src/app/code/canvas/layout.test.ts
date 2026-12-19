import { describe, expect, it } from 'vitest'
import {
  canvasToScreen,
  DEFAULT_VIEWPORT,
  EMPTY_LAYOUT,
  GRID,
  readLayout,
  screenToCanvas,
  snap,
  snapPoint,
  zoomAt,
} from './layout'

describe('canvas layout', () => {
  it('snaps scalars and points to the grid', () => {
    expect(snap(0)).toBe(0)
    expect(snap(GRID / 2 + 1)).toBe(GRID)
    expect(snapPoint({ x: GRID + 3, y: 2 * GRID - 4 })).toEqual({ x: GRID, y: 2 * GRID })
  })

  it('round-trips screenToCanvas and canvasToScreen', () => {
    const viewport = { x: 120, y: -40, zoom: 1.5 }
    const canvasPoint = { x: 80, y: 60 }
    const screenPoint = canvasToScreen(viewport, canvasPoint)
    expect(screenToCanvas(viewport, screenPoint)).toEqual(canvasPoint)
  })

  it('zooms around an anchor point without moving the canvas point beneath it and clamps zoom', () => {
    const anchor = { x: 300, y: 200 }
    const before = screenToCanvas(DEFAULT_VIEWPORT, anchor)
    const zoomed = zoomAt(DEFAULT_VIEWPORT, 1.5, anchor)
    const after = screenToCanvas(zoomed, anchor)
    expect(after.x).toBeCloseTo(before.x, 8)
    expect(after.y).toBeCloseTo(before.y, 8)

    expect(zoomAt(DEFAULT_VIEWPORT, 100, anchor).zoom).toBe(2)
    expect(zoomAt(DEFAULT_VIEWPORT, 0.001, anchor).zoom).toBe(0.25)
  })

  it('reads valid layouts and ignores malformed entries without throwing', () => {
    const valid = {
      blocks: {
        b1: { x: 40, y: 80 },
        bad: { x: Number.NaN, y: 10 },
      },
      chips: [
        { id: 'c1', path: { root: 'v1', steps: [] }, x: 100, y: 120 },
        { id: 'badchip', path: { root: 123, steps: [] }, x: 0, y: 0 },
      ],
    }

    expect(readLayout(valid)).toEqual({
      blocks: { b1: { x: 40, y: 80 } },
      chips: [{ id: 'c1', path: { root: 'v1', steps: [] }, x: 100, y: 120 }],
    })

    expect(readLayout(null)).toEqual(EMPTY_LAYOUT)
    expect(readLayout('invalid')).toEqual(EMPTY_LAYOUT)
    expect(readLayout({})).toEqual(EMPTY_LAYOUT)
  })
})
