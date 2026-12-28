import { describe, expect, it } from 'vitest'
import { deviceProblems } from '../devices/devices'
import type { BoardPart, ProjectDevice } from '../project/projectFile'
import { autoConnected, missingWires } from './auto'
import type { AutoWired } from './auto'
import { placesOf } from './placement'
import { EMPTY_WIRING, withModel } from './projectWiring'
import { supplyOf, withVoltage } from './supply'
import { BOARD_PART, connected, fed, intakeOf } from './wiring'
import { catalog, gives, link, pinOf, role, seen, servo, withDevices } from '../../test/wiringScene'

const KINDS = ['pcb', 'devkit', 'esp32_devkit', 'wrover_kit']
const strip = (config: ProjectDevice['config'] = {}): ProjectDevice => ({ id: 21, type: 'led_strip', name: 'Strip', config })
const meter = (id = 22, config: ProjectDevice['config'] = {}): ProjectDevice => ({ id, type: 'ina3221', name: `Meter ${id}`, config })
const expander = (config: ProjectDevice['config'] = {}): ProjectDevice => ({ id: 23, type: 'pca9685', name: 'PWM', config })
const screen = (config: ProjectDevice['config'] = {}): ProjectDevice => ({ id: 24, type: 'spi_lcd', name: 'Screen', config })
const motor = (id: number): ProjectDevice => ({ id, type: 'dc_motor', name: `Motor ${id}`, config: {} })

const auto = (kind: string, part: BoardPart, only?: string): AutoWired => { const { ctx, parts, wires } = seen(kind, part); return autoConnected(part, { ctx, parts }, placesOf(parts, wires, []), only) }
/** Where each pin of a device went: `label` to `label`. */
const wiresOf = (kind: string, part: BoardPart, device: number): Record<string, string> => Object.fromEntries(seen(kind, part).wires.filter((w) => w.from.part === `d${device}`).map((w) => [w.from.label, w.to.label]))
const errors = (kind: string, part: BoardPart): string[] => { const { ctx, parts, wires } = seen(kind, part); return [...deviceProblems(part, catalog, ctx.board), ...supplyOf(ctx, part, parts, wires, 'run').hints.filter((h) => h.severity === 'error').map((h) => h.text)] }

