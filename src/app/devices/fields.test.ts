import { describe, expect, it } from 'vitest'
import { bundledServiceCatalog } from '@backend'
import type { FieldValues } from '@backend'
import { colorFields, joinColor, splitColor } from './colorParts'
import { forConfig, showValue } from './devices'
import { isMissing } from './fields'

const pixels = bundledServiceCatalog().devices.get('led_strip')!.commands.get('pixels')!.write!.args!.fields.find((f) => f.id === 'pixels')!
const color = colorFields(bundledServiceCatalog().devices.get('led_strip')!.commands.get('color')!.write!.args!.fields)!
const shown = (field: typeof pixels, value: unknown) => showValue(field, value, () => undefined, () => '')

describe('the colours of an LED strip', () => {
  it('asks for one colour at least before the command can go', () => {
    expect(isMissing(pixels, {})).toBe(true)
    expect(isMissing(pixels, { pixels: [] })).toBe(true)
    expect(isMissing(pixels, { pixels: [0, 1, 255] })).toBe(true)
    expect(isMissing(pixels, { pixels: [0, 1, 255, 0] })).toBe(false)
  })

  it('shows colours by name, or as #rrggbb, never as bytes', () => {
    expect(shown(pixels, [255, 255, 255, 0, 0, 1, 255, 20])).toBe('White, #0001ff + white 20')
    expect(shown(pixels, [])).toBe('none')
  })

  it('sets red, green and blue together from the dial, and makes one colour of them', () => {
    expect(splitColor(color, 0xff8001)).toEqual({ red: 255, green: 128, blue: 1 })
    expect(joinColor(color, (f) => ({ red: 255, green: 128, blue: 1 })[f.id])).toBe(0xff8001)
    expect(joinColor(color, (f) => f.default)).toBe(0xffffff)
  })

  it('has a white only on a strip with a white LED', () => {
    const type = bundledServiceCatalog().devices.get('led_strip')!
    const white = type.commands.get('color')!.write!.args!.fields.find((f) => f.id === 'white')!
    expect(([{ type: 2 }, { type: 0 }, {}] as FieldValues[]).map((config) => forConfig(white.configWhen, { type, config }))).toEqual([true, false, false])
    expect(forConfig(white.configWhen, undefined)).toBe(true)
  })
})
