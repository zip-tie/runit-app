import { describe, expect, it } from 'vitest'
import { lightBytes, lightColors } from './colorList'

describe('a list of colours', () => {
  it('takes red, green, blue and white of each light, in that order', () => {
    const colors = [{ color: 0x0102ff, white: 0 }, { color: 0xff8000, white: 255 }]

    expect(lightBytes(colors)).toEqual([1, 2, 255, 0, 255, 128, 0, 255])
    expect(lightColors(lightBytes(colors))).toEqual(colors)
  })

  it('leaves out bytes that make no whole colour', () => {
    expect(lightColors([0, 1, 255])).toEqual([])
    expect(lightColors([0, 1, 255, 0, 9])).toEqual([{ color: 0x0001ff, white: 0 }])
  })
})
