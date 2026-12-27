import { getRuntimeBundle, parseRanges } from '@backend'
import type { FieldRanges } from '@backend'
import workspaceSpec from '../ui-specs/workspace.json'

/*
 * The board the app describes: what the app writes to the board's profile (sys_board.md: the record of frames the board runs at
 * boot, and this descriptor as the JSON the board keeps for the app). The descriptors are the app's own (`boards/board.json`,
 * `board_devkit.json`, checked by `board.schema.json`); the firmware never reads them.
 */

/** A pin of a device as board.json names it. */
export interface BoardPin {
  readonly device: number
  readonly pin: number
}

/** A device the firmware creates at boot (board.json `devices`): the board's own, which a project's change leaves (sys_device.md). */
export interface BoardDevice {
  readonly id: number
  readonly name: string
  readonly description?: string
  /** The device descriptor's file name (`device_tca6424a`). */
  readonly descriptor: string
  /** The pins of other devices it uses, by what for (`intr_pin`, `in_pin[0]`); `slot`: its place in a config field that is a list of pins. */
  readonly pins: readonly (BoardPin & { readonly use: string; readonly slot?: number; readonly description?: string })[]
  /** The config values board.json gives (the others are the descriptor's defaults). */
  readonly config: Readonly<Record<string, unknown>>
  /** Where it sits on an I2C bus: the id of the bus device (a device of the board, `device_esp32s3_i2c`) and its address. */
  readonly i2c?: { readonly bus: number; readonly address: number }
  /** The ranges board.json gives for the fields of its commands (`COMMAND.field`); they replace the device type's. */
  readonly ranges?: FieldRanges
}

/** What board.json says of the board: its devices (the I2C buses and UART ports among them), the pins set up at boot and the pins nothing else may take. */
export interface BoardDescriptor {
  readonly name: string
  /** MCU platform identifier (`esp32s3`, ...): selects matching SoC devices and interface controllers. */
  readonly platform?: string
  /** The board's revision (board.json). */
  readonly revision: number
  readonly devices: readonly BoardDevice[]
  /** The pins the board's profile sets up: their `sys_io_mode_e` member name, an output's level and what they are for. */
  readonly pinSetup: readonly (BoardPin & { readonly label: string; readonly mode: string; readonly level?: boolean; readonly description?: string })[]
  readonly reservedPins: readonly (BoardPin & { readonly label: string; readonly reason?: string })[]
  /** Where the board's power is measured (`power` of board.json): the whole input and each regulator rail, by a power monitor's channel. */
  readonly power: BoardPower
}

/** A power monitor's channel (`POWER_MONITOR` commands take the channel). */
export interface PowerProbe {
  readonly device: number
  readonly channel: number
}

/**
 * The board's power hardware (board.json `power`): what a project's power manager works with
 * (`BoardPart.powerManager`).
 */
export interface BoardPower {
  /** The limits of the board's input (`power.limits` of board.json), which its profile gives the power manager. */
  readonly limits: { readonly max_mV: number; readonly max_mA: number; readonly reserve_mW: number; readonly unknown_source_mA: number; readonly vreg_efficiency_pct: number }
  readonly input?: PowerProbe & { readonly description?: string }
  /** The USB-PD sink, when the board has one. */
  readonly usbPd?: number
  /** The eFuse power-good pins of the two inputs, when the board has them. */
  readonly sourcePins?: { readonly usbOk: BoardPin; readonly extOk: BoardPin }
  readonly rails: readonly { readonly id: string; readonly name: string; readonly regulator: number; readonly monitor?: PowerProbe; readonly min_mA: number; readonly description?: string }[]
}

/** What a pin of a connector is, as board.json names it. */
export type TerminalPinKind = 'io' | 'analog_in' | 'pwm_out' | 'hbridge_out' | 'bus' | 'power_out' | 'power_in' | 'gnd'

/** A pin of a connector: a pin of a device of the board (`at`), or one of a supply (`rail`: which regulator feeds it) or the ground. */
export interface TerminalPin {
  readonly name: string
  readonly kind: TerminalPinKind
  readonly at?: BoardPin
  readonly rail?: string
  /** The voltages an inlet takes. */
  readonly mV?: { readonly min: number; readonly max: number }
}

/** A power mux: the mux device, the one it feeds, and its sources A and B: a rail's id, or `input`, what the board itself is fed by. */
export interface BoardMux {
  readonly device: number
  readonly target: number
  readonly sources: readonly [string, string]
}

/** A connector on the edge of the board (`terminals` of board.json): where wires go. */
export interface BoardTerminal {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly group: string
  readonly description?: string
  readonly pins: readonly TerminalPin[]
}

/** What board.json says of a board that no profile keeps, as no setting changes it: its connectors, what its rails can give and its power muxes. */
export interface BoardHardware {
  readonly terminals: readonly BoardTerminal[]
  readonly rails: readonly { readonly id: string; readonly min_mV: number; readonly max_mV: number }[]
  readonly muxes: readonly BoardMux[]
}

/** Any board kind discovered from `common/board*.json` in the active descriptor bundle. */
export type BoardKind = string

const ROOT_BOARD_FILE = workspaceSpec.boards.rootFile
const ROOT_BOARD_KIND = workspaceSpec.boards.rootKind

const boardFileToKind = (file: string): string =>
  file === ROOT_BOARD_FILE ? ROOT_BOARD_KIND : file.replace(/^board_/, '').replace(/\.json$/, '')

