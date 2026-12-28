import { checkVariables, flattenVariables } from '@engine'
import type { PowerReading } from '../power/powerDisplay'
import type { Project } from '@engine'
import { bundledEnumValue, bundledServiceCatalog } from '@backend'
import type { BleBoardLink, BridgeWire, FieldValues, LinkTarget } from '@backend'
import { EMPTY_LAYOUT, readLayout } from '../code/canvas/layout'
import type { CanvasLayout } from '../code/canvas/layout'
import type { BoardPower } from '../devices/boardDescriptor'
import { readPanel } from '../remote/panel'
import type { RemotePanel } from '../remote/panel'
import { renumberSources } from '../screens/screenBindings'
import { readWiring } from '../wiring/projectWiring'
import type { ProjectWiring } from '../wiring/projectWiring'
import { readScreens, saysSomething } from '../screens/screens'
import type { ProjectScreens } from '../screens/screens'

/*
 * The project as the user keeps it: a name, the boards, the links between them and the MQTT broker they meet on. Every
 * board is the same thing (`ProjectBoard`): its id, its name and its part (`BoardPart`): the program (the engine's
 * variables and blocks), the devices the project makes on it with the commands each gets at start, the start commands
 * of the board's own devices, the user's actions, the names of pins, the settings the project keeps
 * (settings/settings.ts) and where the blocks sit on the canvas (the app's own: the board never gets it,
 * code/canvas/layout.ts). Which of them the app is connected to is no part of the project.
 *
 *   boardView      the project as one board sees it: its part, the other boards, the links
 *   renumberBoard  a board takes another id: every mention of it follows
 *
 * A board profile (`BoardProfile`) has a part's shape and a name of its own; it is a file too. Plain data, saved as one
 * JSON file. Reading a file never throws: a file that is not a project is an error message, a project with mistakes in
 * it opens and lists them (a mistake in a project is a diagnostic, AGENTS.md).
 */

const PROJECT_FORMAT = 'runit-project'
const PROFILE_FORMAT = 'runit-board'
/** The extension a saved project gets. */
export const PROJECT_EXTENSION = '.runit.json'

/** The ids a board can have: 1 to this one (`CMD_SRC_BOARD_LAST`; 0 is a board that was given none). */
export const BOARD_ID_LAST = bundledEnumValue('cmd_src', 'CMD_SRC_BOARD_LAST')
export const isBoardId = (id: unknown): id is number => Number.isInteger(id) && (id as number) >= 1 && (id as number) <= BOARD_ID_LAST

/**
 * One command of a record: a device command as the catalog names it (a contract's or the device type's own, with its
 * arguments by field id), or a frame the catalog does not describe, kept as its bytes.
 */
export type Step =
  | { readonly kind: 'device'; readonly device: number; readonly contract: string; readonly command: string; readonly args?: FieldValues }
  | { readonly kind: 'frame'; readonly bytes: readonly number[] }

/** A pin of the board nothing may take (the board's profile): which device's, what it is and why. */
export interface ProfileReservedPin {
  readonly device: number
  readonly pin: number
  readonly label: string
  readonly reason?: string
}

/**
 * A device the project creates on the board (`Services.create`): its id there, its type (a device descriptor's id), its name, its
 * config, and the commands it gets right after it is created (`defaults`). Stored as the device's record (sys_actions.md).
 */
export interface ProjectDevice {
  readonly id: number
  readonly type: string
  readonly name: string
  readonly config?: FieldValues
  readonly defaults?: readonly Step[]
  /**
   * The board it is on, when not the one whose part this is: its id. It is made there, and on this board `id` is its
   * alias (DEVICE CREATE_REMOTE, sys_device_remote.md), which the program uses like any device. Absent: this board.
   */
  readonly board?: number
  /** Its id on `board` (absent: `id`). */
  readonly remoteId?: number
}

/** The start commands of one of the board's own devices (board.json): it is created by the firmware, so its record has no CREATE. */
export interface BoardDefaults {
  readonly device: number
  readonly steps: readonly Step[]
}

/** The user's name of a pin of a device (`LED blue` for pin 22 of the GPIO expander): shown wherever the app names that pin. */
export interface PinAlias {
  readonly device: number
  readonly pin: number
  readonly name: string
}

/**
 * A device of a board as last read from it (its profile's and those it made since), so its alias can be added with it
 * away too.
 */
export interface KnownBoardDevice {
  readonly id: number
  readonly type: string
  readonly name: string
}

