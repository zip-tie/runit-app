import { describe, expect, it } from 'vitest'
import { DEVICE_STATE } from './catalog/layouts'
import { createEngine } from './create'
import type { PathStep } from './model/paths/paths'
import { newBlock } from './model/program/program'
import type { Source } from './model/program/program'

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

  it('gives a text of its own the room of the longest text its template can write', () => {
    const value = (id: string, type: 'bool' | 'u8' | 'u32' | 'i32' | 'f32' | 'str', count = 1) => ({ id, kind: 'value' as const, name: id, type, count })
    const variables = [
      value('on', 'bool'), value('byte', 'u8'), value('count', 'u32'), value('int', 'i32'), value('temp', 'f32'), value('name', 'str', 16), value('page', 'str', 200),
      { id: 'made', kind: 'folder' as const, name: 'made', children: [value('label', 'str', 4)], dynamic: true },
    ]
    const at = (root: string) => ({ kind: 'variable' as const, path: { root, steps: [] } })
    const from = (block: string, pin: number) => ({ kind: 'output' as const, block, pin })
    const room = (text: string, inputs: readonly (ReturnType<typeof at> | ReturnType<typeof from> | { kind: 'eno'; block: string })[] = [], look: object = {}) => {
      const block = newBlock('b1', 'text', { inputs, groups: { inputs: inputs.length }, editor: { text, slots: inputs.map(() => look) } })
      const others = [newBlock('clock', 'clock'), newBlock('other', 'text', { editor: { text: 'on', slots: [] } })]
      const result = engine.compile({ variables, blocks: [...others, block] })
      expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
      return result.ir!.objects[result.ids.outputs.get('b1')!.out[0]!]!.count
    }
    expect(room('żaba')).toBe(5)
    expect(['on', 'byte', 'count', 'int', 'temp', 'name'].map((id) => room('{0}', [at(id)]))).toEqual([2, 3, 10, 11, 42, 16])
    expect([0, 6].map((decimals) => room('{0}', [at('temp')], { decimals }))).toEqual([40, 47])
    expect(['time', 'duration'].map((format) => room('{0}', [at('int')], { format }))).toEqual([8, 19])
    expect(room('{0}, {1}', [at('on'), at('name')])).toBe(20)
    expect(room('{0}', [from('clock', 0)])).toBe(11)
    expect(room('{0}', [{ kind: 'eno', block: 'clock' }])).toBe(2)
    // Never more than the board writes, and all of that where the length is known only at run time.
    expect(room('{0}', [at('page')])).toBe(128)
    expect(room('{0}', [from('other', 0)])).toBe(128)
    expect(room('{0}', [at('label')])).toBe(128)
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

  it('gives an LED strip its colour as four numbers, and tells it to go dark when disabled', () => {
    const state = (values: Record<string, number>) => {
      const result = engine.compile({ variables: [], blocks: [newBlock('b1', 'led_strip', { variant: 'effect', device: 9, values })] })
      if (!result.ir) return result.diagnostics.map((d) => [d.code, d.where.field])
      const bytes = new DataView(result.ir.blocks[0]!.state.slice().buffer)
      return [bytes.getUint16(DEVICE_STATE.idleOp, true), ...[0, 1, 2, 3, 4, 5].map((i) => bytes.getInt32(DEVICE_STATE.k + 4 * i, true))]
    }
    expect(state({ effect: 2, speed_cpm: -60, red: 255, green: 128, blue: 0, white: 5 })).toEqual([0xff05, 2, -60, 255, 128, 0, 5])
    expect(state({ idle: 0 })).toEqual([0, 0, 30, 255, 255, 255, 0])
    expect(state({ red: 256 })).toEqual([['field-invalid', 'red']])
  })

  it('tells a motor and a servo what to do when their block is disabled', () => {
    const idle = (type: string, variant: string, values: Record<string, number> = {}) => {
      const { ir, diagnostics } = engine.compile({ variables: [], blocks: [newBlock('b1', type, { variant, device: 9, values })] })
      if (!ir) return diagnostics.map((d) => d.code)
      return new DataView(ir.blocks[0]!.state.slice().buffer).getUint16(DEVICE_STATE.idleOp, true)
    }
    const [stop, coast, release] = [0xff02, 0xff04, 0xff04]
    expect([idle('dc_motor', 'speed', { speed_x10: 40 }), idle('dc_motor', 'speed', { speed_x10: 40, idle: coast })]).toEqual([stop, coast])
    expect([idle('servo', 'position', { value_x10: 90 }), idle('servo', 'position', { value_x10: 90, idle: release })]).toEqual([0, release])
    // A Stop after Coast would brake: an action leaves the motor as it is unless the user says otherwise.
    expect([idle('dc_motor', 'coast'), idle('dc_motor', 'brake', { idle: coast })]).toEqual([0, coast])
    // The board refuses a reading with one.
    expect([idle('dc_motor', 'get_current'), idle('dc_motor', 'get_output', { idle: coast }), idle('hbridge', 'get_current', { channel: 0, idle: 0x0501 })]).toEqual([0, 0, 0])
  })

  it('takes only a whole array of numbers for the colours of the LEDs', () => {
    const value = (id: string, type: 'u8' | 'str', count: number) => ({ id, kind: 'value' as const, name: id, type, count })
    const variables = [value('red', 'u8', 4), value('one', 'u8', 1), value('text', 'str', 8), { id: 'folder', kind: 'folder' as const, name: 'folder', children: [value('r', 'u8', 1)] }]
    const errors = (source: Source) =>
      engine.compile({ variables, blocks: [newBlock('b0', 'led_strip', { variant: 'off', device: 9 }), newBlock('b1', 'led_colors', { device: 9, inputs: [source] })] })
        .diagnostics.filter((d) => d.severity === 'error').map((d) => d.code)
    const path = (root: string, steps: PathStep[] = []): Source => ({ kind: 'variable', path: { root, steps } })
    expect([errors(path('red')), errors(path('one'))]).toEqual([[], []])
    for (const source of [path('text'), path('folder'), path('red', [{ kind: 'index', index: 1 }]), { kind: 'eno', block: 'b0' } as const]) {
      expect(errors(source)).toEqual(['needs-array'])
    }
  })

  it('gives a device block without operations its device and its own fields', () => {
    const variables = [{ id: 'r', kind: 'value' as const, name: 'red', type: 'u8' as const, count: 4 }]
    const compiled = (device: number | null) => {
      const result = engine.compile({
        variables,
        blocks: [newBlock('b1', 'led_colors', { device, values: { first: 3, count: 2 }, inputs: [{ kind: 'variable', path: { root: 'r', steps: [] } }] })],
      })
      return result.ir ? [...result.ir.blocks[0]!.state] : result.diagnostics.map((d) => d.code)
    }
    expect(compiled(9)).toEqual([9, 0, 3, 0, 2, 0, 5, 0xff, ...Array<number>(20).fill(0)])
    expect(compiled(null)).toEqual(['device-missing'])
  })

  it('keeps the preset of a timer its first input, and its reset the second', () => {
    const variables = [{ id: 'v1', kind: 'value' as const, name: 'stop', type: 'bool' as const, count: 1 }]
    const reset = { kind: 'variable' as const, path: { root: 'v1', steps: [] } }
    const block = engine.compile({ variables, blocks: [newBlock('b1', 'timer', { inputs: [null, reset], values: { pt: 500 } })] }).ir!.blocks[0]!
    expect([block.inputs.length, block.inputs[0], [...block.state].slice(4, 8), block.state.length]).toEqual([2, 0xffff, [0xf4, 1, 0, 0], 16])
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
