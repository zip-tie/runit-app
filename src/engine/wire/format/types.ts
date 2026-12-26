import { firmwareConst, firmwareStruct, getFirmware } from '../../generated/firmware'

/*
 * The vocabulary of the VM wire format. Sizes, limits and element widths are loaded from `generated/common/firmware.json`
 * (extracted automatically from `vm_obj.h`, `vm_block.h`, `vm_obj_access_core.h`, `vm_wire.h`). Op ids and enum values
 * arrive in a WireDefinitions (definitions.ts), read from `generated/common/enums.json`.
 */

/** Element type of an object (`vm_obj_t_e`, minus VM_OBJ_NONE). */
const OBJ_TYPES = ['ptr', 'u8', 'u32', 'i32', 'f32', 'bool', 'str'] as const
export type ObjType = (typeof OBJ_TYPES)[number]

export type Scalar = number | boolean
/** A value as the user states it: one element, a list, or raw bytes (already in wire form). */
export type Value = Scalar | readonly Scalar[] | Uint8Array

/**
 * Bytes of one element on the wire and in the board's memory (`firmware.tables.vm_obj_widths`, extracted from
 * `VM_OBJ_PTR_WIRE_SIZE` and `VM_OBJ_TYPE_SHIFTS` in `vm_obj.h`). `payload_size` counts memory bytes.
 */
export const OBJ_WIDTH: Readonly<Record<ObjType, { readonly wire: number; readonly mem: number }>> =
  getFirmware().tables.vm_obj_widths as Readonly<Record<ObjType, { readonly wire: number; readonly mem: number }>>

/** Longest object tag (`VM_OBJ_NAME_MAX`: the name length is 4 bits in the object head). */
export const NAME_MAX = firmwareConst('VM_OBJ_NAME_MAX')

/** "No id": an unwired pin, no ENO. The board refuses it as the id of a new object, accessor or block (`VM_ID_NONE`). */
export const ID_NONE = firmwareConst('VM_ID_NONE')

/** Bytes in front of an object's payload in the board's memory (`VM_OBJ_MEM_HEAD_SIZE`): its 4-byte head and the window of its last change. */
export const OBJ_MEM_HEAD_SIZE = firmwareConst('VM_OBJ_MEM_HEAD_SIZE')

/** Bytes of the fixed part of a block in memory (`sizeof(vm_block_data_t)`) and of one pin pointer. */
export const BLOCK_HEADER_SIZE = firmwareStruct('vm_block_data_t').size
export const POINTER_SIZE = firmwareConst('POINTER_SIZE')

/** Bytes of an accessor header and of one index step in memory (`sizeof(vm_accessor_t)`, `sizeof(vm_index_t)`). They feed the arena size. */
export const ACCESSOR_HEADER_SIZE = firmwareStruct('vm_accessor_t').size
export const INDEX_STEP_SIZE = firmwareStruct('vm_index_t').size

/** One step of an accessor path, in wire terms: a fixed element, an element named by another accessor's value, or a child by name. */
export type IndexStep =
  | { readonly kind: 'literal'; readonly value: number }
  | { readonly kind: 'ref'; readonly accessor: number }
  | { readonly kind: 'name'; readonly name: string }

/** Execution control commands the app sends (`vm_exec_command_e`). */
const EXEC_COMMANDS = ['scan', 'once', 'block', 'next', 'restart', 'normal', 'pause', 'resume', 'reset', 'ackFault', 'retainClear'] as const
export type ExecCommand = (typeof EXEC_COMMANDS)[number]
