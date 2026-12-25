import { describe, expect, it } from 'vitest'
import { bundledServiceCatalog, onboardActionIds } from '@backend'
import { createEngine, newBlock, variantOf } from '@engine'
import type { BlockInstance } from '@engine'
import { boardView, emptyPart, emptyProject } from '../project/projectFile'
import type { BoardPart, ProjectDevice } from '../project/projectFile'
import type { BoardDescriptor } from '../devices/boardDescriptor'
import { commandGroups, deviceList } from '../devices/devices'
import { deviceChoicesFor, eventChoicesFor, eventPlaces, hasMatchingDevice, projectDiagnostics, withFieldValue } from './useBlocks'

describe('what a program names of the project', () => {
  const { catalog } = createEngine()
  const variables: BoardPart['program']['variables'] = [{ kind: 'value', id: 'var1', name: 'speed', type: 'f32', count: 1 }]
  const wrong = (blocks: readonly BlockInstance[], change: Partial<BoardPart> = {}) => {
    const project = emptyProject()
    const part = { ...emptyPart(), ...change, program: { variables, blocks } }
    return projectDiagnostics(catalog, boardView({ ...project, boards: [{ ...project.boards[0]!, part }] }, 1), { catalog: bundledServiceCatalog(), devices: [] }).map((d) => [d.code, d.where.id, d.where.field])
  }
  const run = newBlock('a', 'action', { values: { action_id: 900 } })
  const show = newBlock('s', 'show_screen', { values: { screen: 3 } })
  const send = newBlock('m', 'mqtt_send', { values: { channel: 128 } })
  const ble = newBlock('b', 'ble_send', { values: { channel: 16 } })
  const gatt = (framed: boolean) => ({ settings: { values: {}, tables: {}, gatt: [{ uuid: 0xee00, characteristics: [{ provider: 16, chr: 0xee01, framed, name: '' }] }] } })

  it('is a mistake once it is gone: an action, a screen, an MQTT channel', () => {
    expect(wrong([run, show, send])).toEqual([['action-unknown', 'a', 'action_id'], ['screen-unknown', 's', 'screen'], ['mqtt-channel-unknown', 'm', 'channel']])
  })

  it('is a mistake for a Bluetooth channel that is gone, or carries frames in place of messages', () => {
    const gone = [['ble-channel-unknown', 'b', 'channel']]
    expect(wrong([ble])).toEqual(gone)
    expect(wrong([ble], gatt(true))).toEqual(gone)
    expect(wrong([ble], gatt(false))).toEqual([])
  })

  it('is a mistake for an element of a screen that is gone, a screen in its place included', () => {
    const hide = newBlock('h', 'show_screen', { variant: 'element_off', values: { element: 4 } })
    const screens = (kind: 'bar' | 'screen') => ({ screens: { objects: [{ id: 3, kind: 'screen' as const, name: 'Main' }, { id: 4, kind, name: 'Speed', ...(kind === 'bar' ? { parent: 3 } : {}) }] } })
    const gone = [['screen-element-unknown', 'h', 'element']]
    expect([wrong([hide]), wrong([hide], screens('screen')), wrong([hide], screens('bar'))]).toEqual([gone, gone, []])
  })

  it('is none while it is there', () => {
    expect(wrong([run, show, send], {
      actions: [{ id: 900, name: 'Stop', steps: [] }],
      screens: { objects: [{ id: 3, kind: 'screen', name: 'Main' }] },
      settings: { values: {}, tables: {}, mqttChannels: [{ provider: 128, pubTopic: 'a', subTopic: '', framed: false }] },
    })).toEqual([])
    const [own] = onboardActionIds()
    expect(wrong([newBlock('a', 'action', { values: { action_id: own! } })])).toEqual([])
  })

  it('does not count under a wired pin, which wins over the value of the block', () => {
    expect(wrong([{ ...run, inputs: [{ kind: 'variable', path: { root: 'var1', steps: [] } }] }])).toEqual([])
  })

  it('is told as a mistake of the program when a screen shows a value it does not have', () => {
    const screens = {
      objects: [
        { id: 3, kind: 'screen' as const, name: 'Main' },
        { id: 4, kind: 'bar' as const, name: 'Speed', parent: 3, bindings: { value: { source: { kind: 'variable' as const, id: 'var9' } } } },
      ],
    }
    expect(wrong([], { screens })).toEqual([['screen-value', undefined, undefined]])
  })
})

