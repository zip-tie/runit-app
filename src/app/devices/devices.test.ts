import { describe, expect, it } from 'vitest'
import { bundledServiceCatalog, withRanges } from '@backend'
import { newBlock } from '@engine'
import { boardView, emptyPart, emptyProject, withPart, type BoardPart, type ProjectDevice, type Step } from '../project/projectFile'
import { bundledBoard, type BoardDescriptor } from './boardDescriptor'
import {
  channelChoices,
  channelUnit,
  namedDevices,
  creationOrder,
  deviceList,
  deviceProblems,
  deviceRecordOf,
  deviceSections,
  gpioPins,
  hexText,
  pinCan,
  liveSettingsArgs,
  liveSettingsChange,
  liveSettingsOf,
  mayOffer,
  nextActionId,
  nextDeviceId,
  pinLiveSteps,
  pinStartOf,
  pinUsers,
  renumberDevice,
  showAnswer,
  showPinMask,
  shownPins,
  usedDevices,
  withPinStart,
  type DeviceInfo,
} from './devices'

const stubBoard: BoardDescriptor = {
  id: 'test',
  name: 'Test Board',
  devices: [{ id: 0, name: 'GPIO', descriptor: 'esp32s3_gpio', config: {}, pins: [] }],
  reservedPins: [],
  pinSetup: [],
  power: undefined as never,
} as unknown as BoardDescriptor

describe('the modes of a pin', () => {
  it('are its own where it does not have all of its device', () => {
    const pins = bundledServiceCatalog().device('esp32_gpio').pins
    expect([pinCan(pins, 33, 'output'), pinCan(pins, 34, 'output'), pinCan(pins, 34, 'pwm'), pinCan(pins, 34, 'input'), pinCan(pins, 34, undefined)]).toEqual([true, false, false, true, true])
  })
})

describe('the devices a config names', () => {
  const catalog = bundledServiceCatalog()
  it('are those of its pins and of its device fields, each once', () => {
    expect(namedDevices(catalog.device('servo'), { pwm_pin: { device: 3, pin: 1 } })).toEqual([3])
    expect(namedDevices(catalog.device('dc_motor'), { bridge: 5, channel: 1 })).toEqual([5])
    expect(namedDevices(catalog.device('servo'), {})).toEqual([])
    expect(namedDevices(undefined, { bridge: 5 })).toEqual([])
  })
})

describe('the channels of a sensor', () => {
  const catalog = bundledServiceCatalog()
  const of = (type: string) => ({ type: catalog.device(type) })

  it('are offered by name, with what each is measured in', () => {
    expect(channelChoices(of('bme280'))).toEqual([{ value: 0, label: 'Temperature (°C)' }, { value: 1, label: 'Humidity (%)' }, { value: 2, label: 'Air pressure (hPa)' }])
    expect(channelChoices(of('ina3221')).map((c) => c.label).join()).not.toContain('(')
  })

  it('have one unit for all of them where the descriptor gives one', () => {
    expect([0, 7].map((channel) => channelUnit(of('ds18b20'), channel))).toEqual(['°C', '°C'])
    expect(channelUnit(of('bme280'), 3)).toBeUndefined()
  })

  it('give their unit to an answer that has none', () => {
    const value = catalog.contracts.get('SENSOR')!.commands.get('VALUE')!
    const none = () => undefined
    expect(showAnswer(value, 'read', 21.5, none, () => '', 1, channelUnit(of('bme280'), 0))).toBe('Value: 21.5 °C')
  })
})

