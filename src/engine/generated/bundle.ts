import enumsJson from '@generated/common/enums.json'
import limitsJson from '@generated/common/limits.json'
import type { GeneratedInput } from '../catalog/fromGenerated'
import { getFirmware, setFirmware } from './firmware'
import type { FirmwareSpec } from './firmware'
import type { GeneratedLimits } from './limits'
import type { EnumTables, VmContract } from './wire'

/*
 * Active generated descriptor bundle for the VM engine.
 * Initialized synchronously from Vite's `@generated/` imports; `setEngineBundle()` replaces it at runtime before the app
 * mounts when an external descriptor folder is loaded without rebuilding the app.
 */

export interface EngineBundle {
  readonly enums: EnumTables
  readonly limits: GeneratedLimits
  readonly firmware: FirmwareSpec
  readonly vmContract?: VmContract
  readonly blocks: readonly GeneratedInput['blocks'][number][]
  readonly contracts: readonly GeneratedInput['contracts'][number][]
  readonly devices: readonly GeneratedInput['devices'][number][]
}

const files = <T>(modules: Record<string, unknown>): readonly T[] =>
  Object.keys(modules).sort().map((path) => modules[path] as T)

const defaultVmContracts = Object.values(
  import.meta.glob('@generated/services/contract_vm.json', { eager: true, import: 'default' }),
) as VmContract[]

let activeBundle: EngineBundle = {
  enums: (enumsJson as unknown as { enums: EnumTables }).enums,
  limits: limitsJson as unknown as GeneratedLimits,
  firmware: getFirmware(),
  ...(defaultVmContracts[0] ? { vmContract: defaultVmContracts[0] } : {}),
  blocks: files<GeneratedInput['blocks'][number]>(import.meta.glob('@generated/blocks/block_*.json', { eager: true, import: 'default' })),
  contracts: files<GeneratedInput['contracts'][number]>(import.meta.glob('@generated/contracts/contract_*.json', { eager: true, import: 'default' })),
  devices: files<GeneratedInput['devices'][number]>(import.meta.glob('@generated/devices/device_*.json', { eager: true, import: 'default' })),
}

export const getEngineBundle = (): EngineBundle => activeBundle

export const setEngineBundle = (bundle: Partial<EngineBundle>): void => {
  if (bundle.firmware) setFirmware(bundle.firmware)
  activeBundle = { ...activeBundle, ...bundle, firmware: getFirmware() }
}