/** A user action: a list of commands stored as a record of the user class, run by an app, the VM or an error policy. */
export interface ProjectAction {
  /** The record's index in the user class (the record ID). */
  readonly id: number
  readonly name: string
  readonly steps: readonly Step[]
}

/** One row of a settings table (the power response matrix): its target (the board or a device) and a value per column. */
export interface SettingsRow {
  readonly target: number
  readonly cells: readonly number[]
}

/** What one of the project's channels carries: each number is a port of the board's data matrix (settings/channelRoutes.ts). */
export interface ChannelRoutes {
  /** The modules whose data go over it, by their number. */
  readonly carries?: readonly number[]
  /** The providers what comes in on it goes out on. */
  readonly forwards?: readonly number[]
}

/**
 * What the project adds to the board's Bluetooth, one provider (provider_ble.md): its id, its characteristic (`chr`, a 16-bit
 * UUID: frames go out on it as notifications and come in from it as writes), whether it carries frames, and its name.
 */
export interface GattCharacteristic extends ChannelRoutes {
  readonly provider: number
  readonly chr: number
  readonly framed: boolean
  readonly name: string
}

/** A GATT service the project adds: the UUID its providers share (the first makes it); the board's own service is the firmware's. */
export interface GattService {
  readonly uuid: number
  readonly characteristics: readonly GattCharacteristic[]
}

/**
 * A custom MQTT channel the project adds (`provider_mqtt.json`, `SYS_DATA_PROVIDER_TYPE_MQTT`):
 * its provider id, publish topic, subscribe topic filter, and whether it carries framed runIT packets.
 */
export interface MqttChannel extends ChannelRoutes {
  readonly provider: number
  readonly pubTopic: string
  readonly subTopic: string
  readonly framed: boolean
}

/**
 * The board's settings the project keeps: each is written as its settings record (a section of the stored project, so it is
 * applied at every start). A setting left out is not written: the board keeps its own.
 */
export interface ProjectSettings {
  /** The values of a setting form, by its key (`LOG.SET`). */
  readonly values: Readonly<Record<string, FieldValues>>
  /** The rows of a settings table, by its key (`POWER_MANAGER.SET_RESPONSES`). */
  readonly tables: Readonly<Record<string, readonly SettingsRow[]>>
  /** The user's GATT services. */
  readonly gatt?: readonly GattService[]
  /** The user's custom MQTT pub/sub channels. */
  readonly mqttChannels?: readonly MqttChannel[]
}

export const emptySettings = (): ProjectSettings => ({ values: {}, tables: {} })

/** The Wi-Fi network a board joins, as the project keeps it (each board has its own). */
export interface ProjectWifi {
  readonly ssid: string
  /** Kept as written in the project file: empty for an open network. */
  readonly password: string
}

/**
 * The MQTT broker the project's boards and the app meet on, as the project keeps it. The app reaches it by raw TCP (`host`, `port`,
 * the desktop app) or by WebSocket (`wsUrl`, a browser); a board reaches it by TCP. `username` and `password` are the broker's login
 * (generic MQTT user and password), both empty for a broker that lets anyone in. They sit in the project file as written.
 */
export interface ProjectMqtt {
  readonly host: string
  readonly port: number
  readonly wsUrl: string
  readonly username: string
  readonly password: string
  /** How often the board's MQTT client says it is there, s (0: never). */
  readonly keepAliveSec: number
}

/** The range and the default the firmware gives a board's Keep-Alive (`MQTT.CONFIG`). */
export const KEEP_ALIVE = (() => {
  const { min, max, default: usual } = bundledServiceCatalog().service('MQTT').commands.get('CONFIG')!.write!.args!.fields.find((f) => f.id === 'keepalive_sec')!
  return { min: min!, max: max!, default: usual as number }
})()

export const DEFAULT_PROJECT_MQTT: ProjectMqtt = { host: '127.0.0.1', port: 1883, wsUrl: 'ws://localhost:9001', username: '', password: '', keepAliveSec: KEEP_ALIVE.default }

/** A package a project uses, and which of its device types. */
export interface PackageUse {
  /** author/name */
  readonly name: string
  readonly version: string
  readonly devices: readonly string[]
}

