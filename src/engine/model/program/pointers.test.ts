import { describe, expect, it } from 'vitest'
import { createEngine } from '../../create'
import type { PathStep } from '../paths/paths'
import type { ValueType } from '../variables/variables'
import type { Variable } from '../variables/variables'
import type { BlockInstance, Source } from './program'
import { newBlock } from './program'

describe('an object made at run time (a message)', () => {
  const engine = createEngine()
  const name = (n: string): PathStep => ({ kind: 'name', name: n })
  const message = (...steps: PathStep[]): Source => ({ kind: 'output', block: 'rx', pin: 0, ...(steps.length ? { steps } : {}) })
  const compile = (source: Source, options: { variables?: readonly Variable[]; rx?: Partial<BlockInstance>; loop?: BlockInstance } = {}) => {
    const result = engine.compile({
      variables: options.variables ?? [],
      blocks: [newBlock('rx', 'mqtt_recv', { values: { channel: 16 }, ...options.rx }), ...(options.loop ? [options.loop] : []), newBlock('calc', 'expr', { groups: { inputs: 1 }, inputs: [source], enables: options.loop ? [{ kind: 'eno', block: options.loop.id }] : [], editor: { text: 'in0' } })],
    })
    return { errors: result.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code), steps: result.ir?.accessors.map((a) => a.steps) }
  }

  it('is read by the names and positions of its fields, through the output pointer', () => {
    expect(compile(message(name('motor'), name('speed')))).toEqual({ errors: [], steps: [[{ kind: 'literal', value: 0 }, name('motor'), name('speed')]] })
    expect(compile(message(name('list'), { kind: 'index', index: 2 })).steps).toEqual([[{ kind: 'literal', value: 0 }, name('list'), { kind: 'literal', value: 2 }]])
    expect(compile(message({ kind: 'index', index: 1 })).steps).toEqual([[{ kind: 'literal', value: 0 }, { kind: 'literal', value: 1 }]])
  })

  it('is read whole without a field: the message may be a plain number', () => {
    expect(compile(message())).toEqual({ errors: [], steps: [[{ kind: 'literal', value: 0 }]] })
  })

  it('keeps its fields when it is written to a reference, and has none when it is written to a number', () => {
    const outputs = [{ path: { root: 'v', steps: [] } }]
    expect(compile(message(name('temp')), { variables: [{ id: 'v', kind: 'reference', name: 'last', target: null }], rx: { outputs } }).errors).toEqual([])
    expect(compile(message(name('temp')), { variables: [{ id: 'v', kind: 'value', name: 'last', type: 'f32', count: 1 }], rx: { outputs } }).errors).toEqual(['output-not-a-pointer'])
  })

  it('gives its fields to the elements of a list in it', () => {
    const loop = newBlock('loop', 'iterate', { inputs: [message(name('items'))] })
    const { errors, steps } = compile({ kind: 'output', block: 'loop', pin: 1, steps: [name('x')] }, { loop })
    expect(errors).toEqual([])
    expect(steps).toContainEqual([{ kind: 'literal', value: 0 }, name('x')])
  })
})

describe('every base item of nested arrays', () => {
  const engine = createEngine()
  const list = (id: string, count: number, type: ValueType = 'f32', writable = true): Variable => ({ id, kind: 'value', name: id, type, count, writable })
  const folder = (id: string, ...children: Variable[]): Variable => ({ id, kind: 'folder', name: id, children })
  const item: Source = { kind: 'output', block: 'loop', pin: 1 }
  /** Set writes 1 into Item of a loop over `table`. */
  const compile = (table: Variable, flat = true, values: Record<string, number | string> = { value: 1 }, steps: readonly PathStep[] = []) => {
    const result = engine.compile({
      variables: [table],
      blocks: [
        newBlock('loop', 'iterate', { inputs: [{ kind: 'variable', path: { root: table.id, steps: [] } }], values: { flat } }),
        newBlock('set', 'set', { inputs: [null, steps.length ? { ...item, steps } : item], enables: [{ kind: 'eno', block: 'loop' }], values }),
      ],
    })
    const [errors, set] = [result.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code), result.ir?.blocks[1]]
    const position = result.ids.outputs.get('loop')?.out[2]
    const accessors = result.ir?.accessors
    return { errors, state: result.ir && [...result.ir.blocks[0]!.state], text: set && [...set.state.slice(8)], steps: accessors?.[set!.inputs[1]!]?.steps, at: accessors?.find((a) => a.root === position)?.id }
  }

  it('is a number of the innermost array at the position the loop gives, whatever the lengths are', () => {
    const uneven = folder('table', list('a', 2), folder('b', list('c', 1), list('d', 5)))
    const { errors, state, steps, at } = compile(uneven)
    expect(errors).toEqual([])
    expect(state![7]).toBe(1)
    expect(steps).toEqual([{ kind: 'literal', value: 0 }, { kind: 'ref', accessor: at }])
    expect(compile(uneven, false).state![7]).toBe(0)
    expect(compile(list('row', 3)).errors).toEqual([])
  })

  it('is a text itself when the arrays hold texts', () => {
    const { errors, steps, text } = compile(folder('names', list('a', 8, 'str'), folder('b', list('c', 4, 'str'))), true, { text: 'on' })
    expect([errors, steps, text]).toEqual([[], [{ kind: 'literal', value: 0 }], [0x6f, 0x6e, 0]])
  })

  it('is refused for mixed items, a constant that would be written, a path into it and an array known only at run time', () => {
    expect(compile(folder('t', list('a', 2), list('b', 4, 'str'))).errors).toEqual(['pointer-flat-mixed'])
    expect(compile(folder('t', list('a', 2), list('b', 2, 'f32', false))).errors).toEqual(['ERR_VM_OBJ_NOT_MUTABLE'])
    expect(compile(folder('t', list('a', 2)), true, { value: 1 }, [{ kind: 'name', name: 'x' }]).errors).toEqual(['pointer-into-number'])
    expect(compile({ id: 't', kind: 'folder', name: 't', dynamic: true, children: [list('a', 2)] }).errors).toEqual(['pointer-flat-open'])
  })
})
