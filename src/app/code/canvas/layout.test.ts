import { describe, expect, it } from 'vitest'
import { createEngine, newBlock } from '@engine'
import type { BlockContext } from '../blocks'
import { EMPTY_LAYOUT, blockExtent, blockShape, readLayout } from './layout'
import { GRID } from '@ui/canvas/geometry'

describe('canvas layout', () => {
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
