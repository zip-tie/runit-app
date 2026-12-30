import { bundledEnums, bundledEnumValue, bundledServiceCatalog, decodeAnswer, firmwareConst, MQTT_PROVIDER_IDS, UART_PROVIDER_BASE } from '@backend'
import type { FieldRecord, LeadAnswer, LinkDefinitions, LiveGattService, SessionPeer } from '@backend'
import type { DeviceInfo } from '../devices/devices'

/*
 * Pure model for the board's Providers, Sessions and Data Matrix (data_matrix.md, sys_data_provider.md, sys_session.md).
 * Every enum value and module number is read from `generated/common/enums.json` via `bundledEnums()` / `LinkDefinitions`.
 */

const PORT_KIND = {
  module: bundledEnumValue('data_matrix_port_kind_e', 'DATA_MATRIX_PORT_MODULE'),
  provider: bundledEnumValue('data_matrix_port_kind_e', 'DATA_MATRIX_PORT_PROVIDER'),
  session: bundledEnumValue('data_matrix_port_kind_e', 'DATA_MATRIX_PORT_SESSION'),
} as const

export const PROV_STATE = {
  system: bundledEnumValue('sys_data_provider_state_e', 'SYS_DATA_PROVIDER_STATE_SYSTEM'),
  wired: bundledEnumValue('sys_data_provider_state_e', 'SYS_DATA_PROVIDER_STATE_WIRED'),
  up: bundledEnumValue('sys_data_provider_state_e', 'SYS_DATA_PROVIDER_STATE_UP'),
  framed: bundledEnumValue('sys_data_provider_state_e', 'SYS_DATA_PROVIDER_STATE_FRAMED'),
} as const

export const PROV_TYPE = {
  uart: bundledEnumValue('sys_data_provider_type_e', 'SYS_DATA_PROVIDER_TYPE_UART'),
  ble: bundledEnumValue('sys_data_provider_type_e', 'SYS_DATA_PROVIDER_TYPE_BLE'),
  mqtt: bundledEnumValue('sys_data_provider_type_e', 'SYS_DATA_PROVIDER_TYPE_MQTT'),
  console: bundledEnumValue('sys_data_provider_type_e', 'SYS_DATA_PROVIDER_TYPE_CONSOLE'),
  bleCentral: bundledEnumValue('sys_data_provider_type_e', 'SYS_DATA_PROVIDER_TYPE_BLE_CENTRAL'),
} as const

export const SESSION_SAFETY_FLAG = bundledEnumValue('sys_session_flag_e', 'SYS_SESSION_SAFETY')
export const CMD_SEND_NOWAIT = bundledEnumValue('cmd_send_flag_e', 'CMD_SEND_NOWAIT')

/** Encodes a data_matrix_port_id_t (`DATA_MATRIX_PORT(kind, id)`). */
const makePort = (kind: number, id: number): number => (((kind & 0xff) << 8) | (id & 0xff)) >>> 0
export const modulePort = (moduleId: number): number => makePort(PORT_KIND.module, moduleId)
export const providerPort = (providerId: number): number => makePort(PORT_KIND.provider, providerId)
export const sessionPort = (providerId: number, moduleId = 0): number => makePort(PORT_KIND.session | (providerId & 0x7f), moduleId)

export type ParsedPort =
  | { readonly kind: 'module'; readonly moduleId: number }
  | { readonly kind: 'provider'; readonly providerId: number }
  | { readonly kind: 'session'; readonly providerId: number; readonly moduleId: number }
  | { readonly kind: 'unknown'; readonly hi: number; readonly lo: number }

export const parsePort = (port: number): ParsedPort => {
  const hi = (port >>> 8) & 0xff
  const lo = port & 0xff
  if (hi === PORT_KIND.module) return { kind: 'module', moduleId: lo }
  if (hi === PORT_KIND.provider) return { kind: 'provider', providerId: lo }
  if ((hi & PORT_KIND.session) !== 0) return { kind: 'session', providerId: hi & 0x7f, moduleId: lo }
  return { kind: 'unknown', hi, lo }
}

/** One link returned by DATA_MATRIX LIST (`data_matrix_link_t`: from u16 LE, to u16 LE). */
export interface MatrixLink {
  readonly from: number
  readonly to: number
}

