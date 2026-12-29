import { describe, expect, it } from 'vitest'
import { createEngine } from '../create'
import { newBlock } from '../model/program/program'
import type { BlockInstance, Project } from '../model/program/program'
import { decodeStruct, structSize } from '../wire/format/structCodec'
import type { LoadFrame } from '../wire'
import type { Compiled } from './tune'

const engine = createEngine()

const compiled = (project: Project): Compiled => {
  const result = engine.compile(project, { allEnableOuts: true })
  expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
  return { project, result }
}

const eno = (block: string) => ({ kind: 'eno', block }) as const
const variables: Project['variables'] = [
  { id: 'x', kind: 'value', name: 'x', type: 'f32', count: 1, initial: 0 },
  { id: 'label', kind: 'value', name: 'label', type: 'str', count: 16, initial: '' },
]
const x = { kind: 'variable', path: { root: 'x', steps: [] } } as const

const every = newBlock('every', 'periodic', { values: { period: 500, time_base: 0 } })
const timer = newBlock('timer', 'timer', { enables: [eno('every')], values: { pt: 100 } })
const formula = newBlock('formula', 'expr', { groups: { inputs: 1 }, inputs: [x], editor: { text: 'in0 * 2' } })
const motor = newBlock('motor', 'dc_motor', { variant: 'speed', device: 22, values: { speed_x10: 30 } })
const blocks = [every, timer, formula, motor]

const tune = (change: Partial<Record<string, Partial<BlockInstance>>>, more: Partial<Project> = {}): LoadFrame[] | undefined =>
  engine.tune(compiled({ variables, blocks }), compiled({ variables, blocks: blocks.map((b) => ({ ...b, ...change[b.id] })), ...more }))

/** The record of a frame: the block it is for, and its state as the board has it after the change. */
const applied = (frame: LoadFrame) => {
  expect(frame.op).toBe(engine.wire!.ops.patchBlock)
  const head = decodeStruct('vm_wire_patch_t', frame.payload, 0)!
  const [offset, length] = [Number(head.offset), Number(head.len)]
  const at = structSize('vm_wire_patch_t')
  expect(frame.payload.length).toBe(at + 2 * length)
  const { result } = compiled({ variables, blocks })
  const state = result.ir!.blocks[Number(head.blk_id)]!.state.slice()
  for (let i = 0; i < length; i++) {
    const mask = frame.payload[at + length + i]!
    state[offset + i] = (state[offset + i]! & ~mask) | (frame.payload[at + i]! & mask)
  }
  return { block: result.order[Number(head.blk_id)], state, length }
}
const stateOf = (block: BlockInstance) => {
  const { result } = compiled({ variables, blocks: blocks.map((b) => (b.id === block.id ? block : b)) })
  return result.ir!.blocks[result.ids.blocks.get(block.id)!]!.state
}

describe('tuneFrames', () => {
  it('sends the bytes of the changed value alone', () => {
    const values = { period: 501, time_base: 0 }
    const frames = tune({ every: { values } })!
    expect(frames).toHaveLength(1)
    expect(applied(frames[0]!)).toEqual({ block: 'every', state: stateOf({ ...every, values }), length: 1 })
  })

  it('changes each block that was edited, a device block and a constant in a formula too', () => {
    const change = { timer: { values: { pt: 90000 } }, formula: { editor: { text: 'in0 * 3.5' } }, motor: { values: { speed_x10: -45.5, idle: 65284 } } }
    const frames = tune(change)!
    const after = frames.map(applied)
    expect(after.map((a) => a.block).sort()).toEqual(['formula', 'motor', 'timer'])
    for (const a of after) expect(a.state).toEqual(stateOf({ ...blocks.find((b) => b.id === a.block)!, ...change[a.block as keyof typeof change] }))
  })

  it('has nothing to send for an edit the board does not see', () => {
    expect(tune({ every: { name: 'Twice a second' } })).toEqual([])
  })

  it('needs a load when the size, a wire, a block, a variable or a block setting changes', () => {
    expect(tune({ formula: { editor: { text: 'in0 * 2 + 1' } } })).toBeUndefined()
    expect(tune({ timer: { enables: [] } })).toBeUndefined()
    expect(tune({ timer: { onError: 'stop' } })).toBeUndefined()
    expect(tune({}, { blocks: blocks.slice(1).map((b) => ({ ...b, enables: [] })) })).toBeUndefined()
    expect(tune({}, { variables: [{ ...variables[0]!, initial: 1 } as Project['variables'][number], variables[1]!] })).toBeUndefined()
  })

  it('needs a load when a block works on something else: another device, operation or channel', () => {
    expect(tune({ motor: { device: 23 } })).toBeUndefined()
    expect(tune({ motor: { variant: 'stop', values: {} } })).toBeUndefined()
    const listen = (channel: number): Compiled => compiled({ variables, blocks: [newBlock('in', 'mqtt_recv', { values: { channel } })] })
    expect(engine.tune(listen(20), listen(21))).toBeUndefined()
  })
})
