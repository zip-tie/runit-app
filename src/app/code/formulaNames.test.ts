import { describe, expect, it } from 'vitest'
import { createEngine } from '@engine'
import { inputNames, readShown, shownName, SLOT, withoutMarks } from './formulaNames'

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

  it('takes a typed in1 for a name, never for the input of that number', () => {
    const typed = read(['a', 'b'], 'in1 + a')
    expect(language.tokenize(typed).tokens.filter((t) => t.kind === 'input').map((t) => t.text)).toEqual(['in0'])
    expect(withoutMarks(typed)).toBe('in1 + in0')
  })
})
