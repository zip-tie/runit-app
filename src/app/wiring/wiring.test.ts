import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { renumberDevice } from '../devices/devices'
import { emptyPart, parseProject, serializeProject, emptyProject } from '../project/projectFile'
import type { BoardPart, ProjectDevice, Step } from '../project/projectFile'
import { bundledPartFiles, bundledParts, looksAs, partLibrary, partSize, readPart } from './partLibrary'
import FIGURES from './feeds.json'
import { givesOf, lipoCell, offersOf, supplyFor, underLoad } from './feeds'
import { drawOf, motionAt, usualWork } from './loads'
import { PIECES } from './pieces'
import { EMPTY_WIRING, withModel } from './projectWiring'
import { withSet } from './auto'
import { placesOf } from './placement'
import type { PowerFeed } from './projectWiring'
import { loadOf, supplyOf, withAskedOfChip, withAskedOfManager, withLimit, withVoltage } from './supply'
import { suits } from './voltage'
import { BOARD_PART, cablesOf, connected, disconnected, fed, feedFits, pinFit, unplugged } from './wiring'
import type { CanvasPin } from './wiring'
import guide from './parts/README.md?raw'
import { catalog, gives, link, pinOf, role, seen, servo, withDevices } from '../../test/wiringScene'

describe('the bundled parts', () => {
  it('are all readable', () => {
    expect(partLibrary(bundledPartFiles()).problems).toEqual([])
  })

  it('name only pins their board has, inside its outline', () => {
    for (const [kind, def] of bundledParts().boards) {
      const { parts } = seen(kind, emptyPart())
      const board = parts[0]!
      expect(board.def, kind).toBe(def)
      const refs = def.connectors.flatMap((c) => c.pins)
      board.pins.forEach((pin, i) => {
        if (!refs[i]!.startsWith('nc.')) expect(pin.role.kind, `${kind} ${refs[i]}`).not.toBe('none')
        expect(pin.x >= 0 && pin.x <= board.w && pin.y >= 0 && pin.y <= board.h, `${kind} ${refs[i]} is off the board`).toBe(true)
      })
    }
  })

  it('name only settings their device type has, and models by fields it has', () => {
    for (const [type, def] of bundledParts().devices) {
      const fields = catalog.device(type).config!.fields.map((f) => f.id)
      const { parts } = seen('devkit', withDevices({ id: 20, type, name: 'x' }))
      const refs = def.connectors.flatMap((c) => c.pins)
      expect(refs.filter((ref, i) => parts[1]!.pins[i]!.role.kind === 'none' && !ref.startsWith('nc.')), type).toEqual([])
      for (const field of [def.repeat?.field, ...def.needs, ...def.models.flatMap((m) => (m.load.kind === 'leds' ? [m.load.per, m.load.pct] : []))]) if (field) expect(fields, `${type} ${field}`).toContain(field)
    }
  })

  it('refuses a file that runs or loads something, and one with no board or device', () => {
    const { json } = bundledPartFiles().find((f) => f.source.includes('servo'))!
    expect(readPart(json).ok).toBe(true)
    expect(readPart({ ...(json as object), drawing: ['<image href="x"/>'] })).toEqual({ ok: false, error: 'its drawing has <image>' })
    expect(readPart({ ...(json as object), drawing: ['<rect onload="x"/>'] })).toMatchObject({ ok: false })
    expect(readPart({ ...(json as object), drawing: [{ is: 'lamp', at: [[0, 0]] }] })).toEqual({ ok: false, error: 'its drawing has a piece the app does not know: lamp' })
    expect(readPart({ ...(json as object), drawing: [{ is: 'chip', text: '<b>', at: [[0, 0]] }] })).toEqual({ ok: false, error: 'its drawing has a chip whose text is not readable' })
    expect(readPart({ ...(json as object), device: undefined })).toMatchObject({ ok: false })
  })

  it('are written as the template of the guide', () => {
    const template = /```json\r?\n([\s\S]*?)```/.exec(guide)![1]!
    expect(readPart(JSON.parse(template))).toMatchObject({ ok: true, part: { device: 'servo', connectors: [{ id: 'lead' }] } })
  })

  it('are drawn in colours the style sheet has, every piece in the guide', () => {
    const styles = readFileSync(fileURLToPath(new URL('./Wiring.css', import.meta.url)), 'utf8')
    const { boards, devices } = bundledParts()
    const drawings = [...boards.values(), ...devices.values()].flatMap((d) => [d.svg, d.repeat?.svg ?? '', ...[...d.looks.values()].map((l) => l.svg)])
    const used = new Set(drawings.join('').match(/part-[a-z-]+/g))
    expect([...used].filter((name) => !styles.includes(`.${name}`))).toEqual([])
    expect(Object.keys(PIECES).filter((name) => !guide.includes(`\`${name}\``))).toEqual([])
  })

  it('look like the model they are, with the same pins', () => {
    const def = bundledParts().devices.get('servo')!
    const big = looksAs(def, def.models.find((m) => m.id === 'mg996r'))
    expect(big.size.w).toBeGreaterThan(def.size.w)
    expect(looksAs(def, def.models[0])).toBe(def)
    const json = bundledPartFiles().find((f) => f.source.includes('servo'))!.json as { looks: { big: object } }
    expect(readPart({ ...json, looks: { big: { ...json.looks.big, connectors: [] } } })).toEqual({ ok: false, error: 'its look big has other pins than the part' })
    const part = { ...withDevices(servo()), wiring: withModel(EMPTY_WIRING, { device: 20, model: 'mg996r' }) }
    expect(seen('pcb', part).parts[1]!.w).toBe(big.size.w)
  })

  it('draws every LED of a strip, a long one in more and longer rows', () => {
    const strip = bundledParts().devices.get('led_strip')!
    const { width } = strip.repeat!
    expect(partSize(strip, { count: 3 })).toEqual({ w: strip.size.w + 3 * width, h: strip.size.h, pieces: 3, row: 5 })
    for (const count of [21, 60, 300]) {
      const { w, h, pieces, row } = partSize(strip, { count })
      expect(pieces).toBe(count)
      expect(h).toBe(strip.size.h * Math.ceil(count / row))
      expect(w / h, `${count} LEDs`).toBeGreaterThan(1.5)
      expect(w / h, `${count} LEDs`).toBeLessThan(3)
    }
  })
})

