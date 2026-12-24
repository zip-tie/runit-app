import firmwareJson from '@generated/common/firmware.json'

/*
 * Firmware wire constants, struct layouts, lookup tables and LVGL metadata generated from the C headers and sources by
 * `runit-esp/tools/descriptors/generate_firmware.py` (`generated/common/firmware.json`).
 *
 * Defaults to the Vite-bundled JSON; `setFirmware()` replaces it at startup when an external descriptor bundle is loaded
 * without rebuilding the app.
 */

export type StructFieldType = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'u64' | 'i64' | 'f32' | 'bytes' | 'string'

export interface StructField {
  readonly name: string
  readonly type: StructFieldType
  readonly offset: number
  readonly size: number
  readonly count?: number
}

export interface StructDef {
  readonly size: number
  readonly packed: boolean
  readonly source_file: string
  readonly fields?: readonly StructField[]
}

export interface ObjWidthSpec {
  readonly wire: number
  readonly mem: number
}

export interface ExprOpSpec {
  readonly pops: number
  readonly pushes: number
  readonly arg: 'none' | 'input' | 'const'
}

export interface LvglSpec {
  readonly dpi: number
  readonly led_bright_min: number
  readonly chart_point_cnt_def: number
  readonly font_line_heights: Readonly<Record<string, number>>
}

export interface FirmwareSpec {
  readonly schemaVersion: number
  readonly kind: 'firmware'
  readonly constants: Readonly<Record<string, number | string>>
  readonly structs: Readonly<Record<string, StructDef>>
  readonly tables: {
    readonly vm_obj_widths: Readonly<Record<string, ObjWidthSpec>>
    readonly vm_expr_ops: {
      readonly float: Readonly<Record<string, ExprOpSpec>>
      readonly bit: Readonly<Record<string, ExprOpSpec>>
    }
    readonly vm_screen_slot_format: Readonly<Record<string, number>>
  }
  readonly lvgl: LvglSpec
}

let activeFirmware: FirmwareSpec = firmwareJson as unknown as FirmwareSpec

/** The active firmware metadata (bundled `generated/common/firmware.json`, or the runtime-loaded override). */
export const getFirmware = (): FirmwareSpec => activeFirmware

/** Replaces the active firmware metadata (used by the runtime bundle loader before the app mounts). */
export const setFirmware = (spec: FirmwareSpec): void => {
  activeFirmware = spec
}

/** Numeric constant from `firmware.json`; throws if missing or not a number. */
export const firmwareConst = (name: string): number => {
  const value = activeFirmware.constants[name]
  if (typeof value !== 'number') throw new Error(`generated/common/firmware.json has no numeric constant '${name}'.`)
  return value
}

/** String constant from `firmware.json`; throws if missing or not a string. */
export const firmwareString = (name: string): string => {
  const value = activeFirmware.constants[name]
  if (typeof value !== 'string') throw new Error(`generated/common/firmware.json has no string constant '${name}'.`)
  return value
}

/** Struct layout definition from `firmware.json`; throws if missing. */
export const firmwareStruct = (name: string): StructDef => {
  const def = activeFirmware.structs[name]
  if (!def) throw new Error(`generated/common/firmware.json has no struct '${name}'.`)
  return def
}

/** Field definition inside a struct from `firmware.json`; throws if missing. */
export const firmwareField = (structName: string, fieldName: string): StructField => {
  const def = firmwareStruct(structName)
  const field = def.fields?.find((f) => f.name === fieldName)
  if (!field) throw new Error(`Struct '${structName}' in generated/common/firmware.json has no field '${fieldName}'.`)
  return field
}
