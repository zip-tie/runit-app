import { structSize } from './structCodec'

/*
 * Wire field types, layout descriptors and payload errors shared by field encoders, decoders and range helpers.
 */

export const RAW_TYPES = ['u8', 'i8', 'u16', 'i16', 'u32', 'i32', 'u64', 'i64', 'float', 'double', 'bytes', 'string'] as const
export type RawType = (typeof RAW_TYPES)[number]

/** The width of the C type a raw type names; undefined for `bytes` and `string`, whose length is the field's. */
export const rawWidth = (raw: RawType): number | undefined =>
  ({ u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, u64: 8, i64: 8, float: 4, double: 8 })[raw as Exclude<RawType, 'bytes' | 'string'>]

export interface Choice {
  readonly label: string
  readonly value: number | string | boolean
  /** The enum member's name, for an `enum` field. */
  readonly name?: string
  readonly description?: string
}

/** A pin of a device (`sys_io_pin_t`, sys_io_contract.md); `null` where a pin is unused. */
export interface PinRef {
  readonly device: number
  readonly pin: number
}

/** `sizeof(sys_io_pin_t)`: u8 device, u8 pin (packed, from `firmware.json`). */
export const PIN_REF_SIZE = structSize('sys_io_pin_t')

/** Condition for enabling a form field based on sibling field values (`enabled_when` in descriptors). */
export type EnabledWhen = Readonly<Record<string, number | string | boolean | readonly (number | string | boolean)[]>>

export interface WireField {
  readonly id: string
  readonly label: string
  readonly description?: string
  /** The field's type for a form (`integer`, `number`, `boolean`, `choice`, `enum`, `pin`, `device`, `bitmask`, `string`, `color`: a list of colours, 4 bytes each: red, green, blue, white). */
  readonly type: string
  readonly rawType: RawType
  readonly offset: number
  /** Undefined: the field runs to the end of the payload. */
  readonly size?: number
  readonly unit?: string
  readonly min?: number
  readonly max?: number
  readonly step?: number
  /** The wire value is the shown value times `scale` (`scale` of the descriptor): min, max, step and the values are in the shown unit. */
  readonly scale?: number
  /** What the app may draw instead of the field's own control (`control`): a slider for a number with a range, a switch for a choice of two. */
  readonly control?: 'slider' | 'switch'
  /** How a whole number is shown (`display` of the descriptor): in hex, typed so too (an address, a register), or as the list of a device's pins (a mask, bit n = pin n). */
  readonly display?: 'hex' | 'pin_mask'
  readonly default?: unknown
  readonly optional: boolean
  /** The values of a `choice` field, or of an `enum` field from its group in `enums.json`. */
  readonly choices?: readonly Choice[]
  /** The named bits of a `bitmask` field: the only ones the form offers. */
  readonly bits?: readonly { readonly bit: number; readonly label: string }[]
  readonly enum?: string
  /** An array field whose element i stands for the member of value i of this enum group (`index_enum`): its column names. */
  readonly indexEnum?: string
  readonly requiresContract?: string
  readonly requires?: string
  /** A pin reference that takes only pins of the chip itself (`soc_pin`): a peripheral of the chip drives it. */
  readonly ofChip?: boolean
  /** A `pin` field of a device command: the states the pin must be in for the command (`pin_state`: unconfigured, configured, input, output, pwm, adc, dac; any of them). */
  readonly pinState?: readonly string[]
  readonly pinRef: boolean
  /** The values of an unused pin, for a `pinRef` field. */
  readonly pinNone?: PinRef
  /** When present, the UI disables this field unless every referenced sibling field matches its expected value(s). */
  readonly enabledWhen?: EnabledWhen
  /** The part of a colour the number is, 0 to 255 (`color_part`): a colour dial sets the three together. */
  readonly colorPart?: 'red' | 'green' | 'blue'
  /** Shown only for a device whose config holds these values, by config field id (`config_when`). */
  readonly configWhen?: Readonly<Record<string, number | string | boolean>>
}

export interface Layout {
  /** The C struct it is (`struct` in the descriptor). */
  readonly struct?: string
  readonly fields: readonly WireField[]
  /** The bytes of the fixed part; the whole payload unless the last field runs to the end. */
  readonly fixed: number
  /** The last field has no size. */
  readonly variable: boolean
  /** A run of such structs, one per row (`array` in the descriptor: the rows of a matrix). */
  readonly array?: boolean
}

export type FieldValue = number | bigint | boolean | string | Uint8Array | PinRef | null | readonly (number | bigint | boolean)[] | readonly (PinRef | null)[]
/**
 * What a caller gives for a field: a number, a boolean, a choice's label or an enum member's name, bytes, a string, a list for an
 * array field, a `{ device, pin }` (or `null`, no pin) for a pin reference.
 */
export type FieldInput = FieldValue | readonly number[]
export type FieldValues = Readonly<Record<string, FieldInput>>
export type FieldRecord = Readonly<Record<string, FieldValue>>

export class PayloadError extends RangeError {
  constructor(message: string) {
    super(message)
    this.name = 'PayloadError'
  }
}
