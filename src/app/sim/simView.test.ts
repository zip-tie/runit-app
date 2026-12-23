import { describe, expect, it } from 'vitest'
import type { SimControl } from '@backend'
import { simGroups, simRaw, simText } from './simView'

const VOLTAGE: SimControl = { id: '21.voltage_1', device: 21, name: 'Voltage 1', kind: 'input', unit: 'V', scale: 1000, min: 0, max: 26000, value: 10000, driven: false }
const LEVEL: SimControl = { ...VOLTAGE, id: '0.level_4', device: 0, name: 'GPIO 4', kind: 'switch', unit: '', scale: 1, max: 1, value: 1 }

describe('the view of the simulated hardware', () => {
  it('shows a value in its unit', () => {
    expect([simText(VOLTAGE), simText({ ...VOLTAGE, value: 3304 }), simText({ ...VOLTAGE, unit: '', value: 4000 })]).toEqual(['10 V', '3.304 V', '4'])
  })

  it('shows a level of a pin and a switch of a device as words', () => {
    const loopback = { ...LEVEL, id: '30.loopback' }

    expect([simText(LEVEL), simText({ ...LEVEL, value: 0 }), simText(loopback), simText({ ...loopback, value: 0 })]).toEqual(['High', 'Low', 'On', 'Off'])
  })

  it('takes what is typed in whole steps, inside the range', () => {
    expect([simRaw(VOLTAGE, 10), simRaw(VOLTAGE, 1.2346), simRaw(VOLTAGE, 99)]).toEqual([10000, 1235, 26000])
  })

  it('has the controls in the order of the pins, the ones of no pin last', () => {
    const ids = ['0.fault', '0.level_10', '0.mV_7', '0.level_2']

    const [group] = simGroups(ids.map((id) => ({ ...LEVEL, id })), () => 'GPIO')

    expect(group!.controls.map((c) => c.id)).toEqual(['0.level_2', '0.mV_7', '0.level_10', '0.fault'])
  })

  it('groups the controls by device under the names of the project', () => {
    const nameOf = (device: number) => (device === 21 ? 'Battery monitor' : undefined)

    expect(simGroups([LEVEL, VOLTAGE], nameOf)).toEqual([
      { device: 0, name: 'Device 0', controls: [LEVEL] },
      { device: 21, name: 'Battery monitor', controls: [VOLTAGE] },
    ])
    expect(simGroups([LEVEL, VOLTAGE], nameOf, { device: 21 }).map((g) => g.device)).toEqual([21])
    expect(simGroups([LEVEL, VOLTAGE], nameOf, { device: 0, pin: 4 })).toHaveLength(1)
    expect(simGroups([LEVEL, VOLTAGE], nameOf, { device: 0, pin: 5 })).toEqual([])
  })
})