describe('the wires', () => {
  it('draws the signal wire from the config, and the supply with the servo header', () => {
    const { wires } = seen('pcb', withDevices(servo({ pwm_pin: { device: 3, pin: 0 } })))
    expect(wires.map((w) => [w.kind, w.implied === true, w.to.connector])).toEqual([['signal', false, 'pwm7'], ['ground', true, 'pwm7'], ['supply', true, 'pwm7']])
    expect(wires[2]!.to.role).toEqual({ kind: 'source', supply: 'rail_a' })
  })

  it('sets the config by a wire, and takes it off again', () => {
    const wired = link('devkit', withDevices(servo()), (p) => pinOf(p, BOARD_PART, gives(0, 17)), (p) => pinOf(p, 'd20', role('use')))
    expect(wired.devices[0]!.config).toEqual({ pwm_pin: { device: 0, pin: 17 } })
    const { parts, wires } = seen('devkit', wired)
    expect(disconnected(wired, parts, wires.find((w) => w.kind === 'signal')!).devices[0]!.config).toEqual({})
  })

  it('keeps a supply wire in the project, one source for many devices', () => {
    let part = withDevices(servo(), { ...servo(), id: 21, name: 'Hand' })
    for (const key of ['d20', 'd21']) part = link('devkit', part, (p) => pinOf(p, key, role('load')), (p) => pinOf(p, BOARD_PART, (pin) => pin.label === '5V'))
    expect(part.wiring!.supply.map((w) => [w.device, w.to.pin])).toEqual([[20, 'j1.20'], [21, 'j1.20']])
    expect(seen('devkit', part).wires.filter((w) => w.kind === 'supply')).toHaveLength(2)
  })

  it('says why a pin does not fit', () => {
    const part = withDevices(servo({ pwm_pin: { device: 0, pin: 17 } }), { ...servo(), id: 21, name: 'Hand' })
    const { ctx, parts } = seen('devkit', part)
    const signal = pinOf(parts, 'd21', role('use'))
    const why = (pin: CanvasPin) => { const fit = pinFit(ctx, parts, signal, pin); return fit.ok ? undefined : fit.why }
    expect(why(pinOf(parts, BOARD_PART, gives(0, 18)))).toBeUndefined()
    expect(why(pinOf(parts, BOARD_PART, gives(0, 17)))).toBe('Arm uses this pin already.')
    expect(why(pinOf(parts, BOARD_PART, gives(0, 0)))).toBe('The board keeps this pin for itself.')
    expect(why(pinOf(parts, BOARD_PART, role('ground')))).toBe('These two pins do not go together.')
    expect(connected(part, ctx, parts, signal, pinOf(parts, BOARD_PART, gives(0, 17)))).toBe(part)
  })

  it('connects a bus by either of its lines', () => {
    const chip: ProjectDevice = { id: 20, type: 'pca9685', name: 'PWM', config: { i2c_addr: 0x41 } }
    const part = link('pcb', withDevices(chip), (p) => pinOf(p, 'd20', (pin) => pin.label === 'SCL'), (p) => pinOf(p, BOARD_PART, gives(0, 41)))
    expect(part.devices[0]!.config).toMatchObject({ i2c_bus: 15 })
    const bus = seen('pcb', part).wires.filter((w) => w.kind === 'bus')
    expect(bus.map((w) => w.to.label)).toEqual(['SCL', 'SDA'])
    const { ctx, parts } = seen('pcb', part)
    expect(pinFit(ctx, parts, pinOf(parts, 'd20', (pin) => pin.label === 'SCL'), pinOf(parts, BOARD_PART, gives(0, 40))).ok).toBe(false)
  })

  it('puts a motor on the bridge its output is of', () => {
    const part = link('pcb', withDevices({ id: 20, type: 'dc_motor', name: 'Track', config: {} }), (p) => pinOf(p, 'd20', role('motor')), (p) => pinOf(p, BOARD_PART, (pin) => pin.role.kind === 'output' && pin.role.device === 6 && pin.role.out === 2))
    expect(part.devices[0]!.config).toMatchObject({ bridge: 6, channel: 1 })
    expect(seen('pcb', part).wires.map((w) => w.to.label)).toEqual(['OUT3', 'OUT4'])
    const { ctx, parts } = seen('pcb', part)
    const fit = pinFit(ctx, parts, pinOf(parts, 'd20', role('motor')), pinOf(parts, BOARD_PART, (pin) => pin.label === 'OUT2'))
    expect(fit.ok ? '' : fit.why).toContain('M+ goes on the first output of a pair')
  })

  it('tells of a pin that is on no connector', () => {
    const { wires, loose } = seen('pcb', withDevices(servo({ pwm_pin: { device: 1, pin: 20 } })))
    expect(wires).toEqual([])
    expect(loose.map((l) => l.at)).toEqual([{ device: 1, pin: 20 }])
  })
})

