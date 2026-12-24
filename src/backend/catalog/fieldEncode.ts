import { encodePinRefField } from './fieldPins'
import { PayloadError, PIN_REF_SIZE, rawWidth } from './fieldTypes'
import type { FieldInput, FieldValues, Layout, RawType, WireField } from './fieldTypes'

/*
 * Encodes structured field values into a packed little-endian command payload according to a descriptor `Layout`.
 */

const RANGE: Partial<Record<RawType, readonly [bigint, bigint]>> = {
  u8: [0n, 0xffn],
  i8: [-0x80n, 0x7fn],
  u16: [0n, 0xffffn],
  i16: [-0x8000n, 0x7fffn],
  u32: [0n, 0xffffffffn],
  i32: [-0x80000000n, 0x7fffffffn],
  u64: [0n, 0xffffffffffffffffn],
  i64: [-0x8000000000000000n, 0x7fffffffffffffffn],
}

const isFloat = (raw: RawType) => raw === 'float' || raw === 'double'

/** A choice's label or an enum member's name (or alias) as its value. */
const choiceValue = (field: WireField, text: string): number | undefined => {
  const choice = field.choices?.find((c) => c.label === text || c.name === text)
  return typeof choice?.value === 'number' ? choice.value : typeof choice?.value === 'boolean' ? Number(choice.value) : undefined
}

const numberOf = (field: WireField, input: FieldInput): number | bigint => {
  if (typeof input === 'boolean') return input ? 1 : 0
  if (typeof input === 'string') {
    const value = choiceValue(field, input)
    if (value === undefined) throw new PayloadError(`'${input}' is not a value of ${field.id}${field.choices ? ` (${field.choices.map((c) => c.name ?? c.label).join(', ')})` : ''}.`)
    return value
  }
  if (typeof input === 'number' || typeof input === 'bigint') return input
  throw new PayloadError(`${field.id} takes a number.`)
}

const writeNumber = (view: DataView, at: number, field: WireField, input: FieldInput): void => {
  const shown = numberOf(field, input)
  // A scaled field: its range is in the shown unit, the wire takes the shown value times scale (rounded for an integer).
  if (field.scale !== undefined && field.scale !== 1) {
    const n = Number(shown)
    if (field.min !== undefined && n < field.min) throw new PayloadError(`${field.id} = ${n} is below ${field.min}.`)
    if (field.max !== undefined && n > field.max) throw new PayloadError(`${field.id} = ${n} is above ${field.max}.`)
    const wire = n * field.scale
    return writeNumber(view, at, { ...field, scale: undefined, min: undefined, max: undefined }, isFloat(field.rawType) ? wire : Math.round(wire))
  }
  const value = shown
  const raw = field.rawType
  if (isFloat(raw)) {
    const n = Number(value)
    if (field.min !== undefined && n < field.min) throw new PayloadError(`${field.id} = ${n} is below ${field.min}.`)
    if (field.max !== undefined && n > field.max) throw new PayloadError(`${field.id} = ${n} is above ${field.max}.`)
    if (raw === 'float') view.setFloat32(at, n, true)
    else view.setFloat64(at, n, true)
    return
  }
  if (typeof value === 'number' && !Number.isInteger(value)) throw new PayloadError(`${field.id} = ${value} is not an integer (${raw}).`)
  const big = BigInt(value)
  const [lo, hi] = RANGE[raw]!
  if (big < lo || big > hi) throw new PayloadError(`${field.id} = ${big} does not fit ${raw}.`)
  if (field.min !== undefined && big < BigInt(Math.ceil(field.min))) throw new PayloadError(`${field.id} = ${big} is below ${field.min}.`)
  if (field.max !== undefined && big > BigInt(Math.floor(field.max))) throw new PayloadError(`${field.id} = ${big} is above ${field.max}.`)
  const n = Number(big)
  switch (raw) {
    case 'u8': return view.setUint8(at, n)
    case 'i8': return view.setInt8(at, n)
    case 'u16': return view.setUint16(at, n, true)
    case 'i16': return view.setInt16(at, n, true)
    case 'u32': return view.setUint32(at, n, true)
    case 'i32': return view.setInt32(at, n, true)
    case 'u64': return view.setBigUint64(at, big, true)
    case 'i64': return view.setBigInt64(at, big, true)
  }
}

