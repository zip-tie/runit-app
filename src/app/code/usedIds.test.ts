import { describe, expect, it } from 'vitest'
import type { BlockInstance, Variable } from '@engine'
import { newBlockId } from './blocks'
import { UsedIds } from './usedIds'
import { newVariableId } from './variables'

const value = (id: string): Variable => ({ kind: 'value', id, name: id, type: 'f32', count: 1 })
const block = (id: string): BlockInstance => ({ id, type: 'set', values: {}, inputs: [], enables: [], outputs: [] })

describe('the ids already used', () => {
  it('are not given again after a variable or a block is removed, nor one still named', () => {
    const used = new UsedIds()
    used.add({ variables: [value('var1'), { kind: 'folder', id: 'var2', name: 'f', children: [value('var3')] }], blocks: [block('set1')] })
    used.add({ variables: [value('var1')], blocks: [] })

    const taken = used.or((id) => id === 'var4')
    expect(newVariableId([value('var1')], taken)).toBe('var5')
    expect(newBlockId([], 'set', taken)).toBe('set2')
  })

  it('are none before a program is known', () => {
    const used = new UsedIds()
    used.add(undefined)

    const taken = used.or(() => false)
    expect(newVariableId([], taken)).toBe('var1')
  })
})
