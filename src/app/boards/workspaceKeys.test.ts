import { describe, expect, it } from 'vitest'
import { renumberKeys, workspaceKeys } from './workspaceKeys'

describe('the workspaces of the boards', () => {
  const two = workspaceKeys(undefined, 'p', [1, 2], 2)

  it('has one for each board, the same at every render', () => {
    expect(new Set(two.keys.values()).size).toBe(2)
    expect(workspaceKeys(two, 'p', [1, 2], 1).keys).toEqual(two.keys)
  })

  it('makes one for a board added, and none of the others anew', () => {
    const three = workspaceKeys(two, 'p', [1, 2, 3], 2)
    expect([three.keys.get(1), three.keys.get(2)]).toEqual([two.keys.get(1), two.keys.get(2)])
    expect([...two.keys.values()]).not.toContain(three.keys.get(3))
  })

  it('keeps the one of a board that gets another id', () => {
    const moved = workspaceKeys(renumberKeys(two, 2, 7), 'p', [1, 7], 7)
    expect(moved.keys.get(7)).toBe(two.keys.get(2))
    expect(moved.keys.get(1)).toBe(two.keys.get(1))
  })

  it('keeps the shown one alone when another project opens', () => {
    const other = workspaceKeys(two, 'q', [1, 2], 1)
    expect(other.keys.get(1)).toBe(two.keys.get(2))
    expect([...two.keys.values()]).not.toContain(other.keys.get(2))
  })
})