/** What the project puts on one board, and what the app keeps of it (the canvas, the Live power display). */
export interface BoardPart {
  readonly program: Project
  readonly devices: readonly ProjectDevice[]
  readonly boardDefaults: readonly BoardDefaults[]
  readonly actions: readonly ProjectAction[]
  readonly pinAliases: readonly PinAlias[]
  /** The user's names of the board's providers, by provider id (the board knows an id and a type, never a name). */
  readonly providerNames?: Readonly<Record<string, string>>
  readonly settings: ProjectSettings
  /** Where the blocks and the free chips sit on the canvas. */
  readonly canvas: CanvasLayout
  /** What the Live power display reads (`power/powerDisplay.ts`); unset: the board's default. The app's own, like the canvas. */
  readonly powerDisplay?: readonly PowerReading[]
  /**
   * Whether the project runs the board's power manager (Project: Power), as it turns on an interface: Write stores its start
   * (`LAYOUT` and a `RAIL` per rail of the board's profile, `SYS_ACTIONS_ID_POWER_LAYOUT`) before its settings. Absent: the
   * board has no power manager, and none of its settings is read or written. It has what the profile gives it (a USB-PD sink
   * or not, one regulator or several).
   */
  readonly powerManager?: boolean
  /**
   * The project's screens and their widgets (screens/screens.ts): Write stores them as `SYS_ACTIONS_ID_SCREENS`, run after the
   * devices (the render adapter started on the display, the screens made, the start screen shown). Absent: none.
   */
  readonly screens?: ProjectScreens
  /** The Remote view's panel of controls and displays (remote/panel.ts). The app's own, like the canvas. Absent: none. */
  readonly remote?: RemotePanel
  /** What the device canvas keeps that the devices' settings do not say (wiring/projectWiring.ts). The app's own, like the canvas. Absent: nothing. */
  readonly wiring?: ProjectWiring
  /**
   * The packages its devices come from (library/projectPackages.ts), kept up with the devices: the app says which one is missing where
   * the project is opened next. The app's own, like the canvas. Absent: none.
   */
  readonly packages?: readonly PackageUse[]
  /** Whether Write saves the compiled VM program to start automatically at boot (default: true). */
  readonly autorun?: boolean
  /** The Wi-Fi this board joins (Project: Wi-Fi / MQTT). Absent: none set. */
  readonly wifi?: ProjectWifi
  /** The board's profile only: the pins nothing may take (strapping pins, USB), with why. A bus's or a port's pins are its device's. */
  readonly reservedPins?: readonly ProfileReservedPin[]
  /** The board's profile only: its power (limits, the input's and the rails' monitors, the USB-PD sink, the source pins). */
  readonly power?: BoardPower
  /**
   * The profile the board runs: the id of an entry of the app's profile library (profileLibrary.ts). Absent: the
   * bundled one a board starts on (`defaultBoardKind`, boardDescriptor.ts).
   */
  readonly profile?: string
  /** The board's profile only: which bundled board it is of (`BoardKind`), so what the board is drawn with. Absent: a board of the user's own. */
  readonly hardware?: string
  /** The board's profile only: MCU platform id (`esp32s3`, ...); selects matching SoC devices and controllers. */
  readonly platform?: string
}

/** A board's profile: what the board is, under a name of its own (`PROFILE_PARTS`). */
export type BoardProfile = BoardPart & { readonly name: string }

/**
 * One board of the project. No board is special: which one the app is connected to is told by the board, not kept here.
 */
export interface ProjectBoard {
  /** Its id (`SYS_SESSION_ID`), 1 to `BOARD_ID_LAST`, one per board of the project. */
  readonly id: number
  /**
   * Its name: the board keeps it with its id and gives it to Bluetooth and MQTT; no two boards of the project share
   * one.
   */
  readonly name: string
  /** Its BLE address once it was seen: it is told by it, and reconnected without a scan. */
  readonly ble?: BleBoardLink
  /** Its devices when last read. */
  readonly knownDevices?: readonly KnownBoardDevice[]
  readonly part: BoardPart
}

/**
 * A link between two boards (one session, the same for both, sys_session.md). `from` makes it, over a UART of its own
 * (one link per controller) or its BLE central (it has one), and keeps it in its record; `to` is the board on the other
 * end once it was seen.
 */
export type BoardLink = LinkTarget & { readonly from: number; readonly to?: number }

/** Where a board stands on the canvas of all the boards (wiring/desk.ts), in canvas units. */
export interface BoardPlace {
  readonly board: number
  readonly x: number
  readonly y: number
}