describe('a set', () => {
  const signal = (parts: Parameters<typeof pinOf>[0]) => pinOf(parts, 'd20', role('use'))
  const wired = (kind: string, part: BoardPart, device: number, pin: number): BoardPart => {
    const { ctx, parts, wires } = seen(kind, part)
    const to = pinOf(parts, BOARD_PART, gives(device, pin))
    return withSet(connected(part, ctx, parts, signal(parts), to), { ctx, parts }, placesOf(parts, wires, []), signal(parts), to)
  }

  it('wires the supply a device takes and its ground with its signal', () => {
    const { wires } = seen('devkit', wired('devkit', withDevices(servo()), 0, 17))
    expect(Object.fromEntries(wires.map((w) => [w.kind, w.to.label]))).toEqual({ ground: 'GND', supply: '5V', signal: 'IO17' })
  })

  it('keeps the supply the user wired', () => {
    const own = link('devkit', withDevices(servo()), (p) => pinOf(p, 'd20', role('ground')), (p) => pinOf(p, BOARD_PART, (pin) => pin.role.kind === 'ground' && pin.connector === 'j3'))
    expect(wired('devkit', own, 0, 17).wiring!.supply.find((w) => w.pin === 'lead.0')).toEqual(own.wiring!.supply[0])
  })

  it('takes a long row of pins for no plug: a device on it is wired pin by pin', () => {
    const bare = withDevices(servo({ pwm_pin: { device: 0, pin: 27 } }))
    expect(seen('wrover_kit', bare).wires.map((w) => w.kind)).toEqual(['signal'])
  })

  it('adds nothing where the connector gives all, wherever the device was before', () => {
    const plugged = wired('pcb', withDevices(servo()), 3, 3)
    expect(plugged.wiring).toBeUndefined()
    expect(seen('pcb', wired('pcb', plugged, 3, 5)).wires.map((w) => w.to.connector)).toEqual(['pwm2', 'pwm2', 'pwm2'])
  })

  it('knows that the servo headers of the runIT PCB run against the channels: the header marked 0 is channel 7', () => {
    const headers = Array.from({ length: 8 }, (_, pin) => seen('pcb', withDevices(servo({ pwm_pin: { device: 3, pin } }))).wires[0]!.to.connector)
    expect(headers).toEqual(['pwm7', 'pwm6', 'pwm5', 'pwm4', 'pwm3', 'pwm2', 'pwm1', 'pwm0'])
  })
})

