import { DEVICE_OP_STATE, DEVICE_STATE } from '../../catalog/layouts'
import { ownFields } from '../../catalog/shape'
import type { BlockType, Field, Operation, OperationRow, Variant } from '../../catalog/types'
import type { Diagnostic } from '../../model/program/diagnostics'
import type { ConcretePins } from '../../model/program/pins'
import type { BlockInstance } from '../../model/program/program'
import type { StandIn } from '../../model/program/standIn'
import { utf8 } from '../../wire/format/bytes'
import { ID_NONE } from '../../wire/format/types'
import type { CodecContext, CodecRegistry } from './codecs'
import { floatBits, RAW, wireNumber, writeRaw } from './values'

/*
 * A block's state: the bytes after its pins in the ADD_BLOCK record (`custom_data`, `custom_len` long).
 *
 *   core block      the fields of the descriptor at their offsets; a formula or cases by the block's codec; a loop's span;
 *                   a text constant with its NUL after them (`overrides_text`)
 *   device block    `vm_block_device_data_t`: the device id, the operation, the idle operation, and the constant of
 *                   each input of the operation for while the input is unwired (`k[]`); one without operations (LED colours) has a
 *                   state of its own: the device id at the same place, then its fields at their offsets. One of a device type's
 *                   own commands (`integration: device`) has the command's row after it: how the board runs it
 */

export interface StateContext {
  readonly type: BlockType
  readonly instance: BlockInstance
  readonly pins: ConcretePins
  readonly variant: Variant | undefined
  /** Positions in the execution order of the run a loop block owns. */
  readonly span?: { readonly start: number; readonly end: number }
  /** The text setting that stands in for an unwired input. */
  readonly text?: StandIn
  readonly reads: CodecContext['reads']
  readonly codecs: CodecRegistry
  readonly report: (severity: Diagnostic['severity'], code: string, message: string, extra?: Partial<Diagnostic['where']>) => void
}

/** Inputs the user wired, by field id: a wired field does not need its own value. */
export type WiredFields = ReadonlySet<string>

const encodeFields = (bytes: Uint8Array, fields: readonly Field[], ctx: StateContext, wired: WiredFields): void => {
  for (const field of fields) {
    const inState = field.offset !== undefined && field.rawType !== undefined && field.rawType !== 'bytes'
    if (!inState) continue
    const given = ctx.instance.values?.[field.id]
    if (given === undefined && field.default === undefined && field.fixed === undefined) {
      if (field.required && !wired.has(field.id)) ctx.report('error', 'field-missing', `'${field.alias}' needs a value.`, { field: field.id })
      continue
    }
    const result = wireNumber(field, given)
    if (!result.ok) {
      ctx.report('error', 'field-invalid', result.message, { field: field.id })
      continue
    }
    const raw = field.rawType as Exclude<NonNullable<Field['rawType']>, 'bytes'>
    const offset = field.offset as number
    if (offset + RAW[raw].width > bytes.length) {
      ctx.report('error', 'field-outside-state', `'${field.alias}' lies outside the ${bytes.length} bytes of the block's state.`, { field: field.id })
      continue
    }
    writeRaw(bytes, offset, raw, result.number)
  }
}

/** The device a device block works on, or null (with the reason reported) when it names none. */
const deviceId = ({ type, instance, report }: StateContext): number | null => {
  if (instance.device === undefined || instance.device === null || instance.device === ID_NONE) {
    report('error', 'device-missing', `'${type.alias}' needs a device: choose which one it works on.`)
    return null
  }
  if (!Number.isInteger(instance.device) || instance.device < 0 || instance.device > 0xfffe) {
    report('error', 'device-invalid', `${instance.device} is not a device id.`)
    return null
  }
  return instance.device
}

/** The command's row and how many of its arguments the idle operation takes too: what the board has no table for. */
const encodeRow = (bytes: Uint8Array, { value }: Operation, row: OperationRow, idleArgs: number): void => {
  const S = DEVICE_OP_STATE
  writeRaw(bytes, S.op, 'u16', value)
  writeRaw(bytes, S.act, 'u8', row.act)
  writeRaw(bytes, S.count, 'u8', row.fields.length)
  row.fields.forEach((type, i) => writeRaw(bytes, S.fields + i, 'u8', type))
  row.scale.forEach((scale, i) => writeRaw(bytes, S.scale + 4 * i, 'i32', floatBits(scale)))
  row.limit.forEach((limit, i) => writeRaw(bytes, S.limit + 4 * i, 'i32', limit))
  row.results.forEach((type, i) => writeRaw(bytes, S.results + i, 'u8', type))
  row.resultScale.forEach((scale, i) => writeRaw(bytes, S.resultScale + 4 * i, 'i32', floatBits(scale)))
  writeRaw(bytes, S.address, 'u8', idleArgs)
}

