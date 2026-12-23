import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions, bundledServiceCatalog } from '@backend'
import { boardView, emptyPart, emptyProject, withPart, type BoardPart, type ProjectDevice, type Step } from '../project/projectFile'
import { bundledBoard, type BoardDescriptor } from './boardDescriptor'
import {
  creationOrder,
  deviceRecordOf,
  deviceSections,
  hexText,
  nextActionId,
  nextDeviceId,
  pinLiveSteps,
  pinStartOf,
  renumberDevice,
  showPinMask,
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

describe('devices', () => {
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

  it('formats pin masks safely including negative values and collapses runs', () => {
    const namer = (_d: number, pin: number) => `#${pin}`
    expect(showPinMask(0, namer, 0)).toBe('none')
    expect(showPinMask(0b1111, namer, 0)).toBe('#0–#3 (4)')
    expect(showPinMask(-1, namer, 0)).toBe('#0–#63 (64)')
    expect(showPinMask(-1n, namer, 0)).toBe('#0–#63 (64)')
    expect(showPinMask(Number.NaN, namer, 0)).toBe('none')
  })

  /** A command on device `device`, as a step of an action or of a device's start commands. */
  const step = (device: number): Step => ({ kind: 'device', device, contract: 'IO', command: 'LEVEL', args: { pin: 1, level: 1 } })

  it('renumbers a device wherever the part names it, the rows of the settings tables too', () => {
    const part: BoardPart = {
      ...emptyPart(),
      devices: [{ id: 2, type: 'pca9685', name: 'PWM' }, { id: 3, type: 'servo', name: 'Servo', config: { pwm_pin: { device: 2, pin: 4 } } }],
      pinAliases: [{ device: 2, pin: 1, name: 'LED' }],
      actions: [{ id: 1, name: 'Act', steps: [step(2)] }],
      settings: { values: {}, tables: { 'POWER_MANAGER.SET_RESPONSES': [{ target: 2, cells: [0] }, { target: 3, cells: [1] }] } },
    }

    const moved = renumberDevice(part, 2, 7)

    expect(moved.devices).toMatchObject([{ id: 7 }, { id: 3, config: { pwm_pin: { device: 7, pin: 4 } } }])
    expect(moved.pinAliases[0]!.device).toBe(7)
    expect(moved.actions[0]!.steps).toEqual([step(7)])
    expect(moved.settings.tables['POWER_MANAGER.SET_RESPONSES']!.map((r) => r.target)).toEqual([7, 3])
  })

  it.each<[string, Partial<BoardPart>]>([
    ['the program', { program: { variables: [], blocks: [{ id: 'b', type: 'set', config: { device: 9 } }] } as unknown as BoardPart['program'] }],
    ['an action', { actions: [{ id: 1, name: 'Act', steps: [step(9)] }] }],
    ["a board device's start commands", { boardDefaults: [{ device: 0, steps: [step(9)] }] }],
    ["a device's start commands", { devices: [{ id: 3, type: 'servo', name: 'Servo', defaults: [step(9)] }] }],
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
    const ids = deviceSections(bundledLinkDefinitions(), bundledServiceCatalog(), boardView(project, 1), bundledBoard()).map((s) => s.id)
    expect(ids).toEqual([deviceRecordOf(41)])
  })

  it('handles negative max in hexText without producing NaN width', () => {
    expect(hexText(0x0a, -5)).toBe('0x0A')
    expect(hexText(0x1a, 0)).toBe('0x1A')
    expect(hexText(0x123, 0xffff)).toBe('0x0123')
  })
})