describe('the supply', () => {
  const plugged = withDevices(servo({ pwm_pin: { device: 3, pin: 0 } }))
  const supply = (kind: string, part: BoardPart, activity: 'idle' | 'run' | 'peak' = 'run') => { const { ctx, parts, wires } = seen(kind, part); return supplyOf(ctx, part, parts, wires, activity) }

  it('offers the voltage a rail needs, and is content once it is set', () => {
    const [hint] = supply('pcb', plugged).hints
    expect(hint).toMatchObject({ severity: 'warning', offer: { mV: 5000, range: { min: 4800, max: 6000 } } })
    const set: BoardPart = { ...plugged, boardDefaults: [{ device: 10, steps: withVoltage([], catalog, 10, hint!.offer!.mV) }] }
    expect(supply('pcb', set)).toMatchObject({ nets: [{ name: 'REG2', set_mV: 5000, mV: 5000, mA: 250 }], hints: [{ severity: 'info', text: 'Nothing feeds the board yet.' }] })
  })

  it('finds a voltage that is too high for a part', () => {
    const set: BoardPart = { ...plugged, boardDefaults: [{ device: 10, steps: withVoltage([], catalog, 10, 12000) }] }
    expect(supply('pcb', set).hints[0]).toMatchObject({ severity: 'error', text: 'REG2 gives 12 V: too much for Arm (6 V).' })
  })

  it('lets the voltage fall when the loads draw more than the source gives', () => {
    let part: BoardPart = withDevices(servo())
    part = link('devkit', part, (p) => pinOf(p, 'd20', role('load')), (p) => pinOf(p, BOARD_PART, (pin) => pin.label === '5V'))
    part = { ...part, wiring: withModel(part.wiring!, { device: 20, model: 'mg996r' }) }
    expect(supply('devkit', part).nets[0]).toMatchObject({ mA: 900, mV: 5000, limit_mA: 1500 })
    const peak = supply('devkit', part, 'peak')
    // 2.5 A at 6 V is 2.08 A at 5 V.
    expect(peak.nets[0]!.mA).toBeCloseTo(2083.3, 1)
    expect(peak.nets[0]!.mV).toBe(3600)
    expect(peak.hints[0]!.text).toBe('5V is overloaded: 2.08 A of 1.5 A, it falls to about 3.6 V.')
  })

  it('offers a terminal no fixed supply of a wrong voltage', () => {
    const part = withDevices({ id: 20, type: 'led_strip', name: 'Strip', config: {} })
    const { parts } = seen('devkit', part)
    const at = (label: string) => suits([], parts, pinOf(parts, 'd20', role('load')), pinOf(parts, BOARD_PART, (p) => p.label === label))
    expect([at('5V'), at('3V3'), at('GND')]).toEqual([true, false, true])
    // A rail is set for what is on it.
    const rails = seen('pcb', part).parts
    expect(suits([], rails, pinOf(rails, BOARD_PART, (p) => p.label === 'REG2'), pinOf(rails, 'd20', role('load')))).toBe(true)
  })

  it('takes the current of a strip by its LEDs and its brightness', () => {
    const part = link('devkit', withDevices({ id: 20, type: 'led_strip', name: 'Strip', config: { count: 100, max_pct: 50 } }), (p) => pinOf(p, 'd20', role('load')), (p) => pinOf(p, BOARD_PART, (pin) => pin.label === '5V'))
    expect(supply('devkit', part, 'peak').nets[0]!.mA).toBe(100 * (1 + 52.5 / 2))
  })

  it('follows a supply through the devices that hand it on, and asks only for what is taken there', () => {
    const devices: ProjectDevice[] = [servo({ pwm_pin: { device: 21, pin: 3 } }), { id: 21, type: 'pca9685', name: 'PWM', config: {} }, { id: 22, type: 'ina3221', name: 'Meter', config: {} }]
    const texts = (part: BoardPart) => supply('devkit', part).hints.map((h) => h.text).join(' ')
    const plain = withDevices(...devices)
    // The servo is plugged into channel 3, so its supply is the expander's own terminal.
    expect(seen('devkit', plain).wires.filter((w) => w.from.part === 'd20').map((w) => [w.kind, w.to.connector, w.implied])).toEqual([['signal', 'ch3', undefined], ['ground', 'ch3', true], ['supply', 'ch3', true]])
    expect(supply('devkit', plain).nets).toEqual([])
    expect(texts(plain)).toMatch(/PWM: .*V\+/)
    expect(texts(plain)).not.toMatch(/1\+/)
    const wire = (part: BoardPart, a: (pin: CanvasPin) => boolean, from: string, b: (pin: CanvasPin) => boolean, to: string) => link('devkit', part, (p) => pinOf(p, from, a), (p) => pinOf(p, to, b))
    const metered = wire(plain, (p) => p.label === 'V+' && p.role.kind === 'load', 'd21', (p) => p.connector === 'ch1' && p.role.kind === 'source', 'd22')
    expect(texts(metered)).toMatch(/Meter: .*1\+/)
    const fed = wire(metered, (p) => p.connector === 'ch1' && p.role.kind === 'load', 'd22', (p) => p.label === '5V', BOARD_PART)
    expect(supply('devkit', fed).nets).toMatchObject([{ id: '5V', mV: 5000, mA: 250, loads: [{ device: { id: 20 } }] }])
    expect(texts(fed)).not.toMatch(/V\+|1\+/)
  })
})

