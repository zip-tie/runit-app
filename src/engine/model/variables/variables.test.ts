import { describe, expect, it } from 'vitest'
import { NAME_MAX } from '../../wire/format/types'
import {
  addVariable,
  checkVariables,
  flattenVariables,
  moveVariable,
  removeVariable,
  type FolderVariable,
  type Variable,
} from './variables'

describe('variables', () => {
  it('flattens nested folders, values and references in tree order', () => {
    const tree: Variable[] = [
      { id: 'v1', kind: 'value', name: 'speed', type: 'f32', count: 1 },
      {
        id: 'f1',
        kind: 'folder',
        name: 'motor',
        children: [
          { id: 'v2', kind: 'value', name: 'dir', type: 'bool', count: 1 },
          { id: 'r1', kind: 'reference', name: 'ref', target: 'v1' },
        ],
      },
    ]
    expect(flattenVariables(tree).map((v) => v.id)).toEqual(['v1', 'f1', 'v2', 'r1'])
  })

  it('accepts a clean tree with same names in different folders and unnamed folder children', () => {
    const tree: Variable[] = [
      {
        id: 'f1',
        kind: 'folder',
        name: 'left',
        children: [
          { id: 'a1', kind: 'value', name: 'pwm', type: 'u8', count: 1 },
          { id: 'a2', kind: 'value', name: '', type: 'u32', count: 1 },
        ],
      },
      {
        id: 'f2',
        kind: 'folder',
        name: 'right',
        children: [{ id: 'b1', kind: 'value', name: 'pwm', type: 'u8', count: 1 }],
      },
      { id: 'r1', kind: 'reference', name: 'target', target: 'a1' },
    ]
    expect(checkVariables(tree)).toEqual([])
  })

  it('reports all validation error codes', () => {
    const longName = 'a'.repeat(NAME_MAX + 1)
    const tree: Variable[] = [
      { id: 'dup', kind: 'value', name: 'one', type: 'u32', count: 1 },
      { id: 'dup', kind: 'value', name: 'one', type: 'u32', count: 1 },
      { id: 'empty', kind: 'value', name: '', type: 'u8', count: 1 },
      { id: 'ctrl', kind: 'value', name: 'bad\x01name', type: 'u8', count: 1 },
      { id: 'toolong', kind: 'value', name: longName, type: 'u8', count: 1 },
      { id: 'badcnt', kind: 'value', name: 'zero', type: 'u8', count: 0 },
      { id: 'strlong', kind: 'value', name: 'label', type: 'str', count: 3, initial: 'abcd' },
      { id: 'arrlong', kind: 'value', name: 'arr', type: 'u8', count: 2, initial: [1, 2, 3] },
      { id: 'retconst', kind: 'value', name: 'ro', type: 'u8', count: 1, retained: true, writable: false },
      { id: 'dangling', kind: 'reference', name: 'dref', target: 'missing' },
      { id: 'self', kind: 'reference', name: 'sref', target: 'self' },
      {
        id: 'folder',
        kind: 'folder',
        name: 'grp',
        children: [
          { id: 'retunnamed', kind: 'value', name: '', type: 'u8', count: 1, retained: true },
          { id: 'cycref', kind: 'reference', name: 'parentref', target: 'folder' },
        ],
      },
    ]

    const codes = new Set(checkVariables(tree).map((p) => p.code))
    expect(codes.has('duplicate-id')).toBe(true)
    expect(codes.has('duplicate-name')).toBe(true)
    expect(codes.has('bad-name')).toBe(true)
    expect(codes.has('retained-unnamed')).toBe(true)
    expect(codes.has('bad-count')).toBe(true)
    expect(codes.has('initial-too-long')).toBe(true)
    expect(codes.has('retained-constant')).toBe(true)
    expect(codes.has('dangling-reference')).toBe(true)
    expect(codes.has('reference-cycle')).toBe(true)

    const problems = checkVariables(tree)
    expect(problems.filter((p) => p.code === 'bad-name').map((p) => p.id).sort()).toEqual(['ctrl', 'empty', 'toolong'])
    expect(problems.filter((p) => p.code === 'initial-too-long').map((p) => p.id).sort()).toEqual(['arrlong', 'strlong'])
    expect(problems.filter((p) => p.code === 'reference-cycle').map((p) => p.id).sort()).toEqual(['cycref', 'self'])
  })

  it('adds, removes and moves variables while guarding against folder cycles', () => {
    const folder: FolderVariable = {
      id: 'f1',
      kind: 'folder',
      name: 'group',
      children: [{ id: 'f2', kind: 'folder', name: 'sub', children: [] }],
    }
    const base: Variable[] = [
      folder,
      { id: 'v1', kind: 'value', name: 'x', type: 'u32', count: 1 },
      { id: 'r1', kind: 'reference', name: 'ref', target: 'v1' },
    ]

    const added = addVariable(base, 'f2', { id: 'v2', kind: 'value', name: 'y', type: 'u8', count: 1 })
    expect(flattenVariables(added).map((v) => v.id)).toEqual(['f1', 'f2', 'v2', 'v1', 'r1'])

    const moved = moveVariable(added, 'v1', 'f2', 0)
    expect(flattenVariables(moved).map((v) => v.id)).toEqual(['f1', 'f2', 'v1', 'v2', 'r1'])

    expect(() => moveVariable(base, 'f1', 'f1')).toThrow()
    expect(() => moveVariable(base, 'f1', 'f2')).toThrow()

    const removed = removeVariable(base, 'v1')
    expect(flattenVariables(removed).find((v) => v.id === 'r1')).toMatchObject({ target: null })
  })
})
