import { describe, expect, it } from 'vitest'
import type { StructDef } from '../../generated/firmware'
import { ByteWriter } from './bytes'
import { decodeValue, encodeValue } from './codec'
import { decodeStruct, encodeStruct } from './structCodec'

describe('wire format: structCodec, codec and ByteWriter', () => {
  const customDef: StructDef = {
    size: 30,
    packed: true,
    source_file: 'test',
    fields: [
      { name: 'tag', type: 'u8', offset: 0, size: 1 },
      { name: 'delta', type: 'i16', offset: 1, size: 2 },
      { name: 'count', type: 'u32', offset: 3, size: 4 },
      { name: 'ratio', type: 'f32', offset: 7, size: 4 },
      { name: 'big', type: 'u64', offset: 11, size: 8 },
      { name: 'name', type: 'string', offset: 19, size: 5 },
      { name: 'raw', type: 'bytes', offset: 24, size: 2 },
      { name: 'nums', type: 'u16', offset: 26, size: 4, count: 2 },
    ],
  }

  it('round-trips all struct field types including string truncation and number[] bytes', () => {
    const encoded = encodeStruct(customDef, {
      tag: 7,
      delta: -123,
      count: 0x12345678,
      ratio: 1.5,
      big: 0x0102030405060708n,
      name: 'abcdef',
      raw: [0xaa, 0xbb],
      nums: [10, 20],
    })
    expect(encoded).toHaveLength(30)

    const decoded = decodeStruct(customDef, encoded, 0)
    expect(decoded).toBeDefined()
    expect(decoded!.tag).toBe(7)
    expect(decoded!.delta).toBe(-123)
    expect(decoded!.count).toBe(0x12345678)
    expect(decoded!.ratio).toBeCloseTo(1.5, 5)
    expect(decoded!.big).toBe(0x0102030405060708n)
    expect(decoded!.name).toBe('abcd') // truncated to size - 1 for NUL terminator
    expect(decoded!.raw).toEqual(new Uint8Array([0xaa, 0xbb]))
    expect(decoded!.nums).toEqual([10, 20])
  })

  it('returns undefined for truncated buffers or negative baseOffset', () => {
    const buf = new Uint8Array(30)
    expect(decodeStruct(customDef, new Uint8Array(10), 0)).toBeUndefined()
    expect(decodeStruct(customDef, buf, -1)).toBeUndefined()
    expect(decodeStruct(customDef, buf, 1)).toBeUndefined()
  })

  it('round-trips encodeValue and decodeValue across object types', () => {
    expect(decodeValue('bool', encodeValue('bool', true))).toBe(true)
    expect(decodeValue('bool', encodeValue('bool', [true, false]))).toEqual([true, false])
    expect(decodeValue('u8', encodeValue('u8', 250))).toBe(250)
    expect(decodeValue('i32', encodeValue('i32', -42))).toBe(-42)
    expect(decodeValue('f32', encodeValue('f32', 2.5))).toBe(2.5)
    expect(decodeValue('ptr', encodeValue('ptr', [1, 2, 3]))).toEqual([1, 2, 3])
    const strBytes = new Uint8Array([0x68, 0x69])
    expect(decodeValue('str', encodeValue('str', strBytes))).toEqual(strBytes)
  })

  it('grows ByteWriter past initial 64-byte capacity in little-endian order', () => {
    const writer = new ByteWriter().u8(0x01).u16(0x0302).u32(0x07060504).bytes(new Uint8Array(80).fill(0xaa))
    const out = writer.finish()
    expect(writer.size).toBe(87)
    expect(out.subarray(0, 7)).toEqual(new Uint8Array([1, 2, 3, 4, 5, 6, 7]))
    expect(out[86]).toBe(0xaa)
  })
})
