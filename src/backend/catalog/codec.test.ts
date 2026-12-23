import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions } from '../definitions'
import { decodeFields, encodeFields, PayloadError, PIN_REF_SIZE, type Layout } from './codec'
import { decodeStruct, encodeStruct, structOffset, structSize } from './structCodec'

describe('catalog codec and structCodec', () => {
  const defs = bundledLinkDefinitions()

  it('round-trips scalar, string, bytes and PinRef fields via encodeFields/decodeFields', () => {
    const layout: Layout = {
      fixed: 20,
      variable: false,
      fields: [
        { id: 'u16val', label: 'U16', type: 'integer', rawType: 'u16', offset: 0, size: 2, min: 0, max: 1000, optional: false, pinRef: false },
        { id: 'flag', label: 'Flag', type: 'boolean', rawType: 'u8', offset: 2, size: 1, optional: false, pinRef: false },
        { id: 'temp', label: 'Temp', type: 'number', rawType: 'float', offset: 3, size: 4, optional: false, pinRef: false },
        { id: 'pin', label: 'Pin', type: 'pin', rawType: 'bytes', offset: 7, size: PIN_REF_SIZE, optional: false, pinRef: true, pinNone: { device: 0xff, pin: 0xff } },
        { id: 'unused', label: 'Unused', type: 'pin', rawType: 'bytes', offset: 7 + PIN_REF_SIZE, size: PIN_REF_SIZE, optional: true, pinRef: true, pinNone: { device: 0xff, pin: 0xff } },
        { id: 'name', label: 'Name', type: 'string', rawType: 'string', offset: 11, size: 6, optional: false, pinRef: false },
        { id: 'raw', label: 'Raw', type: 'bytes', rawType: 'bytes', offset: 17, size: 3, optional: false, pinRef: false },
      ],
    }

    const encoded = encodeFields(layout, {
      u16val: 512,
      flag: true,
      temp: 23.5,
      pin: { device: 3, pin: 14 },
      unused: null,
      name: 'runIT',
      raw: new Uint8Array([0x0a, 0x0b, 0x0c]),
    })
    expect(encoded).toHaveLength(20)

    const decoded = decodeFields(layout, encoded)
    expect(decoded.u16val).toBe(512)
    expect(decoded.flag).toBe(true)
    expect(decoded.temp).toBeCloseTo(23.5, 5)
    expect(decoded.pin).toEqual({ device: 3, pin: 14 })
    expect(decoded.unused).toBeNull()
    expect(decoded.name).toBe('runIT')
    expect(decoded.raw).toEqual(new Uint8Array([0x0a, 0x0b, 0x0c]))
  })

  it('throws PayloadError on out-of-range values and missing required fields', () => {
    const layout: Layout = {
      fixed: 2,
      variable: false,
      fields: [
        { id: 'pct', label: 'Pct', type: 'integer', rawType: 'u8', offset: 0, size: 1, min: 0, max: 100, optional: false, pinRef: false },
        { id: 'mode', label: 'Mode', type: 'integer', rawType: 'u8', offset: 1, size: 1, optional: false, pinRef: false },
      ],
    }

    expect(() => encodeFields(layout, { pct: 101, mode: 0 })).toThrow(PayloadError)
    expect(() => encodeFields(layout, { pct: 50 })).toThrow(PayloadError)
    expect(() => decodeFields(layout, new Uint8Array([1]))).toThrow(PayloadError)
  })

  it('encodes and decodes firmware structs using generated offsets and sizes', () => {
    expect(structSize('cmd_hdr_t')).toBe(defs.frameHead)
    expect(structOffset('cmd_hdr_t', 'seq')).toBeGreaterThan(0)

    const encodedHdr = encodeStruct('cmd_hdr_t', { type: 0x01, src: 2, key: 7, seq: 0x1234 })
    expect(encodedHdr).toHaveLength(defs.frameHead)
    expect(decodeStruct('cmd_hdr_t', encodedHdr, 0)).toEqual({ type: 0x01, src: 2, key: 7, seq: 0x1234 })

    const fields = { boot_id: 0xdeadbeef, build_id: 0x01020304, peer_boot_id: 0x89abcdef, open: 1 }
    const hello = encodeStruct('sys_session_hello_t', fields)
    expect(hello).toHaveLength(structSize('sys_session_hello_t'))
    expect(decodeStruct('sys_session_hello_t', hello, 0)).toEqual(fields)
  })
})
