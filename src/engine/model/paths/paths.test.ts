import { describe, expect, it } from 'vitest'
import type { Variable } from '../variables/variables'
import { parseSteps } from './pathBuilder'
import { formatPath, formatSteps, resolvePath, scanName } from './paths'

describe('paths', () => {
  const tree: Variable[] = [
    { id: 'idx', kind: 'value', name: 'idx', type: 'u32', count: 1 },
    { id: 'arr', kind: 'value', name: 'samples', type: 'f32', count: 4 },
    {
      id: 'motors',
      kind: 'folder',
      name: 'motors',
      children: [
        { id: 'left', kind: 'value', name: 'left', type: 'f32', count: 4 },
        { id: 'right', kind: 'value', name: 'right', type: 'f32', count: 8 },
      ],
    },
    { id: 'ref_left', kind: 'reference', name: 'active', target: 'left' },
    { id: 'dyn', kind: 'folder', name: 'payload', children: [], dynamic: true },
  ]

  it('reads a path into an object as it is typed, and says what is wrong with it', () => {
    const speed = [{ kind: 'name', name: 'motor' }, { kind: 'name', name: 'speed' }]
    expect(parseSteps('motor.speed')).toEqual({ steps: speed })
    expect(parseSteps(' .motor["speed"] ')).toEqual({ steps: speed })
    expect(parseSteps('["front left"][2]')).toEqual({ steps: [{ kind: 'name', name: 'front left' }, { kind: 'index', index: 2 }] })
    expect(parseSteps('')).toEqual({ steps: [] })
    for (const wrong of ['motor.', 'list[n]', 'list[', 'a b', 'x'.repeat(200)]) expect(parseSteps(wrong)).toHaveProperty('problem')
  })

  it('resolves scalars, folders, references, array elements and dynamic folders', () => {
    expect(resolvePath(tree, { root: 'motors', steps: [{ kind: 'name', name: 'left' }, { kind: 'index', index: 2 }] })).toMatchObject({
      ok: true,
      target: { variable: { id: 'left' }, element: 2, type: 'f32', count: 1, dynamic: false },
    })

    expect(resolvePath(tree, { root: 'ref_left', steps: [{ kind: 'index', index: 0 }] })).toMatchObject({
      ok: true,
      target: { variable: { id: 'left' }, element: null, type: 'f32', count: 4 },
    })
    expect(resolvePath(tree, { root: 'ref_left', steps: [{ kind: 'index', index: 0 }, { kind: 'index', index: 2 }] })).toMatchObject({
      ok: true,
      target: { variable: { id: 'left' }, element: 2, type: 'f32', count: 1 },
    })

    expect(resolvePath(tree, { root: 'dyn', steps: [{ kind: 'name', name: 'runtime_field' }] })).toMatchObject({
      ok: true,
      target: { variable: { id: 'dyn' }, type: null, dynamic: true, unchecked: true },
    })
  })

  it('preserves common element type when indexing dynamically across value arrays of different lengths', () => {
    const res = resolvePath(tree, {
      root: 'motors',
      steps: [
        { kind: 'dynamic', path: { root: 'idx', steps: [] } },
        { kind: 'index', index: 0 },
      ],
    })
    expect(res).toMatchObject({
      ok: true,
      target: { element: 0, type: 'f32', count: 1, dynamic: true },
    })
  })

  it('rejects non-integer, out-of-bounds, unknown and non-pointer steps', () => {
    expect(resolvePath(tree, { root: 'missing', steps: [] })).toMatchObject({ ok: false, code: 'ERR_VM_ACCESSOR_UNKNOWN_ID' })
    expect(resolvePath(tree, { root: 'arr', steps: [{ kind: 'index', index: 1.5 }] })).toMatchObject({ ok: false, code: 'ERR_VM_ACCESSOR_OOB' })
    expect(resolvePath(tree, { root: 'arr', steps: [{ kind: 'index', index: Number.NaN }] })).toMatchObject({ ok: false, code: 'ERR_VM_ACCESSOR_OOB' })
    expect(resolvePath(tree, { root: 'arr', steps: [{ kind: 'index', index: 4 }] })).toMatchObject({ ok: false, code: 'ERR_VM_ACCESSOR_OOB' })
    expect(resolvePath(tree, { root: 'motors', steps: [{ kind: 'name', name: 'nope' }] })).toMatchObject({ ok: false, code: 'ERR_VM_ACCESSOR_NAME_NOT_FOUND' })
    expect(resolvePath(tree, { root: 'arr', steps: [{ kind: 'name', name: 'x' }] })).toMatchObject({ ok: false, code: 'ERR_VM_OBJ_NOT_PTR' })
    expect(resolvePath(tree, { root: 'motors', steps: [{ kind: 'dynamic', path: { root: 'motors', steps: [] } }] })).toMatchObject({
      ok: false,
      code: 'ERR_VM_ACCESSOR_TYPE_MISMATCH',
    })
  })

  it('formats paths/steps and scans plain and quoted names', () => {
    expect(formatPath(tree, { root: 'motors', steps: [{ kind: 'name', name: 'front left' }, { kind: 'index', index: 1 }] })).toBe('motors["front left"][1]')
    expect(formatSteps(tree, [{ kind: 'dynamic', path: { root: 'idx', steps: [] } }])).toBe('[idx]')

    expect(scanName('motor_1.x', 0)).toEqual({ name: 'motor_1', end: 7 })
    expect(scanName('["a \\"b\\""].x', 0)).toEqual({ name: 'a "b"', end: 11 })
    expect(scanName('["unterminated', 0)).toBeUndefined()
  })
})