describe('what feeds the project', () => {
  type Feed = Omit<PowerFeed, 'to'>
  const plug = (kind: string, part: BoardPart, is: (pin: CanvasPin) => boolean, feed: Feed, on = BOARD_PART): BoardPart => { const { parts } = seen(kind, part); return fed(part, parts, pinOf(parts, on, is), feed) }
  const supply = (kind: string, part: BoardPart, activity: 'idle' | 'run' | 'peak' = 'run') => { const { ctx, parts, wires } = seen(kind, part); return supplyOf(ctx, part, parts, wires, activity) }
  const texts = (kind: string, part: BoardPart) => supply(kind, part).hints.map((h) => h.text)
  const xt60 = (p: CanvasPin) => p.connector === 'xt60' && p.role.kind === 'inlet'
  const socket = (p: CanvasPin) => p.connector === 'usb' && p.role.kind === 'inlet'
  const step = (device: number, contract: string, command: string, args: Record<string, number>): { device: number; steps: Step[] } => ({ device, steps: [{ kind: 'device', device, contract, command, args }] })
  const track: ProjectDevice = { id: 20, type: 'dc_motor', name: 'Track', config: { bridge: 5, channel: 0 } }

  it('follows the firmware\'s curve of a LiPo cell', () => {
    expect([0, 50, 97.5, 100, 130].map(lipoCell)).toEqual([3270, 3840, 4175, 4200, 4200])
  })

  it('gives less the more is taken, never more than half of its voltage lets through', () => {
    const battery = givesOf({ to: { pin: '' }, kind: 'battery' })
    expect(battery).toMatchObject({ mV: 12600, limit_mA: 55000, mAh: 2200 })
    const { mV, mA } = underLoad(battery, 100_000)
    expect((mV * mA) / 1000).toBeCloseTo(100_000, 3)
    expect(mV).toBeCloseTo(12600 - (mA * battery.mohm) / 1000, 6)
    expect(underLoad(battery, 1e9).mV).toBe(6300)
    expect(underLoad({ mV: 5000, mohm: 0, limit_mA: 1 }, 10_000)).toEqual({ mV: 5000, mA: 2000 })
  })

  it('takes the highest profile of a charger up to what is asked, and 5 V before that', () => {
    const at = (asked?: number, charger = 'pd50') => givesOf({ to: { pin: '' }, kind: 'usb', charger }, asked)
    expect([at(), at(12000), at(Infinity)].map((g) => [g.mV, g.limit_mA])).toEqual([[5000, 3000], [9000, 3000], [20000, 2500]])
    expect(at(20000, '5v').mV).toBe(5000)
  })

  it('goes where its plug fits', () => {
    const { parts } = seen('pcb', emptyPart())
    const fits = (kind: PowerFeed['kind']) => [...new Set(parts[0]!.pins.filter((p) => feedFits(p, kind)).map((p) => p.connector))].sort()
    expect(fits('battery')).toEqual(['input', 'xt60'])
    expect(fits('usb')).toEqual(['usb'])
    expect(seen('devkit', emptyPart()).parts[0]!.pins.filter((p) => feedFits(p, 'supply')).map((p) => p.label)).toEqual(['5V'])
  })

  it('has its minus on the ground beside it, one cable on a pin, and is unplugged again', () => {
    let part = plug('pcb', emptyPart(), xt60, { kind: 'battery' })
    part = plug('pcb', part, xt60, { kind: 'battery', cells: 4 })
    const cables = cablesOf(seen('pcb', part).parts, part.wiring!.feeds)
    expect(cables.map((c) => [c.feed.cells, c.pin.label, c.ground?.label])).toEqual([[4, 'V+', 'GND']])
    expect(unplugged(part, cables[0]!).wiring!.feeds).toEqual([])
  })

  it('gives the board its voltage, falls with the load and lasts as long as what is in it', () => {
    const moving = plug('pcb', { ...withDevices(track), boardDefaults: [step(7, 'POWER_SUPPLY', 'SOURCE', { source: 1 })] }, xt60, { kind: 'battery' })
    const { nets, hints } = supply('pcb', moving)
    const [battery, driver] = nets
    expect(driver).toMatchObject({ name: 'Motor driver 1', set_mV: 12600 })
    expect(battery!.mA).toBeGreaterThan(driver!.mA)
    expect(battery!.mV).toBeLessThan(12600)
    expect(battery!.lasts_min).toBeCloseTo((2200 / battery!.mA) * 60, 6)
    expect(hints).toEqual([])
  })

  it('feeds the motors from the rail their mux is set to, and tells when it is set to none', () => {
    const on = (source: number) => supply('pcb', plug('pcb', { ...withDevices(track), boardDefaults: [step(7, 'POWER_SUPPLY', 'SOURCE', { source }), { device: 11, steps: withVoltage([], catalog, 11, 6000) }] }, xt60, { kind: 'battery' }))
    expect(on(2).nets.map((n) => [n.name, n.set_mV])).toEqual([['LiPo 3S', 12600], ['Motor driver 1', 6000], ['REG1', 6000]])
    // The rail's line goes on through the driver to the motor.
    const [, driver, rail] = on(2).nets
    expect(driver!.wires.length).toBeGreaterThan(0)
    expect(rail!.wires).toEqual(driver!.wires)
    expect(on(0).hints.map((h) => h.text)).toEqual(['Motor driver 1 has no source chosen: its motors stand still.'])
  })

  it('finds one that is too high, too low or too weak for the board', () => {
    expect(texts('pcb', plug('pcb', emptyPart(), xt60, { kind: 'battery', cells: 6 }))).toEqual(['LiPo 6S gives 25.2 V: too much for the board (20 V).'])
    expect(texts('pcb', plug('pcb', emptyPart(), xt60, { kind: 'battery', cells: 1 }))[0]).toMatch(/^LiPo 1S gives 4\.\d+ V: too little for the board \(5 V\)\.$/)
    expect(texts('devkit', plug('devkit', emptyPart(), (p) => p.label === '5V', { kind: 'supply', mV: 5000, mA: 50 }))[0]).toMatch(/^Supply is overloaded: 100 mA of 50 mA/)
  })

  it('takes the USB cable first where the board has a switch, and refuses two where it has none', () => {
    const both = plug('pcb', plug('pcb', emptyPart(), xt60, { kind: 'battery' }), socket, { kind: 'usb' })
    expect(supply('pcb', both).nets.map((n) => n.mA > 0)).toEqual([false, true])
    expect(texts('pcb', both)).toEqual([])
    expect(texts('devkit', plug('devkit', plug('devkit', emptyPart(), socket, { kind: 'usb' }), (p) => p.label === '5V', { kind: 'supply', mV: 5000 }))).toEqual(['Feed this board from one side only: nothing on it keeps two apart.'])
  })

  it('counts what a converter of the board gives as power with its losses, what comes through a linear one as current', () => {
    const bme = { id: 20, type: 'bme280', name: 'Climate', config: {} }
    const extra = (kind: string, feed: { kind: 'supply'; mV: number }, at: (p: CanvasPin) => boolean) => {
      const drawing = (run_mA: number) => supply(kind, plug(kind, { ...withDevices(bme), wiring: { ...withModel(EMPTY_WIRING, { device: 20, run_mA }), supply: [{ device: 20, pin: 'j.0', to: { pin: kind === 'pcb' ? 'i2c.0' : 'j1.1' } }] } }, at, feed)).nets[0]!.mA
      return drawing(1000) - drawing(0)
    }
    // The converter gives 3.5 V: 1 A of it is 3.5 W, and 3.89 W at 90 %.
    expect(extra('pcb', { kind: 'supply', mV: 12_000 }, (p) => p.connector === 'input' && p.role.kind === 'inlet')).toBeCloseTo(3500 / 0.9 / 12, 3)
    expect(extra('devkit', { kind: 'supply', mV: 5000 }, (p) => p.label === '5V')).toBeCloseTo(1000, 3)
  })

  it('lets a rail at its limit lower its voltage, so what is over it never reaches the charger', () => {
    const rail = (limit_mA: number, more: Partial<BoardPart> = {}) => {
      const base = { ...withDevices({ id: 20, type: 'bme280', name: 'Load', config: {} }), boardDefaults: [{ device: 10, steps: withLimit(withVoltage([], catalog, 10, 5000), 10, limit_mA) }], ...more }
      const pin = seen('pcb', base).parts.find((p) => p.key === BOARD_PART)!.pins.find((p) => p.role.kind === 'source' && p.role.supply === 'rail_a')!
      const part = { ...base, wiring: { ...withModel(EMPTY_WIRING, { device: 20, run_mA: 4000 }), supply: [{ device: 20, pin: 'j.0', to: { pin: pin.id } }] } }
      const { nets, hints } = supply('pcb', plug('pcb', part, socket, { kind: 'usb', charger: '5v' }))
      return { usb: nets[0]!, a: nets.find((n) => n.name === 'REG2')!, texts: hints.map((h) => h.text) }
    }
    // Nothing holds the rail below the 5.5 A of its regulator: 20 W is more than the charger has.
    expect(rail(0)).toMatchObject({ usb: { off: true, mV: 0 }, a: { mV: 5000, limit_mA: 5500 } })
    // Its own limit: 2 A, at half the voltage. 5 W and what the converter loses.
    const own = rail(2000)
    expect(own).toMatchObject({ a: { mV: 2500, limit_mA: 2000 } })
    expect(own.usb.off).toBeUndefined()
    expect(own.usb.mA).toBeCloseTo((5000 / 0.9 + 500) / 5, 3)
    // The power manager gives it what is left of the 15 W after the board's 0.5 W.
    const managed = rail(0, { powerManager: true })
    expect(managed.a).toMatchObject({ shared: true })
    expect(managed.a.limit_mA).toBeCloseTo((14_500 * 0.9) / 5, 3)
    expect(managed.usb.off).toBeUndefined()
    expect(managed.texts.find((t) => t.startsWith('REG2 is overloaded'))).toMatch(/falls to about 3\.26 V\. The power manager holds it to its share of what feeds the board\.$/)
  })

  it('says how much of a source is taken, never a full one for one past its limit', () => {
    expect(loadOf({ mA: 500, limit_mA: 1000 })).toEqual({ percent: 50, state: 'fine' })
    expect(loadOf({ mA: 850, limit_mA: 1000 })).toEqual({ percent: 85, state: 'near' })
    expect(loadOf({ mA: 3001, limit_mA: 3000 })).toEqual({ percent: 101, state: 'over' })
    expect(loadOf({ mA: 500, limit_mA: undefined })).toEqual({ state: 'fine' })
  })

  it('tells of a charger that could give more than the board asks it for', () => {
    expect(offersOf({ to: { pin: '' }, kind: 'usb', charger: 'pd65' }, 12_000).map((o) => o.mV)).toEqual([5000, 9000, 12_000])
    const moving = { ...withDevices(track), wiring: withModel(EMPTY_WIRING, { device: 20, run_mA: 5000 }) }
    const [pd, plain] = ['pd65', '5v'].map((charger) => texts('pcb', plug('pcb', moving, socket, { kind: 'usb', charger })).find((t) => t.startsWith('USB-C is overloaded')))
    expect(pd).toMatch(/The board asks the charger for only 5 V: choose more below\.$/)
    expect(plain).toMatch(/^USB-C is overloaded: \S+ A of 3 A, its protection \(OCP\) switches it off\.$/)
  })

  it('asks the charger for the voltage chosen, by the power manager or by the PD chip', () => {
    const usb = plug('pcb', emptyPart(), socket, { kind: 'usb', charger: 'pd65' })
    const offer = { mV: 15_000, mA: 3000 }
    const gets = (part: BoardPart) => supply('pcb', part).nets[0]!.set_mV
    expect(gets(withAskedOfManager({ ...usb, powerManager: true }, offer))).toBe(15_000)
    const steps = withAskedOfChip([...step(13, 'POWER_USB_PD', 'SETTINGS', { voltage_mV: 9, current_mA: 3 }).steps, ...step(13, 'POWER_USB_PD', 'OPTIONS', {}).steps], 13, offer)
    expect(steps.map((s) => s.kind === 'device' && [s.command, s.args])).toEqual([['OPTIONS', {}], ['SETTINGS', { voltage_mV: 15, current_mA: 3 }]])
    expect(gets({ ...usb, boardDefaults: [{ device: 13, steps }] })).toBe(15_000)
  })

  it('asks the charger for what the project sets, and tells when it has less', () => {
    const asks = (mV: number, charger: string) => supply('pcb', { ...plug('pcb', emptyPart(), socket, { kind: 'usb', charger }), boardDefaults: [step(13, 'POWER_USB_PD', 'SETTINGS', { voltage_mV: mV / 1000, current_mA: 3 })] })
    expect(asks(15000, 'pd65').nets[0]).toMatchObject({ set_mV: 15000, limit_mA: 3000 })
    expect(asks(12000, 'pd100').hints.map((h) => h.text)).toEqual(['The charger has no 12 V: it gives 9 V.'])
    expect(supply('pcb', { ...plug('pcb', emptyPart(), socket, { kind: 'usb' }), powerManager: true }).nets[0]!.set_mV).toBe(20000)
  })

  it('feeds a device by itself, in place of its wire, with the voltage it takes', () => {
    const strip = withDevices({ id: 20, type: 'led_strip', name: 'Strip', config: { count: 100, max_pct: 100 } })
    const load = (p: CanvasPin) => p.role.kind === 'load'
    const wired = link('devkit', strip, (p) => pinOf(p, 'd20', load), (p) => pinOf(p, BOARD_PART, (pin) => pin.label === '5V'))
    const own = plug('devkit', wired, load, { kind: 'supply', mV: 5000, mA: 10_000 }, 'd20')
    expect(own.wiring!.supply).toEqual([])
    expect(seen('devkit', own).wires.filter((w) => w.kind === 'supply')).toEqual([])
    expect(supply('devkit', own, 'peak').nets).toMatchObject([{ name: 'Supply', mA: 5350, limit_mA: 10_000, loads: [{ device: { id: 20 } }] }])
    expect(link('devkit', own, (p) => pinOf(p, 'd20', load), (p) => pinOf(p, BOARD_PART, (pin) => pin.label === '5V')).wiring!.feeds).toEqual([])
    // Its signal needs the board's ground.
    expect(supply('devkit', own).hints).toMatchObject([{ severity: 'warning', text: 'Strip: join its ground with the board\'s.' }])
    expect(texts('devkit', link('devkit', own, (p) => pinOf(p, 'd20', role('ground')), (p) => pinOf(p, BOARD_PART, role('ground'))))).toEqual([])
    expect([supplyFor({ min: 3500, max: 5300 }), supplyFor({ min: 5000, max: 20000 }), supplyFor({ min: 6000, max: 9000 })]).toEqual([5000, 12000, 9000])
  })

  it('names the pin a hint is about: the open terminal, or a free inlet', () => {
    const { hints } = supply('devkit', withDevices(servo({ pwm_pin: { device: 0, pin: 17 } })))
    expect(hints).toMatchObject([{ text: 'Arm: GND and VCC not connected.', pin: 'd20:lead.0' }])
    const loaded = link('devkit', withDevices(servo()), (p) => pinOf(p, 'd20', role('load')), (p) => pinOf(p, BOARD_PART, (pin) => pin.label === '5V'))
    expect(supply('devkit', loaded).hints.find((h) => h.text === 'Nothing feeds the board yet.')!.pin).toMatch(/^board:/)
  })

  it('has a source for its figures', () => {
    for (const { source } of [FIGURES.battery, FIGURES.supply, ...FIGURES.usb.chargers]) expect(source.every((s) => s.startsWith('https://')) && source.length > 0).toBe(true)
  })
})

