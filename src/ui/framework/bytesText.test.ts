import { describe, expect, it } from 'vitest'
import { parseBytesText, shownBytesText } from './bytesText'

describe('the hex byte field', () => {
  it('reads bytes parted by spaces or commas, and nothing while one is no byte', () => {
    expect(parseBytesText(' 0 1,ff  0x2A ')).toEqual([0, 1, 255, 42])
    expect(parseBytesText('')).toEqual([])
    expect(parseBytesText('00 1g')).toBeUndefined()
    expect(parseBytesText('100')).toBeUndefined()
  })

  it('keeps the text as typed until the value changes from elsewhere', () => {
    expect(shownBytesText([1, 255], undefined)).toBe('01 FF')
    expect(shownBytesText([1], { text: '1', value: [1] })).toBe('1')
    expect(shownBytesText([1], { text: '1 g', value: [1] })).toBe('1 g')
    expect(shownBytesText([], { text: '1', value: [1] })).toBe('')
    expect(shownBytesText([1, 2], { text: '1', value: [1] })).toBe('01 02')
  })
})