/** Decodes DATA_MATRIX LIST raw reply using the `DATA_MATRIX.LIST` descriptor (`[count u8][from u16 LE, to u16 LE] * count`). */
export const decodeMatrixLinks = (data: Uint8Array): MatrixLink[] => {
  const command = bundledServiceCatalog().service('DATA_MATRIX')?.commands.get('LIST')
  if (command && data.length >= 1) {
    const decoded = decodeAnswer({ command, side: 'read', label: 'DATA_MATRIX LIST' }, data) as LeadAnswer
    if (decoded && Array.isArray(decoded.rows)) {
      return decoded.rows.map((row: FieldRecord) => ({ from: Number(row.from), to: Number(row.to) }))
    }
  }
  return []
}

export interface LiveProvider {
  readonly id: number
  readonly type: number
  readonly typeLabel: string
  /** The project's name of it, when the user gave one. */
  readonly name?: string
  readonly state: number
  readonly system: boolean
  readonly wired: boolean
  readonly up: boolean
  readonly framed: boolean
}

/** The firmware makes a provider for each UART device in framed mode, with the ID `UART_PROVIDER_BASE` + the device's (`firmware.json`). */
export { UART_PROVIDER_BASE }
const UART_PROVIDER_MAX = firmwareConst('SYS_DEVICE_COUNT')

/** The names of those providers: their device's (a UART's mode is framed unless it says otherwise). */
export const uartProviderNames = (devices: readonly DeviceInfo[]): Record<string, string> => {
  const framed = bundledEnums().sys_uart_mode_e?.members.find((m) => m.name === 'SYS_UART_MODE_FRAMED')
  const isFramed = (mode: unknown): boolean => mode === undefined || mode === framed?.value || mode === framed?.name || mode === framed?.alias
  return Object.fromEntries(devices
    .filter((d) => d.type?.controller?.kind === 'uart' && d.id < UART_PROVIDER_MAX && isFramed(d.config.mode))
    .map((d) => [String(UART_PROVIDER_BASE + d.id), d.name]))
}

/** The snapshot with the project's names on its providers. */
export const withProviderNames = (snapshot: RoutingSnapshot, names: Readonly<Record<string, string>> | undefined): RoutingSnapshot =>
  names ? { ...snapshot, providers: snapshot.providers.map((p) => (names[p.id]?.trim() ? { ...p, name: names[p.id]!.trim() } : p)) } : snapshot

export const providerTypeLabel = (type: number): string => {
  const m = bundledEnums().sys_data_provider_type_e?.members.find((x) => x.value === type)
  return m?.alias ?? m?.name ?? `Type ${type}`
}

const providerOf = (id: number, type: number, state: number): LiveProvider => ({
  id,
  type,
  typeLabel: providerTypeLabel(type),
  state,
  system: (state & PROV_STATE.system) !== 0,
  wired: (state & PROV_STATE.wired) !== 0,
  up: (state & PROV_STATE.up) !== 0,
  framed: (state & PROV_STATE.framed) !== 0,
})

/** The board's own providers that carry one stream to the app, framed but with no session: a session would mix its frames into it. */
const STREAM_PROVIDERS: readonly number[] = ['RUNIT_PROVIDER_BLE_LOGS', 'RUNIT_PROVIDER_BLE_TELEMETRY'].map(firmwareConst)

/** Whether a session can be on a provider: it carries frames, no stream of the board's, and its id fits beside the session bit of a port (`sessionPort`). */
export const takesSession = (provider: Pick<LiveProvider, 'id' | 'framed'>): boolean =>
  provider.framed && provider.id < PORT_KIND.session && !STREAM_PROVIDERS.includes(provider.id)

/** Decodes PROVIDER LIST raw reply using the `PROVIDER.LIST` descriptor (`contract_provider.json`). */
export const decodeProviderRows = (data: Uint8Array): LiveProvider[] => {
  const command = bundledServiceCatalog().service('PROVIDER')?.commands.get('LIST')
  if (!command || data.length < 1) return []
  const decoded = decodeAnswer({ command, side: 'read', label: 'PROVIDER LIST' }, data) as LeadAnswer | undefined
  if (!decoded || !Array.isArray(decoded.rows)) return []
  const rows = (decoded.rows as readonly FieldRecord[]).map((row) => providerOf(Number(row.provider), Number(row.type), Number(row.state)))
  return rows.sort((a, b) => a.id - b.id)
}

