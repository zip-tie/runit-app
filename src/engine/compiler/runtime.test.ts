import { describe, expect, it } from 'vitest'
import { createEngine } from '../create'
import { encodeStruct } from '../wire/format/structCodec'

describe('runtime helpers', () => {
  const engine = createEngine()

  const compiledProject = () => {
    const result = engine.compile({
      variables: [
        { id: 'v_u32', kind: 'value', name: 'count', type: 'u32', count: 1, initial: 1, subscribed: true },
        { id: 'v_f32', kind: 'value', name: 'temp', type: 'f32', count: 1, initial: 2.5, subscribed: true },
        { id: 'v_bool', kind: 'value', name: 'flag', type: 'bool', count: 1, initial: false },
      ],
      blocks: [],
    })
    expect(result.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    return result
  }

  it('builds setData write frames for compiled variables and throws for unknown ids', () => {
    const result = compiledProject()
    const frames = engine.write(result, [
      { variable: 'v_u32', value: 42 },
      { variable: 'v_f32', value: 3.5 },
      { variable: 'v_bool', value: true },
    ])
    expect(frames.length).toBeGreaterThan(0)
    expect(frames.every((f) => f.op === engine.wire!.ops.setData)).toBe(true)

    expect(() => engine.write(result, [{ variable: 'missing', value: 1 }])).toThrow(RangeError)
  })

  it('creates a watch plan within engine limits', () => {
    const result = compiledProject()
    const plan = engine.watch(result)
    expect(plan.ids.length).toBeGreaterThan(0)
    expect(plan.ids.length).toBeLessThanOrEqual(engine.limits.subscribeMax)
    expect(plan.dropped).toBe(0)
    expect(plan.targets.size).toBe(plan.ids.length)
  })

  it('decodes telemetry SET_DATA frames back into variable id and typed value', () => {
    const result = compiledProject()
    const reader = engine.telemetry(result)
    const objId = result.ids.variables.get('v_u32')!

    const data = new Uint8Array(4)
    new DataView(data.buffer).setUint32(0, 123456, true)

    const frameHdr = encodeStruct('vm_sub_frame_hdr', { op: engine.wire!.ops.setData, count: 1 })
    const dataHdr = encodeStruct('vm_wire_data_t', { id: objId, start_idx: 0, byte_len: data.length })
    const packet = new Uint8Array(frameHdr.length + dataHdr.length + data.length)
    packet.set(frameHdr, 0)
    packet.set(dataHdr, frameHdr.length)
    packet.set(data, frameHdr.length + dataHdr.length)

    const update = reader.read(packet)
    expect(update).toBeDefined()
    expect(update!.objects).toEqual([])
    expect(update!.values).toHaveLength(1)
    expect(update!.values[0]).toMatchObject({
      id: objId,
      start: 0,
      type: 'u32',
      value: 123456,
      variable: 'v_u32',
    })
  })
})
