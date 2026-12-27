import { describe, expect, it } from 'vitest'
import { createEngine, newBlock, type BlockInstance, type Project } from '@engine'
import { chipLabel, connect, connectWithFlow, copyBlocks, disconnect, fits, headline, headlineText, keepFlow, markStands, newBlockId, pinsOf, sentBy, settingOnPin, sourceLabel, templateOf, templateText, textSources, wiresOf, withField, withGroupCount, withKind, withStartFormula, withTemplate } from './blocks'
import type { BlockContext } from './blocks'
import { pinViews } from './canvas/layout'

describe('blocks helpers', () => {
  const engine = createEngine()

  it('picks lowest free block id and truncates long chip labels', () => {
    expect(newBlockId([newBlock('expr1', 'expr'), newBlock('expr3', 'expr')], 'expr')).toBe('expr2')
    // A screen still shows what the removed expr2 gave.
    const named = (id: string) => id === 'expr2'
    expect(newBlockId([newBlock('expr1', 'expr')], 'expr', named)).toBe('expr3')
    expect(copyBlocks([newBlock('expr1', 'expr')], [newBlock('expr1', 'expr')], named).added.map((b) => b.id)).toEqual(['expr3'])
    expect(chipLabel('short')).toBe('short')
    expect(chipLabel('motor.front.left.temperature', 16)).toBe('…temperature')
    expect(chipLabel('very_long_single_identifier', 10)).toBe('…dentifier')
  })

  it('leaves out an input that the device has no use for, unless something is wired to it', () => {
    const inputs = (rgbw: boolean, wired: boolean) => {
      const source = { kind: 'variable' as const, path: { root: 'v', steps: [] } }
      const block = newBlock('b1', 'led_strip', { variant: 'color', device: 9, inputs: wired ? [null, null, null, source] : [] })
      const ctx = { catalog: engine.catalog, project: { variables: [], blocks: [block] }, forDevice: () => rgbw } as unknown as BlockContext
      return pinViews(ctx, block).inputs.map((p) => p.title)
    }
    expect(inputs(false, false)).toEqual(['Red', 'Green', 'Blue'])
    expect(inputs(true, false)).toEqual(['Red', 'Green', 'Blue', 'White'])
    expect(inputs(false, true)).toEqual(['Red', 'Green', 'Blue', 'White'])
  })

  it('says a channel of a device by its name', () => {
    const block = newBlock('b1', 'sensor', { variant: 'value', device: 9, values: { channel: 1 } })
    const ctx = { catalog: engine.catalog, project: { variables: [], blocks: [block] }, deviceName: () => 'Climate', channelName: (_: number, channel: number) => ['Temperature', 'Humidity'][channel] } as unknown as BlockContext
    expect(headlineText(headline(ctx, block))).toContain('Humidity of Climate')
  })

  it('calls the count of LEDs All until one is set', () => {
    const shown = (values: Record<string, number>) => {
      const block = newBlock('b1', 'led_colors', { device: 9, values })
      return settingOnPin({ catalog: engine.catalog, project: { variables: [], blocks: [block] } } as unknown as BlockContext, block, 5)
    }
    expect([shown({}), shown({ count: 0 }), shown({ count: 12 })]).toEqual(['All', 'All', '12'])
  })

  it('connects inputs, deduplicates enables, guards outputs, disconnects and lists wires', () => {
    const b1 = newBlock('b1', 'expr')
    const varSrc = { kind: 'variable' as const, path: { root: 'v1', steps: [] } }
    const outSrc = { kind: 'output' as const, block: 'p1', pin: 0 }

    const withIn = connect(b1, { block: 'b1', side: 'in', index: 1 }, varSrc)
    expect(withIn.inputs).toEqual([null, varSrc])

    const withEn1 = connect(withIn, { block: 'b1', side: 'en' }, outSrc)
    const withEn2 = connect(withEn1, { block: 'b1', side: 'en' }, outSrc)
    expect(withEn2.enables).toEqual([outSrc])

    // Output pins only accept variable targets
    expect(connect(withEn2, { block: 'b1', side: 'out', index: 0 }, outSrc)).toBe(withEn2)
    const withOut = connect(withEn2, { block: 'b1', side: 'out', index: 0 }, varSrc)
    expect(withOut.outputs).toEqual([{ path: varSrc.path }])

    expect(wiresOf([newBlock('p1', 'expr'), withOut])).toEqual([
      { from: { block: 'p1', pin: 0 }, to: { block: 'b1', side: 'en', index: 0 } },
    ])

    expect(disconnect(withOut, { block: 'b1', side: 'in', index: 1 }).inputs).toEqual([null, null])
    expect(disconnect(withOut, { block: 'b1', side: 'en', index: 0 }).enables).toEqual([])
    expect(disconnect(withOut, { block: 'b1', side: 'out', index: 0 }).outputs).toEqual([null])
  })

  it('drops what is selected on the canvas once it is gone', () => {
    const reader = connect(newBlock('b1', 'expr'), { block: 'b1', side: 'en' }, { kind: 'eno', block: 'p1' })
    const blocks = [newBlock('p1', 'expr'), reader]
    const wire = { kind: 'wire', wire: wiresOf(blocks)[0]! } as const
    const chip = { kind: 'chip', target: { block: 'b1', side: 'en', index: 0 } } as const
    expect([markStands(wire, blocks, []), markStands(chip, blocks, []), markStands({ kind: 'free', id: 'c1' }, blocks, [{ id: 'c1' }])]).toEqual([true, true, true])
    const undone = [blocks[0]!, newBlock('b1', 'expr')]
    expect([markStands(wire, undone, []), markStands(chip, undone, []), markStands({ kind: 'free', id: 'c1' }, undone, [])]).toEqual([false, false, false])
  })

  it('auto-wires eno in connectWithFlow() except on self-loops, cycles or non-zero idle mode', () => {
    const producer = newBlock('p1', 'expr')
    const consumer = newBlock('c1', 'expr')
    const flowed = connectWithFlow(engine.catalog, [producer, consumer], consumer, { block: 'c1', side: 'in', index: 0 }, { kind: 'output', block: 'p1', pin: 0 })
    expect(flowed.enables).toEqual([{ kind: 'eno', block: 'p1' }])

    // Feedback cycle: producer already reads consumer
    const cyclicProducer = newBlock('p1', 'expr', { inputs: [{ kind: 'output', block: 'c1', pin: 0 }] })
    expect(connectWithFlow(engine.catalog, [cyclicProducer, consumer], consumer, { block: 'c1', side: 'in', index: 0 }, { kind: 'output', block: 'p1', pin: 0 }).enables).toEqual([])

    // Off when disabled is the default of an LED strip: a producer that gives nothing for a pass must not turn it dark
    const strip = newBlock('c1', 'led_strip', { variant: 'color' })
    expect(connectWithFlow(engine.catalog, [producer, strip], strip, { block: 'c1', side: 'in', index: 0 }, { kind: 'output', block: 'p1', pin: 0 }).enables).toEqual([])

    // Non-zero idle mode (e.g. brake/coast on disable)
    const idleConsumer = newBlock('c1', 'dc_motor', { values: { idle: 1 } })
    expect(connectWithFlow(engine.catalog, [producer, idleConsumer], idleConsumer, { block: 'c1', side: 'in', index: 0 }, { kind: 'output', block: 'p1', pin: 0 }).enables).toEqual([])
  })

  it('formats source labels for variables, outputs, eno and variable-backed outputs', () => {
    const project: Project = {
      variables: [{ id: 'v1', kind: 'value', name: 'speed', type: 'f32', count: 1 }],
      blocks: [
        newBlock('e1', 'expr', { name: 'Calc' }),
        newBlock('e2', 'expr', { name: 'Backed', outputs: [{ path: { root: 'v1', steps: [] } }] }),
      ],
    }
    const ctx = { catalog: engine.catalog, project }
    expect(sourceLabel(ctx, { kind: 'variable', path: { root: 'v1', steps: [] } })).toBe('speed')
    expect(sourceLabel(ctx, { kind: 'output', block: 'e1', pin: 0 })).toBe('Calc.Result')
    expect(sourceLabel(ctx, { kind: 'eno', block: 'e1' })).toBe('Calc.When done')
    expect(sourceLabel(ctx, { kind: 'output', block: 'e2', pin: 0 })).toBe('speed')
  })

  it('words the constant of Set as the text it writes into a text variable, else as its number', () => {
    const block = (root: string) => newBlock('s1', 'set', { inputs: [null, { kind: 'variable', path: { root, steps: [] } }], values: { value: 3, text: 'on' } })
    const words = (root: string) => {
      const variables = [{ id: 'v1', kind: 'value' as const, name: 'mode', type: 'str' as const, count: 8 }, { id: 'v2', kind: 'value' as const, name: 'speed', type: 'f32' as const, count: 1 }]
      const ctx = { catalog: engine.catalog, project: { variables, blocks: [block(root)] } } as unknown as BlockContext
      return [headlineText(headline(ctx, block(root))), settingOnPin(ctx, block(root), 0)]
    }
    expect([words('v1'), words('v2')]).toEqual([['mode = "on"', '"on"'], ['speed = 3', '3']])
  })

  it('calls the cases of a switch by their values, and gives a new one the next free number', () => {
    const type = engine.catalog.get('switch')!
    const named = (block: BlockInstance) => pinsOf(engine.catalog, block)!.outputs.map((p) => p.pin.alias)
    const block = newBlock('s1', 'switch', { groups: { outputs: 3 }, editor: { cases: [5, 4, null] } })
    expect(named(block)).toEqual(['Case 5', 'Case 4', 'Case 2'])
    const grown = withGroupCount(type, { ...block, groups: { outputs: 2 } }, 'outputs', 4)
    expect(named(grown)).toEqual(['Case 5', 'Case 4', 'Case 6', 'Case 7'])
    expect(named(withGroupCount(type, newBlock('s1', 'switch'), 'outputs', 2))).toEqual(['Case 0', 'Case 1'])
    expect(named({ ...block, editor: { cases: ['on', 'a very long text of a case', null] } })).toEqual(['Case "on"', 'Case "a very long tex…"', 'Case 2'])
  })

  it('keeps the wires of a core block set to another kind, and drops those of a device operation', () => {
    const source = { kind: 'variable' as const, path: { root: 'v1', steps: [] } }
    const wired = (type: string, variant: string) =>
      withKind(engine.catalog.get(type)!, newBlock('b1', type, { inputs: [source], enables: [source], values: { channel: 16 } }), variant)
    expect(wired('mqtt_send', 'change')).toMatchObject({ variant: 'change', inputs: [source], enables: [source], values: { channel: 16 } })
    expect(wired('io', 'write')).toMatchObject({ variant: 'write', inputs: [], enables: [source], values: {} })
  })

  it('keeps the values of a text its inputs, in the order the text shows them', () => {
    const type = engine.catalog.get('text')!
    const at = (root: string) => ({ kind: 'variable' as const, path: { root, steps: [] } })
    const start = withStartFormula(type, newBlock('b1', 'text'), undefined)
    expect([start.editor, start.groups, start.inputs]).toEqual([{ text: '{0}', slots: [{}] }, { inputs: 1 }, [null]])

    const written = withTemplate(start, { text: '{1} of {0}', slots: [{ source: at('a'), decimals: 0 }, { source: at('b'), format: 'time' }, { source: at('gone') }] })
    expect(written).toMatchObject({ editor: { text: '{0} of {1}', slots: [{ format: 'time' }, { decimals: 0 }] }, groups: { inputs: 2 }, inputs: [at('b'), at('a')] })
    expect(templateOf(written).slots.map((s) => s.source)).toEqual([at('b'), at('a')])

    const more = withGroupCount(type, written, 'inputs', 3)
    expect([more.editor, templateOf(more).slots[2]]).toEqual([{ text: '{0} of {1} {2}', slots: [{ format: 'time' }, { decimals: 0 }, {}] }, { source: null }])
    const less = withGroupCount(type, more, 'inputs', 1)
    expect([less.editor, less.inputs]).toEqual([{ text: '{0} of  ', slots: [{ format: 'time' }] }, [at('b')]])
  })

  it('names what a text reads, offers what it can, and runs it after the block that sends a value', () => {
    const variables = [
      { id: 'v1', kind: 'value' as const, name: 'temp', type: 'f32' as const, count: 1 },
      { id: 'v2', kind: 'value' as const, name: 'list', type: 'u8' as const, count: 2 },
      { id: 'v3', kind: 'value' as const, name: 'mode', type: 'str' as const, count: 8 },
    ]
    const text = newBlock('b1', 'text', { editor: { text: 'T {0} {1}', slots: [{}, {}] }, groups: { inputs: 2 }, inputs: [{ kind: 'variable', path: { root: 'v1', steps: [] } }, null] })
    const ctx = { catalog: engine.catalog, project: { variables, blocks: [newBlock('c1', 'clock'), newBlock('t2', 'text', { name: 'Line' }), text] } }
    expect(templateText(ctx, text)).toBe('T {temp} {?}')
    const offered = Object.fromEntries(textSources(ctx, 'b1').map((s) => [s.label, s.type]))
    expect(offered).toMatchObject({ temp: 'f32', 'list[0]': 'u8', 'list[1]': 'u8', mode: 'str', 'Clock.Hour': 'i32', 'Clock.Time set': 'bool', 'Line.Text': 'str' })
    expect(Object.keys(offered)).not.toContain('list')

    const hour = { kind: 'output' as const, block: 'c1', pin: 2 }
    const next = withTemplate(text, { text: '{0}', slots: [{ source: hour }] })
    expect(keepFlow(engine.catalog, ctx.project.blocks, text, next)).toMatchObject({ inputs: [hour], enables: [{ kind: 'eno', block: 'c1' }] })
    expect(keepFlow(engine.catalog, ctx.project.blocks, next, next)).toBe(next)
  })

  it('leaves the reset of a timer and the parts of a clock off the canvas until they are wired', () => {
    const shown = (block: BlockInstance) => pinViews({ catalog: engine.catalog, project: { variables: [], blocks: [block] } } as unknown as BlockContext, block)
    // The timer's header has its preset.
    expect(shown(newBlock('t1', 'timer')).inputs).toEqual([])
    expect(shown(newBlock('t1', 'timer', { inputs: [null, { kind: 'eno', block: 'x' }] })).inputs.map((p) => p.title)).toEqual(['Reset'])
    expect(shown(newBlock('c1', 'clock')).outputs.map((p) => p.title)).toEqual(['Time', 'Uptime'])
  })

  it('offers a text variable where a text is taken only', () => {
    const variables = [{ id: 'v1', kind: 'value' as const, name: 'mode', type: 'str' as const, count: 8 }]
    const ctx = { catalog: engine.catalog, project: { variables, blocks: [] } }
    const source = { kind: 'variable' as const, path: { root: 'v1', steps: [] } }
    const takes = (type: string) => fits(pinsOf(engine.catalog, newBlock('b1', type, { groups: { inputs: 1 } }))!.inputs[0], 'in', sentBy(ctx, source), source)
    expect([takes('switch'), takes('set'), takes('text'), takes('expr')]).toEqual([true, true, true, false])
    const writes = (type: string) => fits(pinsOf(engine.catalog, newBlock('b1', type))!.outputs[0], 'out', sentBy(ctx, source), source)
    expect([writes('text'), writes('ramp')]).toEqual([true, false])
  })

  it('reads a field of a message: named after it, and a value for any pin once the field is chosen', () => {
    const variables = [{ id: 'v1', kind: 'reference' as const, name: 'last', target: null }]
    const rx = newBlock('rx', 'mqtt_recv', { name: 'Receive' })
    const plain = { catalog: engine.catalog, project: { variables, blocks: [rx] } }
    const whole = { kind: 'output' as const, block: 'rx', pin: 0 }
    const temp = withField(whole, [{ kind: 'name', name: 'temp' }])
    expect([sentBy(plain, whole), sentBy(plain, temp)]).toEqual(['pointer', 'number'])
    expect(sourceLabel(plain, temp)).toMatch(/^Receive\..+\.temp$/)
    expect(withField(temp, [])).toEqual(whole)
    const kept = { ...plain, project: { variables, blocks: [{ ...rx, outputs: [{ path: { root: 'v1', steps: [] } }] }] } }
    expect(sourceLabel(kept, temp)).toBe('last[0].temp')
  })
})