export interface ProjectFile {
  readonly name: string
  /** The MQTT broker the boards and the app meet on. Absent: the defaults (`DEFAULT_PROJECT_MQTT`). */
  readonly mqtt?: ProjectMqtt
  /** The boards, at least one. */
  readonly boards: readonly ProjectBoard[]
  readonly links: readonly BoardLink[]
  /** Where the boards stand on their common canvas. The app's own, like a board's canvas. Absent: nobody has moved one. */
  readonly desk?: readonly BoardPlace[]
}

export const emptyPart = (): BoardPart => ({ program: { variables: [], blocks: [] }, devices: [], boardDefaults: [], actions: [], pinAliases: [], settings: emptySettings(), canvas: EMPTY_LAYOUT })
export const emptyProfile = (name: string): BoardProfile => ({ name, ...emptyPart() })
export const emptyProject = (name = 'Untitled'): ProjectFile => ({ name, boards: [{ id: 1, name: 'Board 1', part: emptyPart() }], links: [] })

/* ---- one board's view ---- */

/** The project as one board sees it: its part, which board it is, the others, and every link of the project. */
export type BoardView = BoardPart & Omit<ProjectBoard, 'part' | 'knownDevices'> & {
  readonly boards: readonly ProjectBoard[]
  readonly links: readonly BoardLink[]
}

/** The view of board `id`; the first board's when the project has none of that id. */
export const boardView = (project: ProjectFile, id: number): BoardView => {
  const own = project.boards.find((b) => b.id === id) ?? project.boards[0]!
  return { ...own.part, id: own.id, name: own.name, ...(own.ble ? { ble: own.ble } : {}), boards: project.boards.filter((b) => b !== own), links: project.links }
}

/**
 * `next` when something in it is not as in `last`; `last`, or its list of the other boards, stays while nothing in it
 * changed.
 */
export const keepView = (last: BoardView, next: BoardView): BoardView => {
  const boards = next.boards.length === last.boards.length && next.boards.every((b, i) => b === last.boards[i]) ? last.boards : next.boards
  const kept: BoardView = { ...next, boards }
  const keys = new Set([...Object.keys(last), ...Object.keys(kept)]) as Set<keyof BoardView>
  return [...keys].every((key) => last[key] === kept[key]) ? last : kept
}

/** The links board `id` is on, whichever end makes them. */
export const linksOf = (links: readonly BoardLink[], id: number): BoardLink[] => links.filter((l) => l.from === id || l.to === id)

/** The link between boards `a` and `b`. */
export const linkBetween = (links: readonly BoardLink[], a: number, b: number): BoardLink | undefined =>
  links.find((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a))

/** The project with `change` made in the entry of board `id`; the same object when it changes nothing. */
export const withBoardEntry = (project: ProjectFile, id: number, change: (board: ProjectBoard) => ProjectBoard): ProjectFile => {
  const boards = project.boards.map((b) => (b.id === id ? change(b) : b))
  return boards.every((b, i) => b === project.boards[i]) ? project : { ...project, boards }
}

/** The project with `change` made in the part of board `id`; the same object when it changes nothing. */
export const withPart = (project: ProjectFile, id: number, change: (part: BoardPart) => BoardPart): ProjectFile =>
  withBoardEntry(project, id, (b) => {
    const part = change(b.part)
    return part === b.part ? b : { ...b, part }
  })

/**
 * A part that names board `from` by the id `to`: its aliases of that board's devices, its widgets that board's program
 * sets.
 */
export const renumberInPart = (part: BoardPart, from: number, to: number): BoardPart => {
  const devices = part.devices.some((d) => d.board === from) ? part.devices.map((d) => (d.board === from ? { ...d, board: to } : d)) : part.devices
  const screens = part.screens && renumberSources(part.screens, from, to)
  return devices === part.devices && screens === part.screens ? part : { ...part, devices, ...(screens ? { screens } : {}) }
}

/** Board `from` has the id `to` (one no board has): its entry, both ends of the links, and every part that names it. */
export const renumberBoard = (project: ProjectFile, from: number, to: number): ProjectFile => {
  if (from === to || !project.boards.some((b) => b.id === from) || project.boards.some((b) => b.id === to)) return project
  const end = (id: number) => (id === from ? to : id)
  return {
    ...project,
    boards: project.boards.map((b) => ({ ...b, id: end(b.id), part: renumberInPart(b.part, from, to) })),
    links: project.links.map((l) => ({ ...l, from: end(l.from), ...(l.to !== undefined ? { to: end(l.to) } : {}) })),
    ...(project.desk ? { desk: project.desk.map((p) => ({ ...p, board: end(p.board) })) } : {}),
  }
}

