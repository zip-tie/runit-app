import { describe, expect, it } from 'vitest'
import { createEngine, newBlock } from '@engine'
import { formulaSources } from './blocks'
import { findNames, inputNames, maskNames, readShown, shownName, SLOT, typedStart, withoutMarks } from './formulaNames'

describe('the formula as it is typed', () => {
  const language = createEngine().expression('expr')!
  const names = (...labels: (string | undefined)[]) => inputNames(language, labels.length, (pin) => labels[pin])
  const read = (labels: (string | undefined)[], text: string, current = '') => readShown(language, names(...labels), text, current, 8)

  it('names an input by what it reads, whatever words that has', () => {
    const labels = ['MQTT receive.Message.temp', 'speed', 'speed limit.Result']
    expect(read(labels, 'MQTT receive.Message.temp > speed * 2 + speed limit.Result')).toBe('in0 > in1 * 2 + in2')
    // Another name that begins, ends or goes on like one is not that input.
    for (const other of ['speeds', 'my_speed', 'motor.speed', 'speed[1]', 'speed.x']) expect(read(labels, other)).toBe(other)
  })

  it('quotes a name that means something else in a formula, and tells two alike apart', () => {
    expect(['pi', 'in1', 'and', 'speed'].map((label) => shownName(language, label))).toEqual(['"pi"', '"in1"', '"and"', 'speed'])
    expect([...names('speed', undefined, 'speed')]).toEqual([[0, 'speed'], [2, 'speed#2']])
    expect(read(['pi', 'speed', 'speed'], '"pi" * pi + speed#2 - speed')).toBe('in0 * pi + in2 - in1')
  })

  it('reads ? as an input with no wire where a value goes, and as the operator after one', () => {
    expect(read([undefined], '? > 5', 'in0 > 5')).toBe('in0 > 5')
    expect(read([undefined, 'speed', undefined], '? ? speed : ?', 'in0 ? in1 : in2')).toBe('in0 ? in1 : in2')
    expect(read(['speed'], 'speed + ?', 'in0 + ')).toBe('in0 + in1')
    expect(read(['speed'], '(speed) ? 1 : 2')).toBe('(in0) ? 1 : 2')
    expect(read([undefined, undefined], '? + ?', 'in1 + in0')).toBe('in1 + in0')
    expect(read([undefined, undefined], `? + ${SLOT} ? 1 : ?`, 'in0 + s ? 1 : in1')).toBe(`in0 + ${SLOT} ? 1 : in1`)
  })

  const engine = createEngine()
  const project = {
    variables: [
      { id: 'v1', kind: 'value' as const, name: 'speed', type: 'f32' as const, count: 1 },
      { id: 'v2', kind: 'value' as const, name: 'gains', type: 'f32' as const, count: 3 },
    ],
    blocks: [newBlock('rx', 'mqtt_recv', { name: 'MQTT receive' }), newBlock('calc', 'expr', { name: 'Calc' }), newBlock('if', 'if')],
  }
  const sources = formulaSources({ catalog: engine.catalog, project }, 'if')
  const message = sources.find((s) => s.source.kind === 'output' && s.source.block === 'rx')!.label
  const found = (text: string) => findNames(language, sources, text).map((f) => [text.slice(f.from, f.to), f.source] as const)

  it('finds the field of a message typed by its name, with what it reads', () => {
    const field = (...names: string[]) => ({ kind: 'output', block: 'rx', pin: 0, steps: names.map((name) => ({ kind: 'name', name })) })
    expect(found(`${message}.start > 5`)).toEqual([[`${message}.start`, field('start')]])
    expect(found(`max(${message}.motor.speed, speed)`).map(([text]) => text)).toEqual([`${message}.motor.speed`, 'speed'])
    expect(found(`${message}["front left"] - 1`)).toEqual([[`${message}["front left"]`, field('front left')]])
    expect(found(message)).toEqual([[message, { kind: 'output', block: 'rx', pin: 0 }]])
  })

  it('finds variables, an element of a list and values of other blocks, and nothing a path does not lead to', () => {
    expect(found('gains[2] * Calc.Result').map(([text]) => text)).toEqual(['gains[2]', 'Calc.Result'])
    expect(found('gains[7] + speed.x + nothing.speed + in0 + If.Yes')).toEqual([])
    const text = `${message}.start > 5`
    const masked = maskNames(text, findNames(language, sources, text))
    expect(masked).toHaveLength(text.length)
    expect(language.tokenize(masked)).toMatchObject({ tokens: [{ kind: 'name' }, { kind: 'op' }, { kind: 'number' }] })
  })

  it('searches by the start of a name, its spaces included, and not by a field', () => {
    expect(typedStart('2 * MQTT rec', sources)).toBe('MQTT rec')
    expect(typedStart('2 * sp', sources)).toBe('sp')
    expect(typedStart(`${message}.sp`, sources)).toBe('')
  })

  it('takes a typed in1 for a name, never for the input of that number', () => {
    const typed = read(['a', 'b'], 'in1 + a')
    expect(language.tokenize(typed).tokens.filter((t) => t.kind === 'input').map((t) => t.text)).toEqual(['in0'])
    expect(withoutMarks(typed)).toBe('in1 + in0')
  })
})