export interface ModulePortSpec {
  readonly moduleId: number
  readonly name: string
  readonly description: string
  readonly canIn: boolean
  readonly canOut: boolean
}

/** The firmware's standard module ports registered in the data matrix (runit.md "The board's data"). */
export const standardModulePorts = (defs: LinkDefinitions): ModulePortSpec[] => [
  { moduleId: defs.keys.router!, name: 'Commands', description: 'Commands to the board: whoever is on it may do anything the app can', canIn: true, canOut: false },
  { moduleId: defs.keys.errors!, name: 'Errors', description: "The board's errors, and those other boards sent it", canIn: true, canOut: true },
  { moduleId: defs.keys.sys_event!, name: 'Events', description: 'What happens on the board (a button, a device), and on boards linked with it', canIn: true, canOut: true },
  { moduleId: defs.keys.watch!, name: 'Live values', description: 'Values the board sends by itself, on time or when they change', canIn: true, canOut: true },
  { moduleId: defs.keys.log!, name: 'Logs', description: "The board's log lines", canIn: false, canOut: true },
  { moduleId: defs.keys.remote!, name: 'Remote devices', description: 'Use of the devices of this board from another one', canIn: true, canOut: false },
]

export interface RoutingSnapshot {
  readonly providers: readonly LiveProvider[]
  readonly sessions: readonly SessionPeer[]
  readonly links: readonly MatrixLink[]
  readonly gatt: readonly LiveGattService[]
}

/** The connections every board has, each made of the providers it makes for itself. */
export type BoardConnection = 'cable' | 'bluetooth' | 'mqtt'

/** What a provider of the board's own carries: Bluetooth and MQTT have the same four. */
export type ChannelRole = 'session' | 'logs' | 'telemetry' | 'bridge'

export interface OwnProvider {
  readonly id: number
  readonly type: number
  readonly connection: BoardConnection
  readonly role: ChannelRole
  /** Its characteristic, for a Bluetooth one. */
  readonly uuid?: number
}

const CHANNEL_ROLES: readonly ChannelRole[] = ['session', 'logs', 'telemetry', 'bridge']
const BLE_OWN: Readonly<Record<ChannelRole, readonly [provider: string, uuid: string]>> = {
  session: ['RUNIT_PROVIDER_BLE', 'RUNIT_BLE_SESSION'],
  logs: ['RUNIT_PROVIDER_BLE_LOGS', 'RUNIT_BLE_LOGS'],
  telemetry: ['RUNIT_PROVIDER_BLE_TELEMETRY', 'RUNIT_BLE_TELEMETRY'],
  bridge: ['RUNIT_PROVIDER_BLE_BRIDGE', 'RUNIT_BLE_BRIDGE'],
}

/** The providers every board makes for itself (`runit_ids.h`), in the order a connection lists them. */
export const OWN_PROVIDERS: readonly OwnProvider[] = [
  { id: firmwareConst('RUNIT_PROVIDER_CONSOLE'), type: PROV_TYPE.console, connection: 'cable', role: 'session' },
  ...CHANNEL_ROLES.map((role): OwnProvider => {
    const [provider, uuid] = BLE_OWN[role]
    return { id: firmwareConst(provider), type: PROV_TYPE.ble, connection: 'bluetooth', role, uuid: bundledEnumValue('ble_runit_uuid', uuid) }
  }),
  ...CHANNEL_ROLES.map((role): OwnProvider => ({ id: MQTT_PROVIDER_IDS[role], type: PROV_TYPE.mqtt, connection: 'mqtt', role })),
]

export const ownProvider = (id: number): OwnProvider | undefined => OWN_PROVIDERS.find((p) => p.id === id)

/** What the app knows of a board's routing before it is read: its own providers, not what they carry. */
export const unreadSnapshot = (): RoutingSnapshot => ({
  providers: OWN_PROVIDERS.map(({ id, type }) => providerOf(id, type, PROV_STATE.system)).sort((a, b) => a.id - b.id),
  sessions: [],
  links: [],
  gatt: [],
})