/* ---- profiles ---- */

const isPackageUse = (p: unknown): p is PackageUse => isObject(p) && typeof p.name === 'string' && typeof p.version === 'string' && Array.isArray(p.devices) && p.devices.every((d) => typeof d === 'string')

/**
 * Every part of a board, and whether a profile keeps it. A profile is static configuration: what the board is (its
 * devices and their pins, the pins' names, the reserved pins, its power hardware, its chip) and how each chip of it
 * starts (a device's `defaults`). What runs is the project's: its settings (the power manager's, USB-PD among them),
 * the power manager itself, the program, the actions and the providers' names. The type takes no part without its
 * answer here.
 */
const PROFILE_PARTS: Readonly<Record<keyof BoardProfile, boolean>> = {
  name: true, devices: true, pinAliases: true, reservedPins: true, power: true, platform: true, hardware: true,
  program: false, boardDefaults: false, actions: false, providerNames: false, settings: false, canvas: false, powerDisplay: false,
  powerManager: false, screens: false, remote: false, wiring: false, packages: false, autorun: false, wifi: false, profile: false,
}

/**
 * The profile in `profile`: the parts a profile keeps (`PROFILE_PARTS`), the others empty. Every profile the app keeps
 * (devices/profileLibrary.ts), writes to a board or reads from one (devices/boardProfile.ts) passes here. One that holds nothing
 * else is returned as it is (the profile's undo history knows its states by identity).
 */
export const asProfile = (profile: BoardProfile): BoardProfile => {
  const empty = emptyProfile(profile.name) as unknown as Readonly<Record<string, unknown>>
  const kept = (part: string) => PROFILE_PARTS[part as keyof BoardProfile] === true
  const entries = Object.entries(profile).filter(([, value]) => value !== undefined)
  if (entries.every(([part, value]) => kept(part) || JSON.stringify(value) === JSON.stringify(empty[part]))) return profile
  return { ...emptyProfile(profile.name), ...Object.fromEntries(entries.filter(([part]) => kept(part))) }
}

/** A board profile as a file, as the library stores it and as a board keeps it. */
export const serializeProfile = (profile: BoardProfile): string => JSON.stringify({ format: PROFILE_FORMAT, ...profile }, null, 2)

export type ParsedProfile =
  | { readonly ok: true; readonly profile: BoardProfile; readonly problems: readonly string[] }
  | { readonly ok: false; readonly error: string }

export const parseProfile = (text: string): ParsedProfile => {
  const data = readJson(text)
  if (!isObject(data) || data.format !== PROFILE_FORMAT) return { ok: false, error: 'The file is not a runIT board profile.' }
  return readProfile(data)
}

const readProfile = (data: Record<string, unknown>): ParsedProfile => {
  const read = readPart(data)
  return read.ok ? { ok: true, profile: { name: readName(data.name) ?? 'Untitled', ...read.part }, problems: read.problems } : read
}

/** A board profile a project file brings with it (Export): the library entry's id the project names and the profile. */
export interface EmbeddedProfile {
  readonly id: string
  readonly project: BoardProfile
}

/* ---- the project's file ---- */

/** The project as a file; `profiles`: the board profiles it names that another app's library may not have (Export). */
export const serializeProject = (project: ProjectFile, profiles?: readonly EmbeddedProfile[]): string =>
  JSON.stringify({ format: PROJECT_FORMAT, ...project, ...(profiles && profiles.length > 0 ? { profiles } : {}) }, null, 2)

export type ParseResult =
  | { readonly ok: true; readonly project: ProjectFile; readonly problems: readonly string[]; readonly profiles?: readonly EmbeddedProfile[] }
  | { readonly ok: false; readonly error: string }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const readName = (raw: unknown): string | undefined => (typeof raw === 'string' && raw.trim() ? raw.trim() : undefined)

const readJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export const parseProject = (text: string): ParseResult => {
  const data = readJson(text)
  if (data === undefined) return { ok: false, error: 'The file is not a project: it is not JSON.' }
  if (!isObject(data) || data.format !== PROJECT_FORMAT) return { ok: false, error: 'The file is not a runIT project.' }
  const read = readProject(data)
  if (!read.ok || !Array.isArray(data.profiles)) return read
  // The profiles the file brings: one that does not read is a problem, the project still opens.
  const profiles: EmbeddedProfile[] = []
  const problems = [...read.problems]
  for (const raw of data.profiles as unknown[]) {
    const profile = isObject(raw) && typeof raw.id === 'string' && isObject(raw.project) ? readProfile(raw.project) : undefined
    if (profile?.ok) profiles.push({ id: (raw as { id: string }).id, project: profile.profile })
    else problems.push(`A board profile the file brings is not readable${profile && !profile.ok ? `: ${profile.error}` : ''}.`)
  }
  return { ...read, problems, profiles }
}

const isWire = (w: unknown): w is BridgeWire => isObject(w) && ['uart', 'tx', 'rx', 'baud'].every((k) => Number.isInteger(w[k]))
  && (w.deadmanMs === undefined || Number.isInteger(w.deadmanMs)) && (w.safety === undefined || typeof w.safety === 'boolean')

const BLE_MAC_RE = /^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/

const isBleLink = (l: unknown): l is BleBoardLink => isObject(l)
  && typeof l.addr === 'string' && BLE_MAC_RE.test(l.addr.trim())
  && Number.isInteger(l.addrType) && (l.name === undefined || typeof l.name === 'string')
  && (l.deadmanMs === undefined || Number.isInteger(l.deadmanMs)) && (l.safety === undefined || typeof l.safety === 'boolean')

const upperAddress = (link: BleBoardLink): BleBoardLink => ({ ...link, addr: link.addr.trim().toUpperCase().replace(/-/g, ':') })

/** A link's transport and ends as the file has them; undefined when it is not a link. */
const readLink = (l: unknown): BoardLink | undefined => {
  if (!isObject(l) || !isBoardId(l.from) || (l.to !== undefined && !isBoardId(l.to))) return undefined
  const ends = { from: l.from, ...(l.to !== undefined ? { to: l.to } : {}) }
  if (l.kind === 'uart' && isWire(l.wire)) return { kind: 'uart', wire: l.wire, ...ends }
  return l.kind === 'ble' && isBleLink(l.link) ? { kind: 'ble', link: upperAddress(l.link), ...ends } : undefined
}

const isIdList = (v: unknown): boolean => v === undefined || (Array.isArray(v) && v.every(Number.isInteger))
const hasRoutes = (c: Record<string, unknown>): boolean => isIdList(c.carries) && isIdList(c.forwards)

const isGattService = (s: unknown): s is GattService => isObject(s)
  && Number.isInteger(s.uuid) && Array.isArray(s.characteristics) && s.characteristics.every((c) => isObject(c) && Number.isInteger(c.provider) && Number.isInteger(c.chr) && hasRoutes(c))

const isMqttChannel = (c: unknown): c is MqttChannel => isObject(c)
  && Number.isInteger(c.provider) && typeof c.pubTopic === 'string' && typeof c.subTopic === 'string' && typeof c.framed === 'boolean' && hasRoutes(c)

const readWifi = (raw: unknown): ProjectWifi | 'bad' | undefined => {
  if (raw === undefined) return undefined
  return isObject(raw) && typeof raw.ssid === 'string' && typeof raw.password === 'string' ? { ssid: raw.ssid, password: raw.password } : 'bad'
}

/** Whether the project's file holds passwords, which it does as plain text: a board's Wi-Fi, the broker's login. */
export const holdsPasswords = (file: ProjectFile): boolean => !!file.mqtt?.password || file.boards.some((b) => !!b.part.wifi?.password)

/** A broker's fields not given fall back to the defaults; one given with the wrong type is not readable. */
const readMqtt = (raw: unknown): ProjectMqtt | 'bad' | undefined => {
  if (raw === undefined) return undefined
  if (!isObject(raw)) return 'bad'
  const text = (key: keyof ProjectMqtt): string | 'bad' => raw[key] === undefined ? String(DEFAULT_PROJECT_MQTT[key]) : typeof raw[key] === 'string' ? raw[key] : 'bad'
  const port = raw.port === undefined ? DEFAULT_PROJECT_MQTT.port : raw.port
  const host = text('host'), wsUrl = text('wsUrl'), username = text('username'), password = text('password')
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535 || [host, wsUrl, username, password].includes('bad')) return 'bad'
  const keepAliveSec = raw.keepAliveSec === undefined ? KEEP_ALIVE.default : raw.keepAliveSec
  if (typeof keepAliveSec !== 'number' || !Number.isInteger(keepAliveSec) || keepAliveSec < KEEP_ALIVE.min || keepAliveSec > KEEP_ALIVE.max) return 'bad'
  return { host, port, wsUrl, username, password, keepAliveSec }
}

