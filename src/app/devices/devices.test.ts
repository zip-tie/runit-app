import { describe, expect, it } from 'vitest'
import { emptyProject, type ProjectFile } from '../project/projectFile'
import type { BoardDescriptor } from './boardDescriptor'
import {
  creationOrder,
  hexText,
  nextActionId,
  nextDeviceId,
  pinLiveSteps,
  pinStartOf,
  renumberDevice,
  showPinMask,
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
    const project: ProjectFile = {
      ...emptyProject('Test'),
      devices: [{ id: 1, type: 'x', name: 'One' }, { id: 3, type: 'x', name: 'Three' }],
      actions: [{ id: 1, name: 'A1', steps: [] }],
    }
    expect(nextDeviceId(project, stubBoard, new Set([2]))).toBe(4)
    expect(nextActionId(project)).toBeGreaterThan(1)
  })

  it('formats pin masks safely including negative values and collapses runs', () => {
    const namer = (_d: number, pin: number) => `#${pin}`
    expect(showPinMask(0, namer, 0)).toBe('none')
    expect(showPinMask(0b1111, namer, 0)).toBe('#0–#3 (4)')
    expect(showPinMask(-1, namer, 0)).toBe('#0–#63 (64)')
    expect(showPinMask(-1n, namer, 0)).toBe('#0–#63 (64)')
    expect(showPinMask(Number.NaN, namer, 0)).toBe('none')
  })

  it('renumbers main project device references without modifying remote board projects', () => {
    const remoteProject: ProjectFile = {
      ...emptyProject('Remote'),
      devices: [{ id: 2, type: 'device_pca9685', name: 'Remote PWM' }],
      pinAliases: [{ device: 2, pin: 0, name: 'RemotePin' }],
    }
    const project: ProjectFile = {
      ...emptyProject('Main'),
      devices: [{ id: 2, type: 'device_pca9685', name: 'Local PWM' }],
      pinAliases: [{ device: 2, pin: 1, name: 'LocalPin' }],
      actions: [{ id: 1, name: 'Act', steps: [{ kind: 'device', device: 2, contract: 'IO', command: 'LEVEL', args: { pin: 1, level: 1 } }] }],
      boards: [{ id: 2, name: 'Slave', project: remoteProject }],
    }

    const moved = renumberDevice(project, 2, 7)
    expect(moved.devices[0]!.id).toBe(7)
    expect(moved.pinAliases[0]!.device).toBe(7)
    expect(moved.actions[0]!.steps[0]).toMatchObject({ device: 7 })
    expect(moved.boards![0]!.project!.devices[0]!.id).toBe(2)
    expect(moved.boards![0]!.project!.pinAliases[0]!.device).toBe(2)
  })

  it('handles negative max in hexText without producing NaN width', () => {
    expect(hexText(0x0a, -5)).toBe('0x0A')
    expect(hexText(0x1a, 0)).toBe('0x1A')
    expect(hexText(0x123, 0xffff)).toBe('0x0123')
  })
})
