import { describe, expect, it } from 'vitest'
import { canvasToScreen, DEFAULT_VIEWPORT, dragged, extentRect, fitView, freeSpot, GRID, nearestFreeSpot, overlaps, panInto, screenToCanvas, snap, snapPoint, zoomAt } from './geometry'

describe('canvas geometry', () => {
  it('snaps scalars and points to the grid', () => {
    expect(snap(0)).toBe(0)
    expect(snap(GRID / 2 + 1)).toBe(GRID)
    expect(snapPoint({ x: GRID + 3, y: 2 * GRID - 4 })).toEqual({ x: GRID, y: 2 * GRID })
  })

  it('keeps a thing dragged under the pointer, however many moves and at any zoom', () => {
    const origin = { x: 105, y: 33 }
    const start = { x: 400, y: 300 }
    for (const zoom of [0.25, 1, 2]) {
      const grip = { x: 7, y: 5 }
      for (const now of [{ x: 401, y: 299 }, { x: 530, y: 180 }, { x: 12, y: 700 }]) {
        const at = dragged(origin, start, now, zoom, true)
        // The point of it that was pressed is still where the pointer is.
        expect({ x: (at.x + grip.x - origin.x - grip.x) * zoom, y: (at.y - origin.y) * zoom }).toEqual({ x: now.x - start.x, y: now.y - start.y })
      }
    }
    expect(dragged(origin, start, { x: 412, y: 300 }, 1)).toEqual(snapPoint({ x: 117, y: 33 }))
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

  it('finds a free spot clear of the neighbour with the chips of both', () => {
    const extent = { left: 60, width: 200, height: 60 }
    const taken = [extentRect({ x: 0, y: 0 }, { left: 0, width: 180, height: 60 })]
    const spot = nearestFreeSpot({ x: 140, y: 0 }, extent, taken)
    expect(overlaps(extentRect(spot, extent), taken[0]!)).toBe(false)
    const down = freeSpot({ x: 140, y: 0 }, extent, taken)
    expect(down).toEqual({ x: 140, y: 80 })
  })

  it('moves the view only as far as it takes to show a block', () => {
    const size = { width: 400, height: 300 }
    const inside = { x: 100, y: 100, width: 100, height: 60 }
    expect(panInto(DEFAULT_VIEWPORT, inside, size)).toBe(DEFAULT_VIEWPORT)
    expect(panInto(DEFAULT_VIEWPORT, { ...inside, x: 500 }, size)).toEqual({ zoom: 1, x: -224, y: 0 })
    expect(panInto(DEFAULT_VIEWPORT, { ...inside, y: -50 }, size)).toEqual({ zoom: 1, x: 0, y: 74 })
  })

  it('shows everything in the middle, at 100 % at most, the origin when there are none', () => {
    const size = { width: 400, height: 300 }
    expect(fitView([], size)).toEqual({ zoom: 1, x: 200, y: 150 })
    expect(fitView([{ x: 1000, y: 1000, width: 100, height: 100 }], size)).toEqual({ zoom: 1, x: -850, y: -900 })
    expect(fitView([{ x: 0, y: 0, width: 640, height: 100 }], size).zoom).toBe(0.5)
  })
})