type ReadPart =
  | { readonly ok: true; readonly part: BoardPart; readonly problems: readonly string[] }
  | { readonly ok: false; readonly error: string }

/** What a board runs: a board's `part` in the project's file, or a profile. */
const readPart = (data: Record<string, unknown>): ReadPart => {
  const program = data.program
  if (!isObject(program) || !Array.isArray(program.variables) || !Array.isArray(program.blocks)) {
    return { ok: false, error: 'There is no program (variables and blocks).' }
  }
  const devices = data.devices ?? []
  if (!Array.isArray(devices) || !devices.every((d) => isObject(d) && Number.isInteger(d.id) && typeof d.type === 'string' && typeof d.name === 'string')) {
    return { ok: false, error: 'The devices are not readable (each needs an id, a type and a name).' }
  }
  const boardDefaults = data.boardDefaults ?? []
  if (!Array.isArray(boardDefaults) || !boardDefaults.every((d) => isObject(d) && Number.isInteger(d.device) && Array.isArray(d.steps))) {
    return { ok: false, error: "The start commands of the board's devices are not readable (each needs a device and its steps)." }
  }
  const actions = data.actions ?? []
  if (!Array.isArray(actions) || !actions.every((a) => isObject(a) && Number.isInteger(a.id) && typeof a.name === 'string' && Array.isArray(a.steps))) {
    return { ok: false, error: 'The actions are not readable (each needs an id, a name and its steps).' }
  }
  const pinAliases = data.pinAliases ?? []
  if (!Array.isArray(pinAliases) || !pinAliases.every((a) => isObject(a) && Number.isInteger(a.device) && Number.isInteger(a.pin) && typeof a.name === 'string')) {
    return { ok: false, error: 'The pin names are not readable (each needs a device, a pin and a name).' }
  }
  const settings = data.settings ?? emptySettings()
  if (!isObject(settings) || !isObject(settings.values ?? {}) || !isObject(settings.tables ?? {})
    || (settings.gatt !== undefined && (!Array.isArray(settings.gatt) || !settings.gatt.every(isGattService)))
    || (settings.mqttChannels !== undefined && (!Array.isArray(settings.mqttChannels) || !settings.mqttChannels.every(isMqttChannel)))) {
    return { ok: false, error: 'The board settings are not readable.' }
  }
  if (data.autorun !== undefined && typeof data.autorun !== 'boolean') return { ok: false, error: 'The autorun setting is not a boolean.' }
  if (data.powerManager !== undefined && typeof data.powerManager !== 'boolean') return { ok: false, error: 'The power manager setting is not a boolean.' }
  const wifi = readWifi(data.wifi)
  if (wifi === 'bad') return { ok: false, error: 'The Wi-Fi is not readable (an SSID and a password, both text).' }
  const part: BoardPart = {
    program: program as unknown as Project,
    devices: devices as unknown as ProjectDevice[],
    boardDefaults: boardDefaults as unknown as BoardDefaults[],
    actions: actions as unknown as ProjectAction[],
    pinAliases: pinAliases as unknown as PinAlias[],
    settings: { values: {}, tables: {}, ...(settings as unknown as Partial<ProjectSettings>) },
    canvas: readLayout(data.canvas),
    ...(isObject(data.providerNames) && Object.values(data.providerNames).every((n) => typeof n === 'string') ? { providerNames: data.providerNames as Record<string, string> } : {}),
    // A display that is not readable is left out: the board's default stands in.
    ...(Array.isArray(data.powerDisplay) && data.powerDisplay.every((r) => isObject(r) && typeof r.name === 'string' && isObject(r.read)) ? { powerDisplay: data.powerDisplay as unknown as PowerReading[] } : {}),
    ...((() => { const screens = readScreens(data.screens); return screens && saysSomething(screens) ? { screens } : {} })()),
    ...((() => { const remote = readPanel(data.remote); return remote ? { remote } : {} })()),
    ...((() => { const wiring = readWiring(data.wiring); return wiring ? { wiring } : {} })()),
    ...(Array.isArray(data.packages) && data.packages.length > 0 && data.packages.every(isPackageUse) ? { packages: data.packages } : {}),
    ...(typeof data.autorun === 'boolean' ? { autorun: data.autorun } : {}),
    ...(data.powerManager === true ? { powerManager: true } : {}),
    ...(wifi ? { wifi } : {}),
    ...(Array.isArray(data.reservedPins) && data.reservedPins.every((r) => isObject(r) && Number.isInteger(r.device) && Number.isInteger(r.pin) && typeof r.label === 'string') ? { reservedPins: data.reservedPins as unknown as ProfileReservedPin[] } : {}),
    ...(isObject(data.power) && isObject(data.power.limits) && Array.isArray(data.power.rails) ? { power: data.power as unknown as BoardPower } : {}),
    ...(typeof data.platform === 'string' && data.platform.trim() ? { platform: data.platform.trim() } : {}),
    ...(typeof data.hardware === 'string' && data.hardware ? { hardware: data.hardware } : {}),
    ...(typeof data.profile === 'string' && data.profile ? { profile: data.profile } : {}),
  }
  return { ok: true, part, problems: checkVariables(part.program.variables).map((problem) => problem.message) }
}

