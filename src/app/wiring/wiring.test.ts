import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { renumberDevice } from '../devices/devices'
import { emptyPart, parseProject, serializeProject, emptyProject } from '../project/projectFile'
import type { BoardPart, ProjectDevice } from '../project/projectFile'
import { bundledPartFiles, bundledParts, looksAs, partLibrary, partSize, readPart } from './partLibrary'
import { drawOf, motionAt, usualWork } from './loads'
import { PIECES } from './pieces'
import { withModel } from './projectWiring'
import { withSet } from './sets'
import { supplyOf, withVoltage } from './supply'
import { BOARD_PART, connected, disconnected, pinFit } from './wiring'
import type { CanvasPin } from './wiring'
import guide from './parts/README.md?raw'
import { catalog, gives, link, pinOf, role, seen, servo, withDevices } from '../../test/wiringScene'

describe('the bundled parts', () => {
  it('are all readable', () => {
    expect(partLibrary(bundledPartFiles).problems).toEqual([])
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
      for (const field of [def.repeat?.field, ...def.models.flatMap((m) => (m.load.kind === 'leds' ? [m.load.per, m.load.pct] : []))]) if (field) expect(fields, `${type} ${field}`).toContain(field)
    }
  })

  it('refuses a file that runs or loads something, and one with no board or device', () => {
    const { json } = bundledPartFiles.find((f) => f.source.includes('servo'))!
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
    const json = bundledPartFiles.find((f) => f.source.includes('servo'))!.json as { looks: { big: object } }
    expect(readPart({ ...json, looks: { big: { ...json.looks.big, connectors: [] } } })).toEqual({ ok: false, error: 'its look big has other pins than the part' })
    const part = { ...withDevices(servo()), wiring: withModel({ places: [], supply: [], models: [] }, { device: 20, model: 'mg996r' }) }
    expect(seen('pcb', part).parts[1]!.w).toBe(big.size.w)
  })

  it('wraps a long strip and stops at the most it draws', () => {
    const strip = bundledParts().devices.get('led_strip')!
    const { row, most, width } = strip.repeat!
    expect(partSize(strip, { count: 3 })).toEqual({ w: strip.size.w + 3 * width, h: strip.size.h, pieces: 3 })
    expect(partSize(strip, { count: 300 })).toEqual({ w: strip.size.w + row * width, h: strip.size.h * Math.ceil(most / row), pieces: most })
  })
})

describe('the wires', () => {
  it('draws the signal wire from the config, and the supply with the servo header', () => {
    const { wires } = seen('pcb', withDevices(servo({ pwm_pin: { device: 3, pin: 0 } })))
    expect(wires.map((w) => [w.kind, w.implied === true, w.to.connector])).toEqual([['signal', false, 'pwm0'], ['ground', true, 'pwm0'], ['supply', true, 'pwm0']])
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
    const { ctx, parts } = seen(kind, part)
    const to = pinOf(parts, BOARD_PART, gives(device, pin))
    return withSet(connected(part, ctx, parts, signal(parts), to), ctx, parts, signal(parts), to)
  }

  it('wires the supply a device takes and its ground with its signal', () => {
    const { wires } = seen('devkit', wired('devkit', withDevices(servo()), 0, 17))
    expect(Object.fromEntries(wires.map((w) => [w.kind, w.to.label]))).toEqual({ ground: 'GND', supply: '5V', signal: 'IO17' })
  })

  it('keeps the supply the user wired', () => {
    const own = link('devkit', withDevices(servo()), (p) => pinOf(p, 'd20', role('ground')), (p) => pinOf(p, BOARD_PART, (pin) => pin.role.kind === 'ground' && pin.connector === 'j3'))
    expect(wired('devkit', own, 0, 17).wiring!.supply.find((w) => w.pin === 'lead.0')).toEqual(own.wiring!.supply[0])
  })

  it('adds nothing where the connector gives all, wherever the device was before', () => {
    const plugged = wired('pcb', withDevices(servo()), 3, 3)
    expect(plugged.wiring).toBeUndefined()
    expect(seen('pcb', wired('pcb', plugged, 3, 5)).wires.map((w) => w.to.connector)).toEqual(['pwm5', 'pwm5', 'pwm5'])
  })
})

describe('the supply', () => {
  const plugged = withDevices(servo({ pwm_pin: { device: 3, pin: 0 } }))
  const supply = (kind: string, part: BoardPart, activity: 'idle' | 'run' | 'peak' = 'run') => { const { ctx, parts, wires } = seen(kind, part); return supplyOf(ctx, part, parts, wires, activity) }

  it('offers the voltage a rail needs, and is content once it is set', () => {
    const [hint] = supply('pcb', plugged).hints
    expect(hint).toMatchObject({ severity: 'warning', offer: { mV: 5000, range: { min: 4800, max: 6000 } } })
    const set: BoardPart = { ...plugged, boardDefaults: [{ device: 10, steps: withVoltage([], catalog, 10, hint!.offer!.mV) }] }
    expect(supply('pcb', set)).toMatchObject({ nets: [{ name: 'Rail A', set_mV: 5000, mV: 5000, mA: 250 }], hints: [] })
  })

  it('finds a voltage that is too high for a part', () => {
    const set: BoardPart = { ...plugged, boardDefaults: [{ device: 10, steps: withVoltage([], catalog, 10, 12000) }] }
    expect(supply('pcb', set).hints[0]).toMatchObject({ severity: 'error', text: 'Rail A gives 12 V: too much for Arm (6 V).' })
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
    const part: BoardPart = { ...withDevices({ id: 20, type: 'dc_motor', name: 'Track', config: { bridge: 5, channel: 0 } }), wiring: { places: [], supply: [], models: [{ device: 20, model: '25d_hp', load_pct: 40 }] } }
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
    const part: BoardPart = { ...withDevices(servo()), wiring: { places: [{ device: 20, x: 40, y: 60 }], supply: [{ device: 20, pin: 'lead.1', to: { pin: 'j1.20' } }], models: [{ device: 20, model: 'sg90' }] } }
    const project = emptyProject()
    const read = parseProject(serializeProject({ ...project, boards: [{ ...project.boards[0]!, part }] }))
    expect(read.ok && read.project.boards[0]!.part.wiring).toEqual(part.wiring)
    const moved = renumberDevice(part, 20, 25).wiring!
    expect([moved.places[0]!.device, moved.supply[0]!.device, moved.models[0]!.device]).toEqual([25, 25, 25])
  })
})
