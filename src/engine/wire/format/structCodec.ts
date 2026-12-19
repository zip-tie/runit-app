import { firmwareField, firmwareStruct } from '../../generated/firmware'
import type { StructDef, StructField } from '../../generated/firmware'

/*
 * Generic binary codec for C structs described in `generated/common/firmware.json`.
 *
 * Separates wire-format translation (`app <-> packet <-> C struct`) from struct layout data: when a C struct's field order
 * or width changes, regenerating `firmware.json` updates every encoder/decoder that uses this codec without touching
 * application logic.
 */

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

export type StructFieldValue = number | bigint | string | Uint8Array | readonly number[]
export type StructValues = Readonly<Record<string, StructFieldValue>>

/** Byte size of a C struct published in `firmware.json`. */
export const structSize = (name: string): number => firmwareStruct(name).size

/** Byte offset of a named field inside a C struct published in `firmware.json`. */
export const structOffset = (structName: string, fieldName: string): number => firmwareField(structName, fieldName).offset

const readScalar = (view: DataView, type: StructField['type'], offset: number): number | bigint => {
  switch (type) {
    case 'u8': return view.getUint8(offset)
    case 'i8': return view.getInt8(offset)
    case 'u16': return view.getUint16(offset, true)
    case 'i16': return view.getInt16(offset, true)
    case 'u32': return view.getUint32(offset, true)
    case 'i32': return view.getInt32(offset, true)
    case 'u64': return view.getBigUint64(offset, true)
    case 'i64': return view.getBigInt64(offset, true)
    case 'f32': return view.getFloat32(offset, true)
    default: throw new Error(`Unsupported scalar type '${type}' in structCodec.`)
  }
}

const writeScalar = (view: DataView, type: StructField['type'], offset: number, value: number | bigint): void => {
  switch (type) {
    case 'u8': view.setUint8(offset, Number(value) & 0xff); break
    case 'i8': view.setInt8(offset, Number(value)); break
    case 'u16': view.setUint16(offset, Number(value) & 0xffff, true); break
    case 'i16': view.setInt16(offset, Number(value), true); break
    case 'u32': view.setUint32(offset, Number(value) >>> 0, true); break
    case 'i32': view.setInt32(offset, Number(value) | 0, true); break
    case 'u64': view.setBigUint64(offset, BigInt(value), true); break
    case 'i64': view.setBigInt64(offset, BigInt(value), true); break
    case 'f32': view.setFloat32(offset, Number(value), true); break
    default: throw new Error(`Unsupported scalar type '${type}' in structCodec.`)
  }
}

/** Encodes a C struct into a little-endian `Uint8Array` using its layout in `firmware.json`. */
export const encodeStruct = (nameOrDef: string | StructDef, values: StructValues): Uint8Array => {
  const def = typeof nameOrDef === 'string' ? firmwareStruct(nameOrDef) : nameOrDef
  const out = new Uint8Array(def.size)
  const view = new DataView(out.buffer)
  for (const f of def.fields ?? []) {
    const val = values[f.name]
    if (val === undefined) continue
    if (f.type === 'bytes') {
      const bytes = val instanceof Uint8Array ? val : Uint8Array.from(val as readonly number[])
      out.set(bytes.subarray(0, f.size), f.offset)
    } else if (f.type === 'string') {
      const bytes = textEncoder.encode(String(val))
      out.set(bytes.subarray(0, Math.max(0, f.size - 1)), f.offset)
    } else if (f.count !== undefined && Array.isArray(val)) {
      const step = f.size / f.count
      for (let i = 0; i < Math.min(f.count, val.length); i++) {
        writeScalar(view, f.type, f.offset + i * step, val[i]!)
      }
    } else {
      writeScalar(view, f.type, f.offset, val as number | bigint)
    }
  }
  return out
}

/** Decodes a C struct from `bytes` starting at `baseOffset` using its layout in `firmware.json`; returns undefined if truncated. */
export const decodeStruct = (nameOrDef: string | StructDef, bytes: Uint8Array, baseOffset = 0): Record<string, StructFieldValue> | undefined => {
  const def = typeof nameOrDef === 'string' ? firmwareStruct(nameOrDef) : nameOrDef
  if (baseOffset < 0 || baseOffset + def.size > bytes.length) return undefined
  const view = new DataView(bytes.buffer, bytes.byteOffset + baseOffset, def.size)
  const out: Record<string, StructFieldValue> = {}
  for (const f of def.fields ?? []) {
    if (f.type === 'bytes') {
      out[f.name] = bytes.slice(baseOffset + f.offset, baseOffset + f.offset + f.size)
    } else if (f.type === 'string') {
      const slice = bytes.subarray(baseOffset + f.offset, baseOffset + f.offset + f.size)
      const nul = slice.indexOf(0)
      out[f.name] = textDecoder.decode(nul >= 0 ? slice.subarray(0, nul) : slice)
    } else if (f.count !== undefined) {
      const step = f.size / f.count
      const arr: number[] = []
      for (let i = 0; i < f.count; i++) arr.push(Number(readScalar(view, f.type, f.offset + i * step)))
      out[f.name] = arr
    } else {
      out[f.name] = readScalar(view, f.type, f.offset)
    }
  }
  return out
}
