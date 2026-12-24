import { describe, expect, it } from 'vitest'
import { createEngine, newBlock } from '@engine'
import type { BlockContext } from '../blocks'
import {
  canvasToScreen,
  DEFAULT_VIEWPORT,
  EMPTY_LAYOUT,
  blockExtent,
  blockShape,
  extentRect,
  fitView,
  freeSpot,
  GRID,
  nearestFreeSpot,
  overlaps,
  panInto,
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

  it('takes the chips docked on a block for its room, but not the free ones', () => {
    const { catalog } = createEngine()
    const path = { root: 'v1', steps: [] }
    const ctx = { catalog, project: { variables: [{ id: 'v1', kind: 'value', name: 'speed', type: 'f32', count: 1, initial: 0 }], blocks: [] }, devices: [], language: () => undefined } as unknown as BlockContext
    const type = catalog.blocks.find((t) => t.integration === 'core')!
    const bare = newBlock('b1', type.id)
    const enabled = { ...bare, enables: [{ kind: 'variable' as const, path }] }
    const shape = blockShape(ctx, enabled)
    const without = blockExtent(ctx, bare, shape, EMPTY_LAYOUT)
    const docked = blockExtent(ctx, enabled, shape, EMPTY_LAYOUT)
    expect(docked.left).toBeGreaterThan(0)
    expect(docked.left).toBeGreaterThanOrEqual(without.left)
    expect(docked.left % GRID).toBe(0)
    expect(blockExtent(ctx, enabled, shape, { blocks: {}, chips: [{ id: 'c', path, x: 0, y: 0 }] }).left).toBe(without.left)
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

  it('shows all the blocks in the middle, at 100 % at most, the origin when there are none', () => {
    const size = { width: 400, height: 300 }
    expect(fitView([], size)).toEqual({ zoom: 1, x: 200, y: 150 })
    expect(fitView([{ x: 1000, y: 1000, width: 100, height: 100 }], size)).toEqual({ zoom: 1, x: -850, y: -900 })
    expect(fitView([{ x: 0, y: 0, width: 640, height: 100 }], size).zoom).toBe(0.5)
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
