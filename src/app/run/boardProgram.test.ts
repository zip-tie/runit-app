import { describe, expect, it } from 'vitest'
import { createEngine, newBlock } from '@engine'
import type { Project } from '@engine'
import { compileChecked } from '../useVm'
import { boardRefs } from './boardProgram'

describe('the program on the board', () => {
  it('names each object of the program Run loads by the block that writes it', () => {
    const engine = createEngine()
    const program: Project = {
      variables: [{ id: 'v1', kind: 'value', name: 'speed', type: 'f32', count: 1 }],
      blocks: ['b1', 'b2', 'b3'].map((id) => newBlock(id, 'clock')),
    }
    const { ids } = compileChecked(engine, program)
    const refs = boardRefs(engine, program)!
    const target = (id: number) => refs({ kind: 'vm_object', id })?.target

    expect(target(ids.variables.get('v1')!)).toEqual({ kind: 'variable', variable: 'v1' })
    for (const { id } of program.blocks) {
      const { out, eno } = ids.outputs.get(id)!
      out.forEach((object, index) => expect(target(object!)).toEqual({ kind: 'block', block: id, pin: { kind: 'output', index } }))
      expect(target(eno!)).toEqual({ kind: 'block', block: id, pin: { kind: 'eno', index: 0 } })
    }
  })

  it('reads the numbers in the program this session loaded, not in the one written before it', () => {
    const engine = createEngine()
    const program = (...ids: string[]): Project => ({ variables: [], blocks: ids.map((id) => newBlock(id, 'clock')) })
    const [written, loaded] = [program('b1', 'b2'), program('new', 'b1', 'b2')]
    const block = (refs: ReturnType<typeof boardRefs>) => refs?.({ kind: 'vm_block', id: 0 })?.target

    expect(block(boardRefs(engine, written, loaded))).toEqual({ kind: 'block', block: 'new' })
    expect(block(boardRefs(engine, undefined, loaded))).toEqual({ kind: 'block', block: 'new' })
    // The board started again, or a Write came: it runs what is written.
    expect(block(boardRefs(engine, written))).toEqual({ kind: 'block', block: 'b1' })
  })

  it('has no names without a program, or for one that does not compile', () => {
    expect(boardRefs(createEngine(), undefined)).toBeUndefined()
    expect(boardRefs(createEngine(), { variables: [], blocks: [newBlock('b1', 'no_such_block')] })).toBeUndefined()
  })
})
