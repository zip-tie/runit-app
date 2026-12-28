import type { Choice, FieldRanges, FieldValues, Layout, RawType } from './codec'

/*
 * Types and side helpers for the descriptor-driven service, contract, device and provider catalog (`catalog/services.ts`).
 */

export type EntryKind = 'service' | 'contract' | 'device' | 'provider'

/** A number that leads the rows of an answer (`lead` of the descriptor: a count, a total), then the rows to the end. */
export interface ReturnsLead {
  readonly id: string
  readonly rawType: RawType
  readonly label?: string
  readonly description?: string
}

export type Returns =
  | { readonly kind: 'struct'; readonly layout: Layout; readonly array: boolean; readonly lead?: ReturnsLead; readonly label?: string; readonly description?: string }
  | { readonly kind: 'value'; readonly rawType: RawType; readonly boolean: boolean; readonly array: boolean; readonly lead?: ReturnsLead; readonly unit?: string; readonly scale?: number; readonly label?: string; readonly description?: string; readonly choices?: readonly Choice[]; readonly display?: 'pin_mask' }

/** A side of a command (`cmd_dir_e`): `read` asks for a value and changes nothing, `write` sets one or runs an action. */
export type Side = 'read' | 'write'
export const SIDES: readonly Side[] = ['read', 'write']

/** What one side of a command takes and answers. A write answers nothing unless it says so. */
export interface CommandSide {
  readonly description?: string
  readonly args?: Layout
  readonly returns?: Returns
}

export interface CommandDef {
  readonly id: string
  readonly op: number
  /** Its name in the firmware's C (`CONTRACT_SENSOR_OP_VALUE`). */
  readonly symbol?: string
  readonly label: string
  readonly description?: string
  readonly urgent: boolean
  readonly pinScoped: boolean
  /** The descriptor's `tags`: `app` = the app sets it itself (the clock), it is no setting for the user. */
  readonly tags: readonly string[]
  /** The settings record the frame of its write is kept in (`record`: a member of `settings_record` in enums.json), as its u32 ID. */
  readonly recordId?: number
  readonly read?: CommandSide
  readonly write?: CommandSide
}

/** The sides a command has, read first. */
export const sidesOf = (command: CommandDef): Side[] => SIDES.filter((s) => command[s] !== undefined)

/** A command with both sides: its read answers what its write takes. */
export const isMirror = (command: CommandDef): boolean => command.read !== undefined && command.write !== undefined

/**
 * The side of `command` a request runs: `side` when given (the command must have it), else its only one. A command with both
 * sides needs `side`.
 */
export const sideOf = (command: CommandDef, side?: Side): Side => {
  if (side) {
    if (!command[side]) throw new Error(`${command.id} has no ${side} side.`)
    return side
  }
  const sides = sidesOf(command)
  if (sides.length !== 1) throw new Error(`${command.id} has a read and a write: say which one.`)
  return sides[0]!
}

export interface EventDef {
  readonly id: string
  readonly code?: number
  readonly label: string
  readonly description?: string
  readonly payload?: Layout
}

/** The pins a device type has (`provides.pins` of its descriptor): how many, their names (`P26`, `CH3`) and the modes they take. */
export interface DevicePins {
  /** One past the highest pin number. */
  readonly count: number
  /** Numbers below `count` the chip has no pin for (`pinList`, app/devices). */
  readonly absent?: readonly number[]
  readonly labels?: readonly string[]
  readonly modes: readonly string[]
  /** The pins that do not have all of them, with those they have (`pin_modes`: the ESP32's inputs only); `pinCan` (app/devices) reads it. */
  readonly pinModes?: readonly { readonly pins: readonly number[]; readonly modes: readonly string[] }[]
  /** The mode its pins are in after a reset, with no MODE write (`default_mode`); none: a pin has no mode until a MODE write gives it one. */
  readonly defaultMode?: string
  /** Its pins have their modes for good: the device has no MODE write (`fixed_modes`: the PCA9685's channels are PWM / output). */
  readonly fixedModes?: boolean
  /** How many pins and their names follow a config field (`by_config`: the DRV8962's channels follow its topology); `devicePins` (app/devices) picks the variant. */
  readonly byConfig?: { readonly field: string; readonly variants: readonly PinsVariant[] }
}

/** The measurement channels a device type has that are not its pins (`provides.channels`): how many and their names. */
export interface DeviceChannels {
  readonly count: number
  readonly labels?: readonly string[]
  /** What each is measured in; a single one is for all of them. */
  readonly units?: readonly string[]
  /** How many channels and their names follow a config field, as for pins (`by_config`). */
  readonly byConfig?: { readonly field: string; readonly variants: readonly PinsVariant[] }
}

