import { describe, expect, it } from 'vitest'
import { onboardActionIds } from '@backend'
import { createEngine, newBlock } from '@engine'
import type { BlockInstance } from '@engine'
import { boardView, emptyPart, emptyProject } from '../project/projectFile'
import type { BoardPart } from '../project/projectFile'
import { projectDiagnostics } from './useBlocks'

describe('what a program names of the project', () => {
  const { catalog } = createEngine()
  const variables: BoardPart['program']['variables'] = [{ kind: 'value', id: 'var1', name: 'speed', type: 'f32', count: 1 }]
  const wrong = (blocks: readonly BlockInstance[], change: Partial<BoardPart> = {}) => {
    const project = emptyProject()
    const part = { ...emptyPart(), ...change, program: { variables, blocks } }
    return projectDiagnostics(catalog, boardView({ ...project, boards: [{ ...project.boards[0]!, part }] }, 1), []).map((d) => [d.code, d.where.id, d.where.field])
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
