import { describe, expect, it } from 'vitest'
import { bundledEnums } from '@backend'
import { blocksFromGenerated } from './fromGenerated'
import type { GeneratedInput } from './fromGenerated'
import { getEngineBundle } from '../generated'
import { DEVICE_OP_STATE } from './layouts'

const T = (name: string) => bundledEnums().vm_dev_ftype_e!.members.find((m) => m.name === `VM_DEV_F_${name}`)!.value
const ACT = (name: string) => bundledEnums().vm_dev_act_e!.members.find((m) => m.name === `VM_DEV_ACT_${name}`)!.value

const DEVICE = {
  id: 'probe',
  commands: [
    { id: 'reading', op: 0, read: {
      args: { fields: [{ id: 'channel', raw_type: 'u8', type: 'integer' }] },
      returns: { fields: [{ id: 'channel', raw_type: 'u8' }, { id: 'temp_mC', raw_type: 'i32' }, { id: 'ok', raw_type: 'u8' }] } } },
    { id: 'gain', op: 1, write: { args: { fields: [
      { id: 'channel', raw_type: 'u8', type: 'integer' }, { id: 'gain', raw_type: 'float' }, { id: 'speed_x10', raw_type: 'i16', scale: 10 },
      { id: 'on', raw_type: 'u8', type: 'choice', options: [{ label: 'Off', value: 0 }, { label: 'On', value: 1 }] },
    ] } } },
    { id: 'off', op: 2, write: { args: { fields: [{ id: 'channel', raw_type: 'u8', type: 'integer' }] } } },
    { id: 'raw', op: 3, read: { returns: { fields: [{ id: 'data', raw_type: 'bytes' }] } } },
  ],
}

const block = (variants: readonly object[], fields: readonly object[] = []) => {
  const input = {
    ...getEngineBundle(),
    blocks: [{ id: 'probe', alias: 'Probe', description: '', category: 'device', integration: 'device', device: { device_type: 'probe' }, activation: { kind: 'enabled', text: 'x' }, variants, fields }],
    devices: [DEVICE], contracts: [], enums: bundledEnums(),
  } as unknown as GeneratedInput
  return blocksFromGenerated(input).blocks[0]!
}

describe("the row of a device type's own command", () => {
  it('has the types of the command and the scales of the block, with no table on the board', () => {
    const type = block([
      { id: 'read', alias: 'Read', op: 'reading', returns: { temp_mC: { scale: 1000 } } },
      { id: 'set', alias: 'Set', op: 'gain', args: { speed_x10: { scale: 10, hold: 1000 } } },
      { id: 'off', alias: 'Off', op: 'off', activation: { kind: 'enable-rising', text: 'once' } },
    ])

    expect([type.wireId, type.stateLength]).toEqual([DEVICE_OP_STATE.wireId, DEVICE_OP_STATE.size])
    expect(type.variants.map((v) => v.operation?.row)).toEqual([
      { act: ACT('READ'), fields: [T('U8')], scale: [0], limit: [0], results: [T('I32'), T('U8')], resultScale: [1000, 0] },
      { act: ACT('CHANGE'), fields: [T('U8'), T('F32'), T('I16'), T('B')], scale: [0, 1, 10, 0], limit: [0, 0, 1000, 0], results: [], resultScale: [] },
      { act: ACT('EDGE'), fields: [T('U8')], scale: [0], limit: [0], results: [], resultScale: [] },
    ])
  })

  it('tells how many arguments the operation of a disabled block takes', () => {
    const idle = { id: 'idle', alias: 'Idle', type: 'enum', options: [{ value: 0, alias: 'Hold' }, { value: 0xff02, alias: 'Off' }] }

    expect(block([{ id: 'set', alias: 'Set', op: 'gain' }], [idle]).idleArgs).toBe(1)
    expect(block([{ id: 'set', alias: 'Set', op: 'gain' }]).idleArgs).toBeUndefined()
  })

  it('says why a command cannot be a block', () => {
    expect(block([{ id: 'raw', alias: 'Raw', op: 'raw' }]).variants[0]!.unsupported).toContain("'data' is of a type")
  })
})
