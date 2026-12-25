import { describe, expect, it } from 'vitest'
import { flattenVariables } from '@engine'
import type { ValueVariable, Variable } from '@engine'
import { LEAD_TYPES, newArray, newVariable, newVariableId, retype } from './variables'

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

describe('another type for a variable', () => {
  const number = (type: ValueVariable['type'], initial: ValueVariable['initial'], count = 1): ValueVariable => ({ kind: 'value', id: 'var1', name: 'speed', type, count, initial })

  it('keeps the initial value of a number that fits the new number type', () => {
    expect(retype(number('f32', 12), 'u8')).toEqual({ type: 'u8', initial: 12, count: 1 })
    expect(retype(number('u8', [1, 2], 3), 'f32')).toEqual({ type: 'f32', initial: [1, 2], count: 3 })
  })

  it('drops one that does not fit: a fraction, too large, below zero', () => {
    expect([retype(number('f32', 2.5), 'i32'), retype(number('u32', 300), 'u8'), retype(number('i32', [1, -1], 2), 'u32')].map((v) => v.initial)).toEqual([undefined, undefined, undefined])
  })

  it('is offered under the lead for numbers and text: from each to any other and back', () => {
    expect(LEAD_TYPES).toEqual(['u8', 'u32', 'i32', 'f32', 'str'])
  })

  it('drops the initial value between a number and text or a boolean', () => {
    expect(retype(number('u8', 1), 'bool')).toEqual({ type: 'bool', initial: undefined, count: 1 })
    expect(retype(number('u8', 1), 'str')).toEqual({ type: 'str', initial: undefined, count: 32 })
    expect(retype(number('str', '12', 32), 'u8')).toEqual({ type: 'u8', initial: undefined, count: 1 })
  })
})