describe('devices', () => {
  /** A command on device `device`, as a step of an action or of a device's start commands. */
  const step = (device: number): Step => ({ kind: 'device', device, contract: 'IO', command: 'LEVEL', args: { pin: 1, level: 1 } })
  /** The error policy of `device`: a low error runs `action`. */
  const policy = (device: number, action: number): Step => ({ kind: 'device', device, contract: 'POLICY', command: 'POLICY', args: { importance: 1, actions: [action, 0, 0, 0] } })

  it('tells the board of a config only what its live settings say anew', () => {
    const type = [...bundledServiceCatalog().devices.values()].find((t) => liveSettingsOf(t))!
    const live = liveSettingsOf(type)!
    const field = live.write!.args!.fields[0]!
    const before = liveSettingsArgs(live, {})
    expect(liveSettingsChange(live, {}, { ...before, another: 1 })).toBeUndefined()
    const after = { ...before, [field.id]: 99 }
    expect(liveSettingsChange(live, before, after)).toEqual(after)
    // Back to the defaults (nothing set) is a change too.
    expect(liveSettingsChange(live, after, {})).toEqual(before)
  })

  it("starts a servo's target at its default position, and a continuous one at stop", () => {
    const catalog = bundledServiceCatalog()
    const start = (config: NonNullable<ProjectDevice['config']>) => {
      const part = { ...emptyPart(), devices: [{ id: 3, type: 'servo', name: 'Servo', config }] }
      const servo = deviceList(part, catalog, stubBoard).find((d) => d.id === 3)!
      return withRanges(servo.type!.commands.get('target')!.write!.args, 'target', servo.ranges)!.fields[0]!.default
    }
    expect(start({})).toBe(90)
    expect(start({ default_pos: 45 })).toBe(45)
    expect(start({ default_pos: 90, angle_max_deg: 60 })).toBe(60) // kept on the scale
    expect(start({ servo_type: 1 })).toBe(0)
    expect(start({ servo_type: 1, byte_mode: 1 })).toBe(128) // the middle: stop
    expect(start({ byte_mode: 1 })).toBe(128)
  })

  it('orders pin providers before dependents in creationOrder and terminates on cycles', () => {
    const dev = (id: number, uses: number[]): DeviceInfo => ({
      id,
      name: `D${id}`,
      system: false,
      type: undefined,
      config: {},
      uses: uses.map((target) => ({ field: 'pin', use: 'Pin', pin: { device: target, pin: 1 } })),
      pinAliases: new Map(),
      defaults: [],
    })

    expect(creationOrder([dev(2, [1]), dev(1, [])]).map((d) => d.id)).toEqual([1, 2])
    const cyclic = creationOrder([dev(1, [2]), dev(2, [1])]).map((d) => d.id)
    expect(cyclic.sort()).toEqual([1, 2])
  })

  it('manages pin start settings and live transition steps', () => {
    const withIntr = withPinStart([], 0, 5, {
      interrupt: { mode: 1, debounce: true, upMv: 0, downMv: 0, hysteresisMv: 0, count: 0 },
    })
    const parsed = pinStartOf(withIntr, 0, 5)
    expect(parsed.mode).toBeDefined()
    expect(parsed.interrupt?.mode).toBe(1)

    const live = pinLiveSteps(0, 5, {}, parsed)
    expect(live.map((s) => s.command)).toEqual(['MODE', 'INTR'])

    const cleared = pinLiveSteps(0, 5, parsed, {})
    expect(cleared.map((s) => s.command)).toEqual(['RESET'])
  })

  it('allocates lowest free device and action ids', () => {
    const part: BoardPart = {
      ...emptyPart(),
      devices: [{ id: 1, type: 'x', name: 'One' }, { id: 3, type: 'x', name: 'Three' }],
      actions: [{ id: 1, name: 'A1', steps: [] }],
    }
    expect(nextDeviceId(part, stubBoard, new Set([2]))).toBe(4)
    expect(nextActionId(part)).toBeGreaterThan(1)
  })

  it("does not give a removed device's or action's id to a new one while something names it", () => {
    const free = nextActionId(emptyPart())
    const part: BoardPart = {
      ...emptyPart(),
      devices: [{ id: 2, type: 'pca9685', name: 'PWM', config: { i2c_bus: 1 }, defaults: [policy(2, free)] }],
    }
    expect(nextDeviceId(part, stubBoard)).toBe(3)
    expect(nextActionId(part)).toBeGreaterThan(free)
    expect(nextActionId({ ...part, devices: [] })).toBe(free)
  })

  it('takes the id a name is left on when every slot has one, and none the board has no slot for before that', () => {
    const last = 63
    const devices = Array.from({ length: last - 1 }, (_, i) => ({ id: i + 1, type: 'x', name: `D${i + 1}` }))
    const part: BoardPart = { ...emptyPart(), devices, actions: [{ id: 1, name: 'Act', steps: [step(last)] }] }
    expect(nextDeviceId(part, stubBoard)).toBe(last)
  })

  it('tells of a bus and of an action that are gone', () => {
    const bus = { id: 1, type: 'esp32s3_i2c', name: 'Bus', config: { port: 0, sda_pin: { device: 0, pin: 1 }, scl_pin: { device: 0, pin: 2 } } }
    const action = nextActionId(emptyPart())
    const part: BoardPart = {
      ...emptyPart(),
      devices: [bus, { id: 2, type: 'pca9685', name: 'PWM', config: { i2c_bus: 1 }, defaults: [policy(2, action)] }],
      actions: [{ id: action, name: 'Stop', steps: [] }],
    }
    const problems = (change: Partial<BoardPart>) => deviceProblems({ ...part, ...change }, bundledServiceCatalog(), stubBoard).filter((p) => p.startsWith('PWM'))
    expect(problems({})).toEqual([])
    expect(problems({ devices: [part.devices[1]!] })).toEqual([expect.stringMatching(/^PWM: .* is a device the board does not have/)])
    expect(problems({ actions: [] })).toEqual([expect.stringContaining('runs an action the project does not have')])
  })

  describe('two devices with one address', () => {
    const bus = (id: number, port: number) => ({ id, type: 'esp32s3_i2c', name: `Bus ${port}`, config: { port, sda: { device: 0, pin: 1 + 2 * port }, scl: { device: 0, pin: 2 + 2 * port } } })
    const on = (id: number, type: string, i2c_bus: number | undefined, i2c_addr?: number) => ({ id, type, name: `D${id}`, config: { ...(i2c_bus !== undefined ? { i2c_bus } : {}), ...(i2c_addr !== undefined ? { i2c_addr } : {}) } })
    const clashes = (...devices: BoardPart['devices']) => deviceProblems({ ...emptyPart(), devices: [bus(1, 0), bus(2, 1), ...devices] }, bundledServiceCatalog(), stubBoard).filter((p) => p.includes('has the address'))

    it('are told of at both, with the addresses that are free on that bus', () => {
      // The second has none set: its descriptor's, 0x40, is the first's.
      expect(clashes(on(5, 'ina3221', 1, 0x40), on(6, 'pca9685', 1), on(7, 'ina3221', 1, 0x41))).toEqual([
        'D5 has the address of D6 (0x40) on Bus 0: set another one here and on the module (free: 0x42, 0x43), or use another bus.',
        'D6 has the address of D5 (0x40) on Bus 0: set another one here and on the module (free: 0x42, 0x43, 0x44), or use another bus.',
      ])
    })

    it('are right on two buses, or on none', () => {
      expect(clashes(on(5, 'ina3221', 1, 0x40), on(6, 'ina3221', 2, 0x40))).toEqual([])
      expect(clashes(on(5, 'ina3221', undefined), on(6, 'ina3221', undefined))).toEqual([])
      expect(clashes({ ...on(5, 'ina3221', 1, 0x40), board: 2 }, on(6, 'ina3221', 1, 0x40))).toEqual([])
    })

    it('have to be on two buses when their type has one address alone', () => {
      expect(clashes(on(5, 'ap33772s', 2), on(6, 'ap33772s', 2))[0]).toBe('D5 has the address of D6 (0x52) on Bus 1: put one of them on another bus.')
    })

    it('are told of at the project\'s one when the other is the board\'s own', () => {
      const pcb = (i2c_bus: number) => deviceProblems({ ...emptyPart(), devices: [on(30, 'ina3221', i2c_bus, 0x40)] }, bundledServiceCatalog(), bundledBoard('pcb')).filter((p) => p.includes('has the address'))
      expect(pcb(14)).toEqual([expect.stringMatching(/^D30 has the address of Power monitor \(0x40\) on Internal I2C: /)])
      expect(pcb(15)).toEqual([])
    })
  })

  it('formats pin masks safely including negative values and collapses runs', () => {
    const namer = (_d: number, pin: number) => `#${pin}`
    expect(showPinMask(0, namer, 0)).toBe('none')
    expect(showPinMask(0b1111, namer, 0)).toBe('#0–#3 (4)')
    expect(showPinMask(-1, namer, 0)).toBe('#0–#63 (64)')
    expect(showPinMask(-1n, namer, 0)).toBe('#0–#63 (64)')
    expect(showPinMask(Number.NaN, namer, 0)).toBe('none')
  })

  it('renumbers a device wherever the part names it, the rows of the settings tables too', () => {
    const part: BoardPart = {
      ...emptyPart(),
      devices: [
        { id: 2, type: 'pca9685', name: 'PWM' }, { id: 3, type: 'servo', name: 'Servo', config: { pwm_pin: { device: 2, pin: 4 } } },
        { id: 4, type: 'pca9685', name: 'On it', config: { i2c_bus: 2 } }, { id: 5, type: 'dc_motor', name: 'Motor', config: { bridge: 2 } },
      ],
      pinAliases: [{ device: 2, pin: 1, name: 'LED' }],
      actions: [{ id: 1, name: 'Act', steps: [step(2)] }],
      settings: { values: {}, tables: { 'POWER_MANAGER.SET_RESPONSES': [{ target: 2, cells: [0] }, { target: 3, cells: [1] }] } },
    }

    const moved = renumberDevice(part, 2, 7)

    expect(moved.devices).toMatchObject([{ id: 7 }, { id: 3, config: { pwm_pin: { device: 7, pin: 4 } } }, { id: 4, config: { i2c_bus: 7 } }, { id: 5, config: { bridge: 7 } }])
    expect(moved.pinAliases[0]!.device).toBe(7)
    expect(moved.actions[0]!.steps).toEqual([step(7)])
    expect(moved.settings.tables['POWER_MANAGER.SET_RESPONSES']!.map((r) => r.target)).toEqual([7, 3])
  })

  it.each<[string, Partial<BoardPart>]>([
    ['the program', { program: { variables: [], blocks: [{ id: 'b', type: 'set', config: { device: 9 } }] } as unknown as BoardPart['program'] }],
    ['an action', { actions: [{ id: 1, name: 'Act', steps: [step(9)] }] }],
    ["a board device's start commands", { boardDefaults: [{ device: 0, steps: [step(9)] }] }],
    ["a device's start commands", { devices: [{ id: 3, type: 'servo', name: 'Servo', defaults: [step(9)] }] }],
    ["a device's bus", { devices: [{ id: 3, type: 'pca9685', name: 'PWM', config: { i2c_bus: 9 } }] }],
    ['a block that waits for its events', { program: { variables: [], blocks: [newBlock('b', 'on_event', { values: { source: 9 } })] } }],
    ["a device's config", { devices: [{ id: 3, type: 'servo', name: 'Servo', config: { pwm_pin: { device: 9, pin: 4 } } }] }],
    ['a row of a settings table', { settings: { values: {}, tables: { 'POWER_MANAGER.SET_RESPONSES': [{ target: 9, cells: [0] }] } } }],
  ])('uses a device named by %s', (_what, change) => {
    expect(usedDevices({ ...emptyPart(), ...change }).has(9)).toBe(true)
  })

  it('does not use a device it only has, names the pins of, or shows the power of', () => {
    const part: BoardPart = {
      ...emptyPart(),
      devices: [{ id: 9, type: 'pca9685', name: 'PWM', board: 2, remoteId: 5 }],
      pinAliases: [{ device: 9, pin: 1, name: 'LED' }],
      powerDisplay: [{ name: 'Rail', read: { kind: 'device', device: 9, contract: 'POWER_MONITOR', command: 'VOLTAGE' } }],
    }
    expect(usedDevices(part).size).toBe(0)
  })

  it("puts of the other boards' devices only the ones the part uses on the board", () => {
    const alias = (id: number): ProjectDevice => ({ id, type: 'pca9685', name: `PWM ${id}`, board: 2, remoteId: id })
    const project = withPart({ ...emptyProject(), links: [] }, 1, (part) => ({ ...part, devices: [alias(40), alias(41)], actions: [{ id: 1, name: 'Act', steps: [step(41)] }] }))
    const ids = deviceSections(bundledServiceCatalog(), boardView(project, 1), bundledBoard()).map((s) => s.id)
    expect(ids).toEqual([deviceRecordOf(41)])
  })

  it('handles negative max in hexText without producing NaN width', () => {
    expect(hexText(0x0a, -5)).toBe('0x0A')
    expect(hexText(0x1a, 0)).toBe('0x1A')
    expect(hexText(0x123, 0xffff)).toBe('0x0123')
  })

  it('lists the GPIOs of the chip, none it lacks and none the board keeps for itself', () => {
    const board: BoardDescriptor = { ...bundledBoard('pcb'), reservedPins: [{ device: 0, pin: 26, label: 'PSRAM CS' }] }

    const pins = gpioPins(deviceList(boardView(emptyProject(), 1), bundledServiceCatalog(), board), board)

    // The ESP32-S3 has GPIO 0..48 without 22..25.
    expect(pins).toHaveLength(44)
    expect([22, 23, 24, 25, 26].filter((pin) => pins.includes(pin))).toEqual([])
    expect(gpioPins([], board)).toEqual([])
  })

  it('shows on a device card no pin the board keeps for itself, but for one a device uses', () => {
    const board: BoardDescriptor = { ...bundledBoard('pcb'), reservedPins: [{ device: 0, pin: 9, label: 'TCA Interrupt' }, { device: 0, pin: 26, label: 'PSRAM CS' }] }
    const devices = deviceList(boardView(emptyProject(), 1), bundledServiceCatalog(), board)

    const pins = shownPins(board, devices, devices.find((d) => d.id === 0)!)

    expect(pins).toContain(8)
    // The expander's interrupt line.
    expect(pins).toContain(9)
    expect(pins).not.toContain(26)
  })

  it('offers a pin by the profile of the board its device is on', () => {
    const here: BoardDescriptor = { ...stubBoard, reservedPins: [{ device: 0, pin: 26, label: 'PSRAM CS' }] }
    const there: BoardDescriptor = { ...stubBoard, reservedPins: [{ device: 0, pin: 9, label: 'Bus' }] }

    expect(mayOffer(here, { id: 0 }, 26)).toBe(false)
    expect(mayOffer(here, { id: 0 }, 9)).toBe(true)
    // Device 40 here is device 0 of board 2.
    expect(mayOffer(here, { id: 40, remoteId: 0, board: 2, remoteBoard: there }, 9)).toBe(false)
    expect(mayOffer(here, { id: 40, remoteId: 0, board: 2, remoteBoard: there }, 26)).toBe(true)
    // The other board's profile is not known: nothing says a pin is taken.
    expect(mayOffer(here, { id: 0, board: 2 }, 26)).toBe(true)
  })

  it('finds the users of a pin on the board its device is on', () => {
    const user = (id: number, device: number, pin: number) => ({ id, uses: [{ use: 'Pin', pin: { device, pin } }] }) as unknown as DeviceInfo
    const here = [user(5, 0, 4)]
    const chip = { id: 0, uses: [] } as unknown as DeviceInfo
    const alias = { id: 40, remoteId: 0, board: 2, uses: [], remoteDevices: [user(7, 0, 12)] } as unknown as DeviceInfo

    expect(pinUsers(here, chip).map((u) => [u.by.id, u.use.pin.pin])).toEqual([[5, 4]])
    expect(pinUsers(here, alias).map((u) => [u.by.id, u.use.pin.pin])).toEqual([[7, 12]])
  })
})