/** The pins a value of the `by_config` field gives. */
export interface PinsVariant {
  readonly value: number
  readonly count: number
  readonly labels?: readonly string[]
}

/** What a device type does not do of one of its contracts (`lacks` of its descriptor); `deviceRuns` and `deviceRaises` (app/devices) read it. */
export interface DeviceLack {
  readonly contract: string
  /** Without a side: neither of the command's. */
  readonly commands: readonly { readonly id: string; readonly side?: Side }[]
  readonly events: readonly string[]
  /** It holds only while none of these places of the config's list of pins is wired. */
  readonly unwired?: { readonly field: string; readonly slots: readonly number[] }
}

/** The voltages a supply terminal takes, mV. */
export interface SupplyRange {
  readonly min: number
  readonly max: number
  readonly nominal?: number
}

/** A supply or ground terminal of a device type (`power_pins` of its descriptor): no pin of the IO contract. */
export interface PowerPin {
  readonly name: string
  /** `vcc` (logic supply), `vin` (main supply), `vbat`, `vref`, `gnd`, `nc`. */
  readonly kind: string
  readonly voltage?: SupplyRange
}

/** A named set of config values of a device type (`presets` of its descriptor: a common part, a mode). */
export interface DevicePreset {
  readonly id: string
  readonly label: string
  readonly description?: string
  /** For one chip's pins: the descriptor of the board's own pins device it needs (`presetsFor`). */
  readonly gpio?: string
  readonly values: FieldValues
}

export type ControllerKindId = 'uart' | 'i2c' | 'spi'

export interface DeviceControllerSpec {
  readonly kind: ControllerKindId
  readonly portField: string
}

/** Optional declarative UI hints from a descriptor's `"ui"` section. */
export interface CatalogUiMeta {
  readonly tab?: string
  readonly hidden?: boolean
  readonly icon?: string
  readonly order?: number
  readonly layout?: readonly Record<string, unknown>[]
}

export interface CatalogEntry {
  readonly kind: EntryKind
  readonly id: string
  readonly label: string
  readonly description?: string
  /** Optional declarative UI placement/icon/layout metadata from the descriptor. */
  readonly ui?: CatalogUiMeta
  /** The descriptor's own `category` (`io`, `motor`, `power`, `display`, `bus`, `sensor`, `virtual`). */
  readonly category?: string
  /** MCU platform this device belongs to (e.g. `'esp32s3'`); absent for platform-independent external/virtual devices. */
  readonly platform?: string
  /** Created by the firmware itself at boot (e.g. SoC GPIO): no CREATE frame, not listed in Add device. */
  readonly builtin?: boolean
  /** SoC interface controller metadata (UART, I2C, SPI): managed in the Interfaces tabs. */
  readonly controller?: DeviceControllerSpec
  readonly tags: readonly string[]
  /** The router key of a service. */
  readonly key?: number
  /** The contract id of a contract (a service may have one too: the id its events are published under). */
  readonly contractId?: number
  /** A device type: its type id, the contracts it implements and its config. */
  readonly typeId?: number
  /** A provider type: its type number (`sys_data_provider_type_e`); its config is `config`. */
  readonly providerType?: number
  readonly contracts: readonly string[]
  /** A device type: what it does not do of them. */
  readonly lacks?: readonly DeviceLack[]
  readonly config?: Layout
  /** A device type's pins. */
  readonly pins?: DevicePins
  /** A device type's channels, when they are not its pins. */
  readonly channels?: DeviceChannels
  /** Where its maker's datasheet is (https). */
  readonly datasheet?: string
  /** A device type's supply terminals; none given: its descriptor says nothing of its supply. */
  readonly powerPins?: readonly PowerPin[]
  /** The most current a device type draws, mA (`electrical.max_current_mA`); absent: not known. */
  readonly maxCurrentMa?: number
  /** A device type's presets of its config. */
  readonly presets?: readonly DevicePreset[]
  /** A device type's ranges for the fields of its commands (`ranges`). */
  readonly ranges?: FieldRanges
  readonly commands: ReadonlyMap<string, CommandDef>
  /** The same commands by their op (a device contract's: the low byte). */
  readonly byOp: ReadonlyMap<number, CommandDef>
  readonly events: readonly EventDef[]
  /** A service whose settings are one record (`record` in the descriptor: BLE's GATT table, the data streams), as its u32 ID. */
  readonly recordId?: number
  /** The descriptor's file, for messages. */
  readonly source: string
}

/** A descriptor as JSON, with the name of the file it came from. */
export interface DescriptorFile {
  readonly source: string
  readonly json: unknown
}
