import { describe, expect, it } from 'vitest'
import { bundledServiceCatalog, getRuntimeBundle, simDeviceType } from '@backend'
import type { SimControl, SimDeviceSpec } from '@backend'
import { noPictureText, simCategories, simDisplay, simPinControls, simRaw, simSections, simStep, simSummary, simText } from './simView'

const VOLTAGE: SimControl = { id: '21.voltage_1', device: 21, type: 0x44, name: 'Voltage 1', kind: 'input', unit: 'V', scale: 1000, min: 0, max: 26000, value: 10000, driven: false }
const CURRENT: SimControl = { ...VOLTAGE, id: '21.current_1', name: 'Current 1', unit: 'A', value: 500 }
const LEVEL: SimControl = { ...VOLTAGE, id: '0.level_4', device: 0, type: 0x40, name: 'GPIO 4', kind: 'switch', unit: '', scale: 1, max: 1, value: 1 }
const FAULT: SimControl = { ...LEVEL, id: '0.fault', name: 'Fault' }
const numbered = (control: SimControl, n: number, more: Partial<SimControl> = {}): SimControl => ({ ...control, id: control.id.replace(/\d+$/, String(n)), name: control.name.replace(/\d+$/, String(n)), ...more })

/** The sections as text: each title with the names in it. */
const shown = (controls: readonly SimControl[], spec?: SimDeviceSpec) => simSections(controls, spec).map((s) => [s.title, ...s.rows.map((r) => r.name)])

describe('a control of the simulated hardware', () => {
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

  it('has a step that fits its range, none finer than the board takes', () => {
    expect([simStep(VOLTAGE), simStep({ ...VOLTAGE, max: 3300 }), simStep({ ...VOLTAGE, max: 20 }), simStep(LEVEL)]).toEqual([0.1, 0.01, 0.001, 1])
  })
})

describe('the groups of a simulated device', () => {
  it('makes a group for each number of a title with {n}, under the names the descriptor gives', () => {
    const spec: SimDeviceSpec = { id: 'x', groups: [{ title: 'Channel {n}', controls: [{ key: 'voltage_{n}', label: 'Voltage' }, { key: 'current_{n}' }] }] }

    expect(shown([numbered(VOLTAGE, 10), numbered(VOLTAGE, 2), VOLTAGE, CURRENT], spec)).toEqual([['Channel 1', 'Voltage', 'Current 1'], ['Channel 2', 'Voltage'], ['Channel 10', 'Voltage']])
  })

  it('tells what the user sets from what another chip or the board drives', () => {
    const spec: SimDeviceSpec = { id: 'x', groups: [
      { title: 'Inputs', controls: [{ key: 'level_{n}', side: 'set' }] },
      { title: 'Driven', controls: [{ key: 'level_{n}', side: 'driven' }] },
      { title: 'Outputs', controls: [{ key: 'level_{n}', side: 'output' }] },
    ] }

    expect(shown([LEVEL, numbered(LEVEL, 5, { driven: true }), numbered(LEVEL, 6, { kind: 'output' })], spec)).toEqual([['Inputs', 'GPIO 4'], ['Driven', 'GPIO 5'], ['Outputs', 'GPIO 6']])
  })

  it('has the controls of no number first, then by number', () => {
    const spec: SimDeviceSpec = { id: 'x', groups: [{ title: 'All', controls: [{ key: 'level_{n}' }, { key: 'fault' }] }] }

    expect(shown([numbered(LEVEL, 10), numbered(LEVEL, 2), FAULT], spec)).toEqual([['All', 'Fault', 'GPIO 2', 'GPIO 10']])
  })

  it('leaves out an empty group, and hides nothing that no group names', () => {
    const spec: SimDeviceSpec = { id: 'x', groups: [{ title: 'Faults', controls: [{ key: 'fault' }] }, { title: 'Analog', controls: [{ key: 'mV_{n}' }] }] }

    expect(shown([FAULT, LEVEL], spec)).toEqual([['Faults', 'Fault'], ['Other', 'GPIO 4']])
    expect(shown([FAULT, LEVEL])).toEqual([['Controls', 'Fault', 'GPIO 4']])
  })

  it('has a slider only where the user sets the value', () => {
    const spec: SimDeviceSpec = { id: 'x', groups: [{ title: 'All', controls: [{ key: 'voltage_{n}', control: 'slider' }] }] }

    expect(simSections([VOLTAGE, numbered(VOLTAGE, 2, { driven: true })], spec)[0]!.rows.map((r) => r.slider)).toEqual([true, false])
  })

  it("has the project's word for a pin", () => {
    const spec: SimDeviceSpec = { id: 'x', groups: [{ title: 'All', controls: [{ key: 'fault' }, { key: 'level_{pin}' }, { key: 'current_{n}' }] }] }
    const current = { ...CURRENT, id: '0.current_4' }

    const [group] = simSections([LEVEL, FAULT, current], spec, (device, pin) => `pin ${pin} of ${device}`)

    expect(group!.rows.map((r) => r.about)).toEqual([undefined, 'pin 4 of 0', undefined])
  })
})