const bytesOf = (field: WireField, input: FieldInput): Uint8Array => {
  if (input instanceof Uint8Array) return input
  if (Array.isArray(input) && input.every((b) => Number.isInteger(b) && b >= 0 && b <= 0xff)) return Uint8Array.from(input)
  throw new PayloadError(`${field.id} takes bytes.`)
}

const textOf = (field: WireField, input: FieldInput): Uint8Array => {
  if (typeof input !== 'string') throw new PayloadError(`${field.id} takes text.`)
  if (input.includes('\0')) throw new PayloadError(`${field.id} cannot hold a NUL.`)
  const text = new TextEncoder().encode(input)
  const out = new Uint8Array(text.length + 1)
  out.set(text)
  return out
}

/** The value a field gets when the caller leaves it out: its default, zero for an optional field (no pin for a pin reference); else an error. */
const missing = (field: WireField): FieldInput => {
  if (field.default !== undefined && field.default !== null) return field.default as FieldInput
  if (field.optional && field.pinRef) {
    const count = (field.size ?? PIN_REF_SIZE) / PIN_REF_SIZE
    return count === 1 ? null : new Array<null>(count).fill(null)
  }
  if (field.optional) return field.rawType === 'string' ? '' : field.rawType === 'bytes' ? new Uint8Array(field.size ?? 0) : 0
  throw new PayloadError(`${field.label} is not set.`)
}

/** The payload of a layout from the values by field id. A field that is not in the layout is an error (a misspelt id). */
export const encodeFields = (layout: Layout, values: FieldValues = {}): Uint8Array => {
  const known = new Set(layout.fields.map((f) => f.id))
  const unknown = Object.keys(values).filter((id) => !known.has(id))
  if (unknown.length > 0) throw new PayloadError(`No field ${unknown.join(', ')} here (${[...known].join(', ') || 'none'}).`)
  const parts: { at: number; bytes: Uint8Array }[] = []
  const fixed = new Uint8Array(layout.fixed)
  const view = new DataView(fixed.buffer)
  for (const field of layout.fields) {
    const input = values[field.id] === undefined ? missing(field) : values[field.id]!
    if (field.pinRef) {
      fixed.set(encodePinRefField(field, input), field.offset)
      continue
    }
    if (input === null) throw new PayloadError(`${field.id} takes a value, not null.`)
    if (field.rawType === 'bytes' || field.rawType === 'string') {
      const bytes = field.rawType === 'bytes' ? bytesOf(field, input) : textOf(field, input)
      if (field.size === undefined) {
        parts.push({ at: field.offset, bytes })
        continue
      }
      if (bytes.length > field.size || (field.rawType === 'bytes' && bytes.length !== field.size)) throw new PayloadError(`${field.id} is ${field.size} bytes, not ${bytes.length}.`)
      fixed.set(bytes, field.offset)
      continue
    }
    const width = rawWidth(field.rawType)!
    const count = (field.size ?? width) / width
    if (count === 1) {
      writeNumber(view, field.offset, field, input)
      continue
    }
    if (!Array.isArray(input) || input.length !== count) throw new PayloadError(`${field.id} takes ${count} values.`)
    input.forEach((item: FieldInput, i: number) => writeNumber(view, field.offset + i * width, field, item))
  }
  if (parts.length === 0) return fixed
  const tail = parts[0]!
  const out = new Uint8Array(tail.at + tail.bytes.length)
  out.set(fixed)
  out.set(tail.bytes, tail.at)
  return out
}
