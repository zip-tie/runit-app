import { describe, expect, it } from 'vitest'
import { createEngine } from './create'
import { newBlock } from './model/program/program'

describe('Engine', () => {
  const engine = createEngine()

  it('loads catalog, wire definitions and limits from bundled descriptors', () => {
    expect(engine.catalog.blocks.length).toBeGreaterThan(0)
    expect(engine.wire).toBeDefined()
    expect(engine.limits.frameMax).toBeGreaterThan(0)
    expect(engine.limits.subscribeMax).toBeGreaterThan(0)
  })

  it('compiles an empty project into valid load frames with no errors', () => {
    const result = engine.compile({ variables: [], blocks: [] })
    const errors = result.diagnostics.filter((d) => d.severity === 'error')
    expect(errors).toEqual([])
    expect(result.frames.length).toBeGreaterThan(0)
    expect(result.frames[0]!.op).toBe(engine.wire!.ops.open)
  })

  it('compiles and arranges a valid project with variables and a set block', () => {
    const project = {
      variables: [
        { id: 'v1', kind: 'value' as const, name: 'dst', type: 'f32' as const, count: 1, initial: 0 },
      ],
      blocks: [
        newBlock('b1', 'set', {
          inputs: [null, { kind: 'variable', path: { root: 'v1', steps: [] } }],
          values: { value: 42 },
        }),
      ],
    }

    const arrangement = engine.arrange(project)
    expect(arrangement.order).toEqual(['b1'])

    const result = engine.compile(project)
    const errors = result.diagnostics.filter((d) => d.severity === 'error')
    expect(errors).toEqual([])
    expect(result.frames.length).toBeGreaterThan(1)
  })

  it('writes the text of a set block into a text variable after its state, and its number into any other', () => {
    const state = (type: 'str' | 'f32', values: Record<string, number | string>) => {
      const result = engine.compile({
        variables: [{ id: 'v1', kind: 'value', name: 'dst', type, count: 4 }],
        blocks: [newBlock('b1', 'set', { inputs: [null, { kind: 'variable', path: { root: 'v1', steps: [] } }], values })],
      })
      return result.ir ? [...result.ir.blocks[0]!.state.slice(8)] : result.diagnostics.map((d) => [d.code, d.where.field])
    }
    expect(state('str', { text: 'on' })).toEqual([0x6f, 0x6e, 0])
    expect(state('str', {})).toEqual([0])
    expect(state('f32', { text: 'on', value: 2 })).toEqual([])
    // the variable holds bytes: a letter outside ASCII takes more than one
    expect(state('str', { text: 'żaba' })).toEqual([['text-too-long', 'text']])
  })

  it('gives each case of a switch its value: a number, its place without one, or a text for a text selector', () => {
    const selectors = { number: { type: 'f32' as const, count: 1 }, text: { type: 'str' as const, count: 8 } }
    const state = (selector: keyof typeof selectors, cases: readonly (number | string | null)[]) => {
      const result = engine.compile({
        variables: [{ id: 'v1', kind: 'value', name: 'mode', ...selectors[selector] }],
        blocks: [newBlock('b1', 'switch', { inputs: [{ kind: 'variable', path: { root: 'v1', steps: [] } }], groups: { outputs: cases.length }, editor: { cases } })],
      })
      return result.ir ? [...result.ir.blocks[0]!.state] : result.diagnostics.map((d) => [d.code, d.where.pin?.index])
    }
    expect(state('number', [null, -2])).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0xfe, 0xff, 0xff, 0xff])
    expect(state('text', ['go', 7])).toEqual([1, 0, 0, 0, 0x67, 0x6f, 0, 0x37, 0])
    expect(state('number', [1, null, 1.5, 'on'])).toEqual([['case-twice', 1], ['case-not-integer', 2], ['case-not-number', 3]])
    expect(state('text', ['go', null, 'go'])).toEqual([['case-empty', 1], ['case-twice', 2]])
  })

  it('compares a selector known only at run time as a text once a case is one', () => {
    const kind = (cases: readonly (number | string)[]) => {
      const rx = newBlock('rx', 'mqtt_recv', { values: { channel: 16 } })
      const result = engine.compile({
        variables: [],
        blocks: [rx, newBlock('b1', 'switch', { inputs: [{ kind: 'output', block: 'rx', pin: 0, steps: [{ kind: 'name', name: 'mode' }] }], groups: { outputs: cases.length }, editor: { cases } })],
      })
      return result.ir?.blocks[result.ids.blocks.get('b1')!]!.state[0]
    }
    expect([kind([1, 2]), kind([1, 'on'])]).toEqual([0, 1])
  })

  it('shows a screen, or an element while the block is active or not', () => {
    const state = (variant: string | undefined, values: Record<string, number>) => {
      const result = engine.compile({ variables: [], blocks: [newBlock('b1', 'show_screen', { ...(variant ? { variant } : {}), values })] })
      return result.ir ? [...result.ir.blocks[0]!.state] : result.diagnostics.map((d) => [d.code, d.where.field])
    }
    expect(state(undefined, { screen: 3 })).toEqual([3, 0, 0, 0])
    expect(state('element_on', { element: 9 })).toEqual([9, 0, 1, 0])
    expect(state('element_off', { element: 9, screen: 3 })).toEqual([9, 0, 2, 0])
    expect(state('element_on', { screen: 3 })).toEqual([['field-missing', 'element']])
  })

  it('sends a message on each run, or on each change with the least time between two', () => {
    const variables = [{ id: 'v1', kind: 'value' as const, name: 'temp', type: 'f32' as const, count: 1 }]
    const inputs = [{ kind: 'variable' as const, path: { root: 'v1', steps: [] } }]
    const state = (type: string, variant: string | undefined, values: Record<string, number>) => {
      const result = engine.compile({ variables, blocks: [newBlock('b1', type, { ...(variant ? { variant } : {}), inputs, values })] })
      return [...result.ir!.blocks[0]!.state]
    }
    const rest = Array.from({ length: 16 }, () => 0)
    for (const type of ['mqtt_send', 'ble_send']) {
      expect(state(type, undefined, { channel: 16, gap: 9 })).toEqual([16, 0, 0, 0, 0, 0, 0, 0, ...rest])
      expect(state(type, 'change', { channel: 16 })).toEqual([16, 0, 1, 0, 100, 0, 0, 0, ...rest])
      expect(state(type, 'change', { channel: 16, gap: 1000 })).toEqual([16, 0, 1, 0, 0xe8, 3, 0, 0, ...rest])
    }
  })

  it('writes a text with its values into a text of its own or a text variable', () => {
    const variables = [
      { id: 'v1', kind: 'value' as const, name: 'temp', type: 'f32' as const, count: 1 },
      { id: 'v2', kind: 'value' as const, name: 'line', type: 'str' as const, count: 16 },
    ]
    const at = (root: string) => ({ kind: 'variable' as const, path: { root, steps: [] } })
    const text = (editor: unknown, patch: object = {}) => newBlock('b1', 'text', { inputs: [at('v1')], groups: { inputs: 1 }, editor, ...patch })
    const compile = (...blocks: ReturnType<typeof newBlock>[]) => engine.compile({ variables, blocks })
    const temp = { text: '{0} °C', slots: [{ decimals: 2 }] }

    const own = compile(text(temp))
    expect([...own.ir!.blocks[0]!.state]).toEqual([1, 5, 0, 0, 2, 0, 0xff, 0x20, 0xc2, 0xb0, 0x43])
    expect(own.ir!.objects[own.ids.outputs.get('b1')!.out[0]!]).toMatchObject({ type: 'str', count: 128 })
    const time = compile(text({ text: 'at {0}', slots: [{ format: 'time' }] }))
    expect([...time.ir!.blocks[0]!.state].slice(4, 6)).toEqual([1, 1])
    expect(compile(text(temp, { outputs: [{ path: { root: 'v2', steps: [] } }] })).ok).toBe(true)

    const codes = (result: ReturnType<typeof compile>) => result.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code)
    expect(codes(compile(text(temp, { outputs: [{ path: { root: 'v1', steps: [] } }] })))).toEqual(['output-not-a-text'])
    expect(codes(compile(text({ text: '' }, { inputs: [], groups: { inputs: 0 } })))).toEqual(['text-empty'])
    expect(codes(compile(text({ text: 'no value', slots: [{}] })))).toEqual(['text-slots'])
    expect(codes(compile(text({ text: `{0}${'x'.repeat(128)}`, slots: [{}] })))).toEqual(['text-too-long'])
    expect(codes(compile(text(temp, { inputs: [] })))).toEqual(['pin-unwired'])
  })

  it('takes the text of a block where a text is taken, not where a number is', () => {
    const made = newBlock('t1', 'text', { editor: { text: 'on', slots: [] } })
    const source = { kind: 'output' as const, block: 't1', pin: 0 }
    const errors = (type: string, patch: object) =>
      engine.compile({ variables: [], blocks: [made, newBlock('b1', type, { inputs: [source], ...patch })] }).diagnostics.filter((d) => d.severity === 'error').map((d) => d.code)
    expect(errors('on_change', {})).toEqual([])
    expect(errors('switch', { groups: { outputs: 1 }, editor: { cases: ['on'] } })).toEqual([])
    expect(errors('text', { groups: { inputs: 1 }, editor: { text: 'is {0}', slots: [{}] } })).toEqual([])
    expect(errors('threshold', { values: { on_at: 2, off_at: 1 } })).toEqual(['ERR_VM_ACCESSOR_TYPE_MISMATCH'])
  })

  it('keeps the preset of a timer its first input, and its reset the second', () => {
    const variables = [{ id: 'v1', kind: 'value' as const, name: 'stop', type: 'bool' as const, count: 1 }]
    const reset = { kind: 'variable' as const, path: { root: 'v1', steps: [] } }
    const block = engine.compile({ variables, blocks: [newBlock('b1', 'timer', { inputs: [null, reset], values: { pt: 500 } })] }).ir!.blocks[0]!
    expect([block.inputs.length, block.inputs[0], [...block.state].slice(8, 12)]).toEqual([2, 0xffff, [0xf4, 1, 0, 0]])
  })

  it('reports invalid project data as diagnostics without throwing', () => {
    const duplicateVars = engine.compile({
      variables: [
        { id: 'dup', kind: 'value', name: 'a', type: 'u32', count: 1 },
        { id: 'dup', kind: 'value', name: 'b', type: 'u32', count: 1 },
      ],
      blocks: [],
    })
    expect(duplicateVars.diagnostics.some((d) => d.severity === 'error')).toBe(true)

    const unknownBlock = engine.compile({
      variables: [],
      blocks: [newBlock('bad', 'does_not_exist')],
    })
    expect(unknownBlock.diagnostics.some((d) => d.severity === 'error')).toBe(true)
  })

  it('builds reset, exec and speed control frames', () => {
    const reset = engine.reset()
    expect(reset.op).toBe(engine.wire!.ops.reset)
    expect(reset.payload).toBeInstanceOf(Uint8Array)

    const exec = engine.exec('resume')
    expect(exec.op).toBe(engine.wire!.ops.exec)
    expect(exec.payload.length).toBeGreaterThan(0)

    const speed = engine.speed(2, 10)
    expect(speed.op).toBe(engine.wire!.ops.speed)
    expect(speed.payload.length).toBe(4)
  })
})