describe('the load models', () => {
  const tt = [{ mV: 3000, free_mA: 150, stall_mA: 1100 }, { mV: 6000, free_mA: 160, stall_mA: 1500 }]

  it('reads between two points, and past them lets the stall go with the voltage', () => {
    expect(motionAt(tt, 4500)).toEqual({ mV: 4500, free_mA: 155, stall_mA: 1300 })
    expect(motionAt(tt, 12000)).toEqual({ mV: 12000, free_mA: 160, stall_mA: 3000 })
    expect(motionAt(tt, 1500)).toEqual({ mV: 1500, free_mA: 150, stall_mA: 550 })
  })

  it('gives a motor its start at its worst, and nothing while it stands', () => {
    const motor = { kind: 'motor', points: tt } as const
    expect([drawOf(motor, 'idle', {}, 6000), drawOf(motor, 'run', {}, 6000), drawOf(motor, 'peak', {}, 6000)]).toEqual([0, 375, 1500])
  })

  it('lets the current of a motor and of a servo grow in a line with what they move', () => {
    for (const kind of ['motor', 'servo'] as const) expect([0, 0.5, 1].map((work) => drawOf({ kind, points: tt }, 'run', {}, 6000, work))).toEqual([160, 830, 1500])
    const part: BoardPart = { ...withDevices({ id: 20, type: 'dc_motor', name: 'Track', config: { bridge: 5, channel: 0 } }), wiring: withModel(EMPTY_WIRING, { device: 20, model: '25d_hp', load_pct: 40 }) }
    const { ctx, parts, wires } = seen('pcb', part)
    expect(supplyOf(ctx, part, parts, wires, 'run').nets[0]).toMatchObject({ name: 'Motor driver 1', mA: 2180, limit_mA: 10000 })
  })

  it('says how hard a motor works by itself, on the same scale the user sets', () => {
    const motor = { kind: 'motor', points: tt } as const
    const usual = usualWork(motor, 6000)!
    expect(drawOf(motor, 'run', {}, 6000, usual)).toBeCloseTo(drawOf(motor, 'run', {}, 6000)!, 6)
    expect(usualWork({ kind: 'steady', mA: 5 })).toBeUndefined()
  })

  it('does not make up what a source does not say', () => {
    expect(drawOf({ kind: 'servo', points: tt }, 'idle', {})).toBeUndefined()
  })

  it('names the source of every figure', () => {
    for (const def of bundledParts().devices.values()) for (const model of def.models) expect(model.source.length, model.label).toBeGreaterThan(0)
  })
})

describe('the project', () => {
  it('keeps the wiring in its file, and a device\'s when it gets another id', () => {
    const part: BoardPart = { ...withDevices(servo()), wiring: { places: [{ device: 20, x: 40, y: 60 }], supply: [{ device: 20, pin: 'lead.1', to: { pin: 'j1.20' } }], models: [{ device: 20, model: 'sg90' }], feeds: [{ to: { device: 20, pin: 'lead.2' }, kind: 'supply', mV: 5000 }] } }
    const project = emptyProject()
    const read = parseProject(serializeProject({ ...project, boards: [{ ...project.boards[0]!, part }] }))
    expect(read.ok && read.project.boards[0]!.part.wiring).toEqual(part.wiring)
    const moved = renumberDevice(part, 20, 25).wiring!
    expect([moved.places[0]!.device, moved.supply[0]!.device, moved.models[0]!.device, moved.feeds[0]!.to.device]).toEqual([25, 25, 25, 25])
  })
})