describe('auto connect', () => {
  it('wires a small project whole on every devkit, with no mistake', () => {
    for (const kind of KINDS.filter((k) => k !== 'pcb')) {
      // The WROVER-KIT has a screen of its own, and too few free pins for another.
      const screens = kind === 'wrover_kit' ? [] : [screen()]
      const done = auto(kind, withDevices(servo(), strip({ count: 8 }), meter(), ...screens))
      expect(done.left, kind).toEqual([])
      expect(done.wired, kind).toEqual(['Arm', 'Strip', 'Meter 22', ...screens.map((s) => s.name)])
      expect(errors(kind, done.part), kind).toEqual([])
      const { ctx, parts, wires, cables } = { cables: [], ...seen(kind, done.part) }
      expect(parts.flatMap((p) => missingWires({ ctx, parts, wires, cables }, p)), kind).toEqual([])
      expect([wiresOf(kind, done.part, 20).VCC, wiresOf(kind, done.part, 21)['5V'], wiresOf(kind, done.part, 22).VS], kind).toEqual(['5V', '5V', '3V3'])
    }
  })

  it('takes no pin of the WROVER-KIT that goes to the crystal of the board', () => {
    const servos = Array.from({ length: 12 }, (_, i) => ({ ...servo(), id: 20 + i, name: `S${i}` }))
    const used = auto('wrover_kit', withDevices(...servos)).part.devices.flatMap((d) => (d.config?.pwm_pin ? [(d.config.pwm_pin as { pin: number }).pin] : []))
    expect(used.length).toBeGreaterThan(3)
    expect(used.filter((pin) => pin === 32 || pin === 33)).toEqual([])
  })

  it('changes nothing that is set, and is done after one go', () => {
    const own = link('devkit', withDevices(servo(), strip()), (p) => pinOf(p, 'd20', role('use')), (p) => pinOf(p, BOARD_PART, gives(0, 17)))
    const done = auto('devkit', own)
    expect(done.part.devices[0]).toBe(own.devices[0])
    expect(auto('devkit', done.part)).toEqual({ part: done.part, wired: [], turnedOn: [], left: [] })
  })

  it('wires only the part asked for', () => {
    const done = auto('devkit', withDevices(servo(), strip()), 'd21')
    expect(done.wired).toEqual(['Strip'])
    expect(wiresOf('devkit', done.part, 20)).toEqual({})
  })

  it('takes no pin of an ESP32 that is an input only', () => {
    const { ctx, parts, wires } = seen('esp32_devkit', withDevices(...Array.from({ length: 24 }, (_, i) => ({ ...servo(), id: 20 + i, name: `S${i}` }))))
    const part = withDevices(...ctx.devices.filter((d) => !d.system).map((d) => ({ ...servo(), id: d.id, name: d.name })))
    const done = autoConnected(part, { ctx, parts }, placesOf(parts, wires, []))
    const used = done.part.devices.flatMap((d) => { const pin = d.config?.pwm_pin as { pin: number } | undefined; return pin ? [pin.pin] : [] })
    expect(used.length).toBeGreaterThan(10)
    expect(used.filter((pin) => pin >= 34)).toEqual([])
    expect(done.left).toContain('S23: no free pin for PWM pin.')
  })

  it('turns on a bus where the board has none, and another for a second chip with the same address', () => {
    const done = auto('esp32_devkit', withDevices(meter(22), meter(25), meter(26)))
    expect(done.turnedOn).toHaveLength(2)
    const buses = done.part.devices.filter((d) => d.type === 'esp32_i2c')
    expect(new Set(buses.map((b) => b.config?.port)).size).toBe(2)
    expect(done.part.devices.slice(0, 2).map((d) => d.config?.i2c_bus)).toEqual(buses.map((b) => b.id))
    expect(done.left).toEqual([expect.stringMatching(/^Meter 26: it has the address of Meter 2[25]\.$/)])
    // One that is on already, but has no pins yet, gets them.
    const bare = auto('esp32_devkit', withDevices(meter(), { id: 30, type: 'esp32_i2c', name: 'Mine', config: { port: 1 } }))
    expect(bare).toMatchObject({ turnedOn: [], left: [] })
    expect(bare.part.devices[0]!.config).toMatchObject({ i2c_bus: 30 })
    expect(bare.part.devices[1]!.config).toMatchObject({ port: 1, sda: { device: 0 }, scl: { device: 0 } })
  })

  it('takes the bus of the user\'s devices first', () => {
    expect(auto('devkit', withDevices(meter())).part.devices[0]!.config).toMatchObject({ i2c_bus: 2 })
    expect(auto('pcb', withDevices(meter())).part.devices[0]!.config).toMatchObject({ i2c_bus: 15 })
  })

  it('plugs a servo where its supply is, and asks for that supply', () => {
    const done = auto('pcb', withDevices(servo()))
    expect(seen('pcb', done.part).wires.map((w) => [w.kind, w.implied])).toEqual([['signal', undefined], ['ground', true], ['supply', true]])
    const both = auto('devkit', withDevices(servo(), expander()), 'd20')
    expect(both.part.devices[0]!.config).toMatchObject({ pwm_pin: { device: 23 } })
    expect(wiresOf('devkit', both.part, 23)).toMatchObject({ 'V+': '5V', VDD: '3V3' })
    expect(errors('devkit', both.part)).toEqual([])
  })

  it('keeps off a rail that is set too high, and leaves the voltage of one to the user', () => {
    const high: BoardPart = { ...withDevices(servo()), boardDefaults: [{ device: 10, steps: withVoltage([], catalog, 10, 12000) }] }
    const done = auto('pcb', high)
    const { ctx, parts, wires } = seen('pcb', done.part)
    expect(supplyOf(ctx, done.part, parts, wires, 'run').hints.filter((h) => h.severity !== 'info')).toMatchObject([{ severity: 'warning', offer: { regulator: { id: 11 }, mV: 5000 } }])
    expect(done.part.boardDefaults).toBe(high.boardDefaults)
  })

  it('puts each motor on an output of its own, until there are none', () => {
    const done = auto('pcb', withDevices(...[20, 21, 22, 23, 24].map(motor)))
    const outputs = done.part.devices.filter((d) => d.config?.bridge !== undefined).map((d) => `${d.config!.bridge}.${d.config!.channel}`)
    expect(new Set(outputs).size).toBe(4)
    expect(done.left).toEqual(['Motor 24: no free motor output.'])
    expect(auto('devkit', withDevices(motor(20))).left).toEqual(['Motor 20: no free motor output.'])
  })

  it('leaves a supply that would be overloaded, and says so', () => {
    const { left, part } = auto('devkit', { ...withDevices(servo()), wiring: withModel(EMPTY_WIRING, { device: 20, run_mA: 4000 }) })
    expect(left).toEqual([expect.stringMatching(/^Arm: VCC is left free, else 5V is overloaded: 4 A of 1.5 A/)])
    expect(wiresOf('devkit', part, 20).VCC).toBeUndefined()
  })

  it('takes the board\'s input for a part only once it is known what comes in', () => {
    const own = withDevices(servo({ pwm_pin: { device: 0, pin: 17 } }))
    const set: BoardPart = { ...own, boardDefaults: [10, 11].map((device) => ({ device, steps: withVoltage([], catalog, device, 12000) })) }
    expect(auto('pcb', set).left).toHaveLength(1)
    const { parts } = seen('pcb', set)
    const inlet = pinOf(parts, BOARD_PART, (p) => p.role.kind === 'inlet' && intakeOf(p)?.usb === undefined)
    const powered = auto('pcb', fed(set, parts, inlet, { kind: 'supply', mV: 5500, mA: 5000 }))
    expect(powered.left).toEqual([])
    expect(wiresOf('pcb', powered.part, 20).VCC).toBe('Input')
  })

  it('gives a device plugged into a connector of a wrong voltage its supply from elsewhere', () => {
    const { ctx, parts } = seen('pcb', withDevices(strip()))
    const at = pinOf(parts, BOARD_PART, (p) => p.role.kind === 'pin' && p.role.at.device === 0 && p.role.at.pin === 18)
    const plugged = connected(withDevices(strip()), ctx, parts, pinOf(parts, 'd21', role('use')), at)
    expect(wiresOf('pcb', plugged, 21)).toEqual({ 'Data pin': at.label })
    const done = auto('pcb', plugged)
    expect(done.left).toEqual([])
    expect(seen('pcb', done.part).wires.find((w) => w.kind === 'supply')!.to.role).toMatchObject({ kind: 'source' })
    expect(errors('pcb', done.part)).toEqual([])
  })
})