describe('what a device does of its contracts', () => {
  const services = bundledServiceCatalog()
  const { catalog } = createEngine()
  const board = { id: 'test', name: 'Test', devices: [], reservedPins: [], pinSetup: [] } as unknown as BoardDescriptor
  const gpio = { device: 1, pin: 4 }
  const sense = (slot: number) => ({ pin: Array.from({ length: 15 }, (_, i) => (i === slot ? gpio : null)) })
  const own: ProjectDevice[] = [
    { id: 1, type: 'esp32s3_gpio', name: 'GPIO' },
    { id: 2, type: 'drv8962', name: 'Sensed', config: sense(8) },
    { id: 3, type: 'drv8962', name: 'Blind', config: sense(0) },
    { id: 4, type: 'ina3221', name: 'Monitor' },
    { id: 5, type: 'tps55289', name: 'Rail' },
  ]
  const at = (devices: readonly ProjectDevice[]) => ({ catalog: services, board, devices: deviceList({ ...emptyPart(), devices }, services, board) })
  const state = at(own)
  const device = (id: number) => state.devices.find((d) => d.id === id)!
  const monitor = catalog.get('power_monitor')!
  const code = (contract: string, id: string) => services.contracts.get(contract)!.events.find((e) => e.id === id)!.code!

  it('offers for an operation the devices that run it, as they are wired', () => {
    const names = (variant: string) => deviceChoicesFor(state, monitor, variant).map((d) => d.name).sort()
    expect(names('get_current')).toEqual(['Monitor', 'Sensed'])
    expect(names('get_voltage')).toEqual(['Monitor'])
    expect(hasMatchingDevice(at(own.slice(0, 3)), monitor, 'get_voltage')).toBe(false)
    expect(hasMatchingDevice(at(own.slice(0, 3)), monitor)).toBe(true)
    expect(hasMatchingDevice(at([own[0]!, own[2]!]), monitor)).toBe(false)
  })

  it('is a mistake when the block of the program asks for it anyway', () => {
    const wrong = (variant: string, id: number) => {
      const project = emptyProject()
      const part = { ...emptyPart(), devices: own, program: { variables: [], blocks: [newBlock('p', 'power_monitor', { variant, device: id })] } }
      return projectDiagnostics(catalog, boardView({ ...project, boards: [{ ...project.boards[0]!, part }] }, 1), state).map((d) => d.message)
    }
    const read = variantOf(monitor, 'get_current')!.alias
    expect(wrong('get_current', 2)).toEqual([])
    expect(wrong('get_current', 3)).toEqual([`'Blind' cannot do '${read}': the pins it needs for that are not wired. Choose another device.`])
    expect(wrong('get_power', 2)).toEqual([`'Sensed' cannot do '${variantOf(monitor, 'get_power')!.alias}'. Choose another device.`])
  })

  it('has the commands of the device before the board says what it answers', () => {
    const commands = (id: number) => commandGroups(services, device(id)).find((g) => g.entry.id === 'POWER_MONITOR')?.commands.map((c) => c.command.id)
    expect([commands(2), commands(3)]).toEqual([['CURRENT'], undefined])
  })

  it('offers the events a device publishes, and where they come from', () => {
    const events = (id: number) => eventChoicesFor(state, id, undefined).map((e) => e.code)
    expect(events(5)).toContain(code('POWER_VREG', 'OCP'))
    expect(events(5)).not.toContain(code('POWER_VREG', 'UVP'))
    expect(events(2)).not.toContain(code('POWER_MONITOR', 'OCP_WARNING'))

    const places = (id: number, event?: number) => eventPlaces(state, device(id), event).map((p) => p.label)
    expect(places(5)).toEqual([])
    expect(places(5, code('POWER_VREG', 'OCP'))).toEqual([])
    expect(places(4, code('POWER_MONITOR', 'OCP_WARNING'))).toEqual(['Channel 1', 'Channel 2', 'Channel 3'])
    expect(places(4)).toEqual(['Channel 1', 'Channel 2', 'Channel 3'])
    expect(eventPlaces(state, device(2), code('HBRIDGE', 'OVERCURRENT')).map((p) => p.value)).toEqual([0, 1])
    expect(places(2, code('DEVICE', 'SUSPENDED'))).toEqual([])
    expect(places(1, code('IO', 'RISING'))).toEqual([]) // no pin has an interrupt
  })

  it('takes back the event and the channel that do not fit what was chosen before them', () => {
    const type = catalog.get('on_event')!
    const set = (values: Parameters<typeof withFieldValue>[2], field: string, value: number) => withFieldValue(state, type, values, field, value)
    const warning = code('POWER_MONITOR', 'OCP_WARNING')
    const suspended = code('DEVICE', 'SUSPENDED')
    const values = { source: 4, event: warning, channel: 2 }
    expect(set(values, 'source', 5)).toEqual({ source: 5 })
    expect(set(values, 'event', suspended)).toEqual({ source: 4, event: suspended })
    expect(set(values, 'event', code('POWER_MONITOR', 'OCP_CRITICAL'))).toEqual({ ...values, event: code('POWER_MONITOR', 'OCP_CRITICAL') })
    expect(set({ source: 4, event: suspended }, 'source', 5)).toEqual({ source: 5, event: suspended })
    expect(set(values, 'channel', 0)).toEqual({ ...values, channel: 0 })
  })
})
