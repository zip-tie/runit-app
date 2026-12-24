import type { GeneratedInput } from '../catalog/fromGenerated'
import type { WireDefinitions } from '../wire/format/definitions'
import { getEngineBundle, setEngineBundle } from './bundle'
import type { EngineBundle } from './bundle'
import { firmwareConst, firmwareField, firmwareString, firmwareStruct, getFirmware, setFirmware } from './firmware'
import type { ExprOpSpec, FirmwareSpec, LvglSpec, ObjWidthSpec, StructDef, StructField, StructFieldType } from './firmware'
import { frameHeadFromGenerated, frameMaxFromGenerated, limitsFromGenerated } from './limits'
import type { GeneratedLimits } from './limits'
import { wireDefinitions } from './wire'
import type { EnumTables, VmContract } from './wire'

/*
 * The one place the engine touches generated/ (the bundle `runit-esp/tools/descriptors/generate_bundle.py` copies from
 * runit-esp/components/, or an external bundle loaded at startup via `setEngineBundle`). Everything else takes parsed
 * definitions as arguments, so tests and other apps can supply their own.
 */

export type { ContractCommand, EnumMember, EnumTable, EnumTables, VmContract } from './wire'
export { enumValue, wireDefinitions } from './wire'
export { frameHeadFromGenerated, frameMaxFromGenerated, limitsFromGenerated } from './limits'
export type { GeneratedLimits } from './limits'
export { firmwareConst, firmwareField, firmwareString, firmwareStruct, getFirmware, setFirmware } from './firmware'
export type { ExprOpSpec, FirmwareSpec, LvglSpec, ObjWidthSpec, StructDef, StructField, StructFieldType } from './firmware'
export { getEngineBundle, setEngineBundle } from './bundle'
export type { EngineBundle } from './bundle'

/** The firmware's enums as generated/common/enums.json publishes them. */
export const generatedEnums = getEngineBundle().enums

/** The wire numbers of the active firmware descriptors; undefined without a VM: the engine then checks a program but builds no frames. */
export const loadWireDefinitions = (): WireDefinitions | undefined => {
  const bundle = getEngineBundle()
  return bundle.vmContract ? wireDefinitions(bundle.enums, bundle.vmContract) : undefined
}

/**
 * The limits of the active firmware configuration (generated/common/limits.json: the `#@limit` options of the Kconfig) and
 * the frame size/header (cmd.h, generated/common/enums.json).
 */
export const loadLimits = () => {
  const bundle = getEngineBundle()
  return {
    ...limitsFromGenerated(bundle.limits),
    frameMax: frameMaxFromGenerated(bundle.enums),
    frameHead: frameHeadFromGenerated(bundle.enums),
  }
}

/** Every block, contract and device descriptor of the active bundle, with the enums, ready for `Catalog.fromGenerated`. */
export const loadGeneratedInput = (): GeneratedInput => {
  const bundle = getEngineBundle()
  return {
    blocks: bundle.blocks,
    contracts: bundle.contracts,
    devices: bundle.devices,
    enums: bundle.enums,
  }
}
