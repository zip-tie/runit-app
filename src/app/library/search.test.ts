import { describe, expect, it } from 'vitest'
import { marked, search, searchIndex, wordsOf } from './search'

const ITEMS = [
  { name: 'INA3221 power monitor', tags: 'i2c current voltage', about: 'Voltage and current of three supplies' },
  { name: 'DS18B20 temperature sensors', tags: '1-wire waterproof probe', about: 'Up to eight thermometers on a single wire' },
  { name: 'BME280 climate sensor', tags: 'i2c temperature humidity pressure', about: 'Temperature, humidity and air pressure of a room' },
  { name: 'AP33772S USB-C PD sink', tags: 'usb-c charger voltage', about: 'A USB-C charger as your supply' },
  { name: 'Servo', tags: 'pwm motion', about: 'Holds an angle' },
]
const index = searchIndex(ITEMS, (i) => [{ text: i.name, weight: 10 }, { text: i.tags, weight: 5 }, { text: i.about, weight: 2 }])
const names = (query: string) => search(index, query).items.map((i) => i.name.split(' ')[0])

describe('search', () => {
  it('goes through several indexes as through one', () => {
    const fields = (i: (typeof ITEMS)[number]) => [{ text: i.name, weight: 10 }, { text: i.tags, weight: 5 }, { text: i.about, weight: 2 }]
    const parts = [searchIndex(ITEMS.slice(0, 2), fields), searchIndex(ITEMS.slice(2), fields)]
    for (const query of ['', 'voltage', 'i2c temperature', 'tempreature', 'how warm is the water', 'zzz']) expect(search(parts, query)).toEqual(search(index, query))
  })

  it('gives everything for nothing', () => {
    expect(names('')).toHaveLength(ITEMS.length)
    expect(names('  ')).toHaveLength(ITEMS.length)
  })

  it('puts a name before a tag', () => {
    expect(names('temperature')).toEqual(['DS18B20', 'BME280'])
  })

  it('leaves out what only mentions the word beside something that is about it', () => {
    const two = searchIndex([{ name: 'Fan', about: 'Cools by the temperature' }, { name: 'Temperature probe', about: '' }], (i) => [{ text: i.name, weight: 10 }, { text: i.about, weight: 2 }])
    expect(search(two, 'temperature').items.map((i) => i.name)).toEqual(['Temperature probe'])
    expect(search(two, 'cools').items.map((i) => i.name)).toEqual(['Fan'])
  })

  it('needs every word, in any field and order', () => {
    expect(names('i2c voltage')).toEqual(['INA3221'])
    expect(names('voltage i2c')).toEqual(['INA3221'])
    expect(names('i2c servo')).toEqual([])
  })

  it('finds a word by its start, its middle and with a mistake', () => {
    expect(names('ina')).toEqual(['INA3221'])
    expect(names('3221')).toEqual(['INA3221'])
    expect(names('temprature')).toEqual(['DS18B20', 'BME280'])
    expect(names('humdi')).toEqual(['BME280'])
    expect(names('serov')).toEqual(['Servo'])
  })

  it('forgives no mistake in a short word', () => {
    expect(names('inb')).toEqual([])
  })

  it('understands a question', () => {
    expect(names('how warm is it')).toEqual(['DS18B20', 'BME280'])
    expect(names('how warm is the water')).toEqual(['DS18B20']) // waterproof
    expect(names('usbc')).toEqual(['AP33772S'])
    expect(names('USB C')).toEqual(['AP33772S'])
  })

  it('finds nothing where nothing fits', () => {
    expect(names('xylophone')).toEqual([])
  })
})

describe('wordsOf', () => {
  it('takes a word with a dash apart and together', () => {
    expect(wordsOf('USB-C, 1-Wire!')).toEqual(['usb-c', 'usbc', 'usb', 'c', '1-wire', '1wire', '1', 'wire'])
  })
})

describe('marked', () => {
  it('marks where the words are', () => {
    expect(marked('Temperature of a room', ['temp', 'room'])).toEqual([
      { text: 'Temp', hit: true }, { text: 'erature of a ', hit: false }, { text: 'room', hit: true },
    ])
    expect(marked('Servo', [])).toEqual([{ text: 'Servo', hit: false }])
  })
})
