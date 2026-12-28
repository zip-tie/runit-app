import { describe, expect, it } from 'vitest'
import guidesJson from '@generated/common/guides.json'
import { showsPart } from './guideDocument'
import { partPicture, partWithPins } from './partDrawing'

const marked = (svg: string) => [...svg.matchAll(/data-pin="([^"]*)"/g)].map(([, name]) => name)

describe('the drawing of a part in the library', () => {
  it('marks every pin by the name it has on the part', () => {
    const svg = partWithPins('ina3221')!

    expect(marked(svg)).toEqual(expect.arrayContaining(['VCC', 'GND', 'SCL', 'SDA', 'WRN', 'CRI', '1+', '1−']))
    // Channel 1 has its terminal and its pad: both light.
    expect(marked(svg).filter((name) => name === '1+')).toHaveLength(2)
  })

  it('is not there for a type nobody has drawn', () => {
    expect(partWithPins('no_such_part')).toBeUndefined()
    expect(partPicture('no_such_part')).toBeUndefined()
  })
})

describe('the guides of the device types', () => {
  it.each(Object.entries(guidesJson.guides).filter(([, guide]) => showsPart(guide)))('%s: its table names only pins that are on the drawing', (type, guide) => {
    const pins = marked(partWithPins(type)!)

    expect(marked(guide).flatMap((names) => names!.split(' ')).filter((name) => !pins.includes(name))).toEqual([])
  })
})
