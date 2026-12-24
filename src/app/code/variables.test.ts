import { describe, expect, it } from 'vitest'
import { flattenVariables } from '@engine'
import type { Variable } from '@engine'
import { newArray, newVariable, newVariableId } from './variables'

describe('the id of a new variable', () => {
  const tree: Variable[] = [{ kind: 'value', id: 'var1', name: 'speed', type: 'f32', count: 1 }]
  /** `var2` was removed, a block still reads it. */
  const named = (id: string) => id === 'var2'

  it('is the lowest free one, but not of a removed variable something still names', () => {
    expect(newVariableId(tree)).toBe('var2')
    expect(newVariableId(tree, named)).toBe('var3')
    expect(newVariable('value', tree, tree, named).id).toBe('var3')
  })

  it('is so for every row of an array', () => {
    expect(flattenVariables([newArray(tree, tree, [2, 4], true, named)]).map((v) => v.id)).toEqual(['var3', 'var4', 'var5'])
  })
})
