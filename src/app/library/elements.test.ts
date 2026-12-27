import { describe, expect, it } from 'vitest'
import { bundledServiceCatalog, getRuntimeBundle } from '@backend'
import { connectionOf, elementIndex, libraryElements, supplyOf } from './elements'
import { search } from './search'

const elements = libraryElements(bundledServiceCatalog(), getRuntimeBundle(), 'esp32s3')
const index = elementIndex(elements)
const first = (query: string) => search(index, query).items[0]?.id

describe('the elements of the library', () => {
  it('are the parts a user can add, of the firmware and of packages, no controller of the chip', () => {
    const ids = elements.map((e) => e.id)
    expect(ids).toEqual(expect.arrayContaining(['servo', 'dc_motor', 'ina3221', 'bme280', 'ds18b20']))
    expect(ids.filter((id) => /gpio|i2c|uart|spi$|testdev/.test(id))).toEqual([])
    expect(elements.find((e) => e.id === 'servo')!.pack).toBeUndefined()
    expect(elements.find((e) => e.id === 'bme280')).toMatchObject({ pack: { name: 'runit/bme280' }, category: 'sensor' })
  })

  it.each([
    ['how warm is the water', 'ds18b20'], ['ina 3221', 'ina3221'], ['humidty', 'dht22'], ['distance', 'hcsr04'], ['weather', 'bme280'], ['servo', 'servo'], ['screen', 'spi_lcd'],
  ])('are found by "%s"', (query, id) => {
    expect(search(index, query).items.slice(0, 3).map((e) => e.id)).toContain(id)
  })

  it('come with the name before the rest', () => {
    expect(first('bme')).toBe('bme280')
  })

  it('say what they are connected to and the supply they take', () => {
    const of = (id: string) => elements.find((e) => e.id === id)!
    expect(['ina3221', 'spi_lcd', 'ds18b20', 'dc_motor'].map((id) => connectionOf(of(id)))).toEqual(['I2C', 'SPI', 'Pins', 'Bridge'])
    expect(supplyOf(of('bme280'))).toMatch(/^\d\.\d to \d\.\d V$/)
    expect(supplyOf({ type: { ...of('servo').type, powerPins: [] } })).toBeUndefined()
  })
})