const isBoardPlace = (p: unknown): p is BoardPlace => isObject(p) && isBoardId(p.board) && Number.isFinite(p.x) && Number.isFinite(p.y)

const readProject = (data: Record<string, unknown>): ParseResult => {
  const mqtt = readMqtt(data.mqtt)
  if (mqtt === 'bad') return { ok: false, error: 'The MQTT broker in the project is not readable (a host, a port from 1 to 65535, a WebSocket URL, a user, a password and a Keep-Alive).' }
  if (!Array.isArray(data.boards) || data.boards.length === 0) return { ok: false, error: 'The project has no boards.' }
  const boards: ProjectBoard[] = []
  const problems: string[] = []
  for (const b of data.boards as unknown[]) {
    const name = isObject(b) ? readName(b.name) : undefined
    if (!isObject(b) || !isBoardId(b.id) || name === undefined || !isObject(b.part)) {
      return { ok: false, error: `The boards of the project are not readable (each needs an id from 1 to ${BOARD_ID_LAST}, a name and its part).` }
    }
    const id = b.id
    if (boards.some((o) => o.id === id)) return { ok: false, error: `Two boards of the project have the id ${id}.` }
    if (b.ble !== undefined && !isBleLink(b.ble)) return { ok: false, error: `${name}: its Bluetooth address is not readable.` }
    // A mistake in a board's part is told with the board's name.
    const read = readPart(b.part)
    if (!read.ok) return { ok: false, error: `${name}: ${read.error}` }
    problems.push(...read.problems.map((p) => `${name}: ${p}`))
    boards.push({
      id,
      name,
      ...(b.ble !== undefined ? { ble: upperAddress(b.ble) } : {}),
      ...(Array.isArray(b.knownDevices) ? { knownDevices: b.knownDevices as KnownBoardDevice[] } : {}),
      part: read.part,
    })
  }
  const links = Array.isArray(data.links) ? (data.links as unknown[]).map(readLink) : []
  if ((data.links !== undefined && !Array.isArray(data.links)) || links.includes(undefined)) {
    return { ok: false, error: 'The links between the boards are not readable (each needs the board that makes it, and a UART with its pins and rate or a BLE address).' }
  }
  const known = (links as BoardLink[]).filter((l) => boards.some((b) => b.id === l.from) && (l.to === undefined || (l.to !== l.from && boards.some((b) => b.id === l.to))))
  if (known.length < links.length) problems.push('A link to a board the project does not have was left out.')
  const desk = (Array.isArray(data.desk) ? data.desk.filter(isBoardPlace) : []).filter((p) => boards.some((b) => b.id === p.board))
  return { ok: true, project: { name: readName(data.name) ?? 'Untitled', ...(mqtt ? { mqtt } : {}), boards, links: known, ...(desk.length > 0 ? { desk } : {}) }, problems }
}

/** What a board's part holds, for a summary. */
export const partCounts = (part: BoardPart) => ({
  variables: flattenVariables(part.program.variables).filter((v) => v.kind !== 'folder').length,
  blocks: part.program.blocks.length,
  devices: part.devices.length,
  actions: part.actions.length,
})

/** A file name from the project's name. */
export const projectFileName = (name: string): string =>
  `${name.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ') || 'project'}${PROJECT_EXTENSION}`