describe('the list of the simulated devices', () => {
  const typeOf = (typeId: number) => simDeviceType(typeId)

  it('has them by category under the names of the project, else of their type', () => {
    const list = simCategories([LEVEL, VOLTAGE, { ...FAULT, id: '9.fault', device: 9, type: 0xffff }], (device) => (device === 21 ? 'Battery monitor' : undefined), typeOf, (category) => category)

    expect(list.map(({ category, devices }) => [category, ...devices.map((d) => d.name)])).toEqual([
      ['io', simDeviceType(0x40).type!.label], ['other', 'Device 9'], ['power', 'Battery monitor']])
  })

  it('has the values the descriptor names beside a name, else how many controls there are', () => {
    const spec: SimDeviceSpec = { id: 'x', summary: ['voltage_{n}'], groups: [] }

    expect([simSummary([VOLTAGE, CURRENT, numbered(VOLTAGE, 2)], spec), simSummary([VOLTAGE, CURRENT], undefined), simSummary([FAULT], undefined)]).toEqual(['10 V · 10 V', '2 controls', '1 control'])
  })

  it('finds the controls of a pin, and takes no channel for one', () => {
    const spec: SimDeviceSpec = { id: 'x', groups: [{ title: 'All', controls: [{ key: 'level_{pin}' }, { key: 'current_{n}' }] }] }
    const all = [LEVEL, numbered(LEVEL, 5), { ...CURRENT, id: '0.current_4' }, FAULT]

    expect([simPinControls(all, spec, 4), simPinControls(all, spec, 7), simPinControls(all, undefined, 4)].map((own) => own.map((c) => c.id))).toEqual([['0.level_4'], [], []])
  })
})

describe('the descriptors of the simulation', () => {
  it('are each found by the number of their device type', () => {
    const catalog = bundledServiceCatalog()
    const specs = getRuntimeBundle().simulation.map((file) => file.json as SimDeviceSpec)

    expect(specs.length).toBeGreaterThan(0)
    for (const spec of specs) expect(simDeviceType(catalog.devices.get(spec.id)!.typeId!).spec, spec.id).toBe(spec)
  })
})

describe('the picture of a simulated display', () => {
  const PICTURE: SimControl = { ...VOLTAGE, id: '32.picture', device: 32, type: 0x50, name: 'Picture', kind: 'display', unit: '%', scale: 10, max: 1000, value: 250, width: 240, height: 320 }

  it('is found by its device, and is none of another one', () => {
    const controls = [VOLTAGE, PICTURE, { ...PICTURE, id: '33.picture', device: 33 }]

    expect([32, 33, 21].map((device) => simDisplay(controls, device)?.id)).toEqual(['32.picture', '33.picture', undefined])
  })

  it('says why there is none: no display on the board yet, or a simulation that sends no picture', () => {
    expect(noPictureText(false)).toContain('no display yet')
    expect(noPictureText(true)).toContain('run.py')
  })

  it('stands in the group its descriptor has', () => {
    const { type, spec } = simDeviceType(PICTURE.type)

    expect([type?.id, shown([PICTURE], spec)]).toEqual(['spi_lcd', [['Picture', 'Picture']]])
  })
})
