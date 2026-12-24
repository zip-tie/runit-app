import { describe, expect, it } from 'vitest'
import { isRefusedNumberText, numberRangeText, parseNumberText, takesNumberText } from './numberText'

describe('the text of a number field', () => {
  it('is a number only once it is whole', () => {
    expect(['', '-', '12.', 'x', '1.5'].map((t) => parseNumberText(t, true))).toEqual([NaN, NaN, NaN, NaN, 1.5])
    expect(parseNumberText(' 1,5 ')).toBe(1.5)
  })

  it('is taken only in the range', () => {
    const range = { min: 1, max: 60, integer: true }
    expect(['0', '1', '60', '61', '1.5'].map((t) => takesNumberText(t, range))).toEqual([false, true, true, false, false])
  })

  it('is refused, and so shown red, when the field would drop it; an empty box is not', () => {
    const range = { min: 10, max: 60 }
    expect(['', '5', '61', '-', '30'].map((t) => isRefusedNumberText(t, range))).toEqual([false, true, true, true, false])
  })

  it('says what is taken', () => {
    expect(numberRangeText({ min: 1, max: 60, integer: true })).toBe('A whole number from 1 to 60')
    expect(numberRangeText({ min: 0 })).toBe('A number, 0 or more')
    expect(numberRangeText({})).toBe('A number')
  })
})