const boardKindToFile = (kind: string): string =>
  kind === ROOT_BOARD_KIND ? ROOT_BOARD_FILE : `board_${kind}.json`

/** Every board in the active descriptor bundle (root board first, then `board_*.json` sorted). */
export const boardKinds = (): readonly BoardKind[] => {
  const files = Object.keys(getRuntimeBundle().boards).sort((a, b) => (a === ROOT_BOARD_FILE ? -1 : b === ROOT_BOARD_FILE ? 1 : a.localeCompare(b)))
  return files.map(boardFileToKind)
}

/** The board kind a board starts on (from `ui-specs/workspace.json`, falling back to the first bundled board). */
export const defaultBoardKind = (): BoardKind => {
  const kinds = boardKinds()
  return kinds.includes(workspaceSpec.boards.default) ? workspaceSpec.boards.default : (kinds[0] ?? ROOT_BOARD_KIND)
}

/** Every bundled board, in the order the app lists them (dynamically discovered from `common/board*.json`). */
export const BOARD_KINDS: readonly BoardKind[] = boardKinds()

/** A bundled board (`board*.json`); defaults to `defaultBoardKind()`. */
export const bundledBoard = (kind: BoardKind = defaultBoardKind()): BoardDescriptor => {
  const boards = getRuntimeBundle().boards
  const fallback = Object.values(boards)[0]
  const json = (boards[boardKindToFile(kind)] ?? boards[ROOT_BOARD_FILE] ?? fallback) as {
    name: string
    platform?: string
    revision: number
    devices: { id: number; name: string; description?: string; descriptor: string; ranges?: unknown; pins?: { use: string; slot?: number; device: number; pin: number; description?: string }[]; config?: Record<string, unknown>; i2c?: { bus: number; address: number } }[]
    pin_setup?: { device: number; pin: number; mode: string; level?: boolean; label: string; description?: string }[]
    reserved_pins?: { device: number; pin: number; label: string; reason?: string }[]
    power: {
      limits: BoardPower['limits']
      sources?: { usb_pd?: { device?: number; ok_pin?: BoardPin }; external?: { ok_pin?: BoardPin } }
      input_monitor?: { device: number; channel: number; description?: string }
      rails?: { id: string; name: string; vreg_device: number; monitor?: { device: number; channel: number }; min_mA: number; description?: string }[]
    }
  }
  const usbOk = json.power.sources?.usb_pd?.ok_pin
  const extOk = json.power.sources?.external?.ok_pin
  const usbPd = json.power.sources?.usb_pd?.device
  return {
    name: json.name,
    ...(json.platform ? { platform: json.platform } : {}),
    revision: json.revision,
    devices: json.devices.map((d) => ({ id: d.id, name: d.name, ...(d.description ? { description: d.description } : {}), descriptor: d.descriptor, pins: d.pins ?? [], config: d.config ?? {}, ...(d.i2c ? { i2c: { bus: d.i2c.bus, address: d.i2c.address } } : {}), ...(Object.keys(parseRanges(d.ranges)).length > 0 ? { ranges: parseRanges(d.ranges) } : {}) })),
    pinSetup: json.pin_setup ?? [],
    reservedPins: json.reserved_pins ?? [],
    power: {
      limits: json.power.limits,
      ...(json.power.input_monitor ? { input: json.power.input_monitor } : {}),
      ...(usbPd !== undefined ? { usbPd } : {}),
      ...(usbOk && extOk ? { sourcePins: { usbOk, extOk } } : {}),
      rails: (json.power.rails ?? []).map((r) => ({ id: r.id, name: r.name, regulator: r.vreg_device, ...(r.monitor ? { monitor: r.monitor } : {}), min_mA: r.min_mA, ...(r.description ? { description: r.description } : {}) })),
    },
  }
}

/** The hardware of a bundled board; undefined for a kind the app has no descriptor of (a board of the user's own). */
export const boardHardware = (kind: BoardKind | undefined): BoardHardware | undefined => {
  const json = kind === undefined ? undefined : (getRuntimeBundle().boards[boardKindToFile(kind)] as {
    terminals?: (Omit<BoardTerminal, 'pins'> & { pins: { name: string; kind: TerminalPinKind; device?: number; pin?: number; channel?: number; rail?: string; mV_min?: number; mV_max?: number }[] })[]
    power?: { rails?: { id: string; mV_min?: number; mV_max?: number }[]; muxes?: { device: number; target_device: number; source_a: string; source_b: string }[] }
  } | undefined)
  if (!json) return undefined
  return {
    terminals: (json.terminals ?? []).map(({ id, name, type, group, description, pins }) => ({
      id, name, type, group, ...(description ? { description } : {}),
      pins: pins.map(({ name: pinName, kind: pinKind, device, pin, channel, rail, mV_min, mV_max }) => {
        const number = pin ?? channel
        return { name: pinName, kind: pinKind, ...(device !== undefined && number !== undefined ? { at: { device, pin: number } } : {}), ...(rail ? { rail } : {}), ...(mV_min !== undefined && mV_max !== undefined ? { mV: { min: mV_min, max: mV_max } } : {}) }
      }),
    })),
    rails: (json.power?.rails ?? []).flatMap((r) => (r.mV_min !== undefined && r.mV_max !== undefined ? [{ id: r.id, min_mV: r.mV_min, max_mV: r.mV_max }] : [])),
    muxes: (json.power?.muxes ?? []).map((m) => ({ device: m.device, target: m.target_device, sources: [m.source_a, m.source_b] })),
  }
}