/** `vm_block_device_data_t`: device id, op, idle op, the side of op, then `k[]` for the operation's input fields in the command's order. */
const encodeDevice = (ctx: StateContext, wired: WiredFields): Uint8Array | null => {
  const { type, instance, variant } = ctx
  if (!variant && type.variants.length > 0) {
    ctx.report('error', 'variant-missing', `'${type.alias}' needs one of its operations.`)
    return null
  }
  if (variant?.unsupported) {
    ctx.report('error', 'variant-unsupported', `'${variant.alias}' cannot be compiled yet: ${variant.unsupported}.`)
    return null
  }
  const operation = variant?.operation
  if (variant && !operation) {
    ctx.report('error', 'variant-unsupported', `'${variant.alias}' has no operation.`)
    return null
  }
  const device = deviceId(ctx)
  if (device === null) return null
  if (!variant || !operation) {
    const own = new Uint8Array(type.stateLength)
    writeRaw(own, DEVICE_STATE.deviceId, 'u16', device)
    encodeFields(own, type.fields, ctx, wired)
    return own
  }
  if (variant.fields.length > DEVICE_STATE.fields) {
    ctx.report('error', 'too-many-arguments', `'${variant.alias}' takes ${variant.fields.length} arguments; a device block carries ${DEVICE_STATE.fields}.`)
    return null
  }

  const bytes = new Uint8Array(type.stateLength)
  writeRaw(bytes, DEVICE_STATE.deviceId, 'u16', device)
  writeRaw(bytes, DEVICE_STATE.op, 'u16', operation.value)
  writeRaw(bytes, DEVICE_STATE.dir, 'u8', operation.dir)
  // block-level fields with an offset: `idle` is the idle operation, written at its place in the state
  encodeFields(bytes, ownFields(type, variant), ctx, wired)
  if (operation.row) encodeRow(bytes, operation, operation.row, type.idleArgs ?? 0)

  variant.fields.forEach((field, slot) => {
    const given = instance.values?.[field.id]
    if (given === undefined && field.default === undefined && field.fixed === undefined) {
      // no constant: fine while a wire supplies the value (`k` stays zero), a mistake otherwise when the argument is required
      if (field.required && !wired.has(field.id)) ctx.report('error', 'field-missing', `'${field.alias}' needs a value or a wire.`, { field: field.id })
      return
    }
    const result = wireNumber({ ...field, scale: undefined, rawType: undefined }, given)
    if (!result.ok) {
      ctx.report('error', 'field-invalid', result.message, { field: field.id })
      return
    }
    // A scaled argument keeps its constant as a float in the block's own unit; the board multiplies it on the way out.
    const scaled = operation.row ? operation.row.scale[slot] !== 0 : field.scale !== undefined && field.scale !== 0 && field.scale !== 1
    writeRaw(bytes, DEVICE_STATE.k + slot * 4, 'i32', scaled ? floatBits(result.number) : Math.round(result.number))
  })
  return bytes
}

/** The state followed by the text constant and its NUL. */
const withText = (state: Uint8Array, { field, textBytes = 0 }: StandIn, ctx: StateContext): Uint8Array => {
  const given = ctx.instance.values?.[field.id] ?? field.default ?? ''
  const text = utf8(String(given))
  if (text.length > textBytes) {
    ctx.report('error', 'text-too-long', `The text takes ${text.length} bytes; the variable holds ${textBytes}.`, { field: field.id })
  }
  const bytes = new Uint8Array(state.length + text.length + 1)
  bytes.set(state)
  bytes.set(text, state.length)
  return bytes
}

const encodeCore = (ctx: StateContext, wired: WiredFields): Uint8Array | null => {
  const { type, instance } = ctx
  if (type.stateVariable) {
    const codec = type.editor ? ctx.codecs.get(type.editor) : undefined
    if (!codec) {
      ctx.report('error', 'codec-missing', `No codec for the '${type.editor ?? type.id}' editor: the block's state cannot be built.`)
      return null
    }
    return codec.encode({
      type,
      instance,
      pins: ctx.pins,
      report: ctx.report,
      reads: ctx.reads,
    })
  }
  const bytes = new Uint8Array(type.stateLength)
  encodeFields(bytes, [...type.fields, ...(ctx.variant?.fields ?? [])], ctx, wired)
  if (type.span && ctx.span) {
    if (type.span.offset + 4 > bytes.length) ctx.report('error', 'field-outside-state', "The loop's span lies outside the block's state.")
    else {
      writeRaw(bytes, type.span.offset, 'u16', ctx.span.start)
      writeRaw(bytes, type.span.offset + 2, 'u16', ctx.span.end)
    }
  }
  return ctx.text ? withText(bytes, ctx.text, ctx) : bytes
}

/** The block's state bytes, or null (with the reason reported) when they cannot be made. */
export const encodeState = (ctx: StateContext, wired: WiredFields): Uint8Array | null =>
  ctx.type.integration === 'core' ? encodeCore(ctx, wired) : encodeDevice(ctx, wired)
