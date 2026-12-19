import { describe, expect, it } from 'vitest'
import { createEngine } from '../create'
import { newBlock } from '../model/program/program'

describe('arrange', () => {
  const engine = createEngine()

  it('preserves user order for independent blocks', () => {
    const project = {
      variables: [
        { id: 'a', kind: 'value' as const, name: 'a', type: 'f32' as const, count: 1 },
        { id: 'b', kind: 'value' as const, name: 'b', type: 'f32' as const, count: 1 },
      ],
      blocks: [
        newBlock('first', 'set', { inputs: [null, { kind: 'variable', path: { root: 'a', steps: [] } }] }),
        newBlock('second', 'set', { inputs: [null, { kind: 'variable', path: { root: 'b', steps: [] } }] }),
      ],
    }

    const result = engine.arrange(project)
    expect(result.diagnostics).toEqual([])
    expect(result.order).toEqual(['first', 'second'])
  })

  it('orders writers before readers even when listed after them', () => {
    const project = {
      variables: [
        { id: 'shared', kind: 'value' as const, name: 'shared', type: 'f32' as const, count: 1 },
        { id: 'out', kind: 'value' as const, name: 'out', type: 'f32' as const, count: 1 },
      ],
      blocks: [
        newBlock('reader', 'set', {
          inputs: [
            { kind: 'variable', path: { root: 'shared', steps: [] } },
            { kind: 'variable', path: { root: 'out', steps: [] } },
          ],
        }),
        newBlock('writer', 'set', {
          inputs: [null, { kind: 'variable', path: { root: 'shared', steps: [] } }],
          values: { value: 5 },
        }),
      ],
    }

    const result = engine.arrange(project)
    expect(result.diagnostics).toEqual([])
    expect(result.order).toEqual(['writer', 'reader'])
  })

  it('places for-loop bodies in a contiguous span and hoists upstream producers before the loop', () => {
    const project = {
      variables: [
        { id: 'dst', kind: 'value' as const, name: 'dst', type: 'f32' as const, count: 1 },
        { id: 'src', kind: 'value' as const, name: 'src', type: 'f32' as const, count: 1 },
      ],
      blocks: [
        newBlock('body', 'set', {
          inputs: [
            { kind: 'variable', path: { root: 'src', steps: [] } },
            { kind: 'variable', path: { root: 'dst', steps: [] } },
          ],
          enables: [{ kind: 'eno', block: 'loop' }],
        }),
        newBlock('loop', 'for', { values: { start: 0, end: 3, step: 1 } }),
        newBlock('upstream', 'set', {
          inputs: [null, { kind: 'variable', path: { root: 'src', steps: [] } }],
          values: { value: 10 },
        }),
      ],
    }

    const result = engine.arrange(project)
    expect(result.diagnostics).toEqual([])
    expect(result.order).toEqual(['upstream', 'loop', 'body'])
    expect(result.spans.get('loop')).toEqual({ start: 2, end: 3 })
  })

  it('reports loop-feeds-itself when a loop reads from its own body', () => {
    const project = {
      variables: [{ id: 'acc', kind: 'value' as const, name: 'acc', type: 'f32' as const, count: 1 }],
      blocks: [
        newBlock('loop', 'for', {
          inputs: [{ kind: 'output', block: 'body', pin: 0 }],
          values: { start: 0, end: 3, step: 1 },
        }),
        newBlock('body', 'expr', {
          groups: { inputs: 1 },
          inputs: [{ kind: 'output', block: 'loop', pin: 0 }],
          outputs: [{ path: { root: 'acc', steps: [] } }],
          enables: [{ kind: 'eno', block: 'loop' }],
          editor: 'in0',
        }),
      ],
    }

    const result = engine.arrange(project)
    expect(result.diagnostics.some((d) => d.severity === 'error' && d.code === 'loop-feeds-itself')).toBe(true)
  })
})
