import { describe, expect, it } from 'vitest'
import { lookChoices, shownAs, storedLabel } from './TemplateEditor'
import type { TextTemplate } from './screenBindings'

describe('what the project keeps of a label', () => {
  it('has the same list of slots on every render of a plain text, so the editor does not start over', () => {
    expect(storedLabel('Hello', undefined)).toEqual({ text: 'Hello', slots: [], mode: 'latest' })
    expect(storedLabel('Hello', undefined).slots).toBe(storedLabel('Hello again', undefined).slots)
  })

  it("is the template's text, slots and mode while it shows a value", () => {
    const template: TextTemplate = { text: '{0} V', slots: [{ source: { kind: 'variable', id: 'var1' } }], mode: 'every' }
    expect(storedLabel('Hello', template)).toEqual(template)
    expect(storedLabel('Hello', template).slots).toBe(template.slots)
  })
})

describe('how a value can be shown', () => {
  it('lists each way with an example, seconds as times and dates', () => {
    expect(lookChoices('i32').map(({ name, example }) => [name, example])).toEqual([
      ['Number', '21'], ['Time', '14:05:09'], ['Time, no seconds', '14:05'], ['Date', '29.12.2026'], ['Date and time', '29.12.2026 14:05'], ['Duration', '26:03:05'],
    ])
    expect(lookChoices('f32').slice(0, 3).map(({ name, example }) => [name, example])).toEqual([['Whole number', '21'], ['1 decimal', '21.5'], ['2 decimals', '21.46']])
  })

  it('is one way only for a text and a true / false value', () => {
    expect([lookChoices('str'), lookChoices('bool'), lookChoices(undefined)]).toEqual([[], [], []])
  })

  it('has a name of its own on the chip for each way', () => {
    for (const type of ['f32', 'i32'] as const) {
      const tokens = lookChoices(type).map(({ look }) => shownAs(look, type))
      expect(new Set(tokens).size).toBe(tokens.length)
    }
  })
})
