import type { FieldValues, PinRef, ServiceCatalog, WireField } from '@backend'
import { PIN_REF_SIZE } from '@backend'
import type { BoardDescriptor, BoardHardware } from '../devices/boardDescriptor'
import { deviceList, devicePins, isBuiltinType, mayOffer, pinCan, pinList, pinUsers } from '../devices/devices'
import type { DeviceInfo } from '../devices/devices'
import { fieldValue } from '../devices/fields'
import type { BoardPart } from '../project/projectFile'
import { looksAs, modelIn, partSize } from './partLibrary'
import type { ConnectorShape, PartConnector, PartDef, PartLibrary, PinSide } from './partLibrary'
import { plateSvg } from './pieces'
import type { PcbColour } from './pieces'
import { EMPTY_WIRING, withFeed, withoutFeed, withSupply } from './projectWiring'
import type { DeviceModel, FeedKind, PowerFeed, SupplyWire, Turn, WireEnd } from './projectWiring'
import { suits } from './voltage'

/*
 * The device canvas, pure: the parts of a board's view (the board itself, then its devices that are things of their own), every
 * pin of theirs, and the wires between them. Every part has its pins the same way, whatever it is: a pin has a place and a role.
 *
 *   partsOf      the parts and their pins: where a pin is comes from the part's package (partLibrary.ts), what it is from the descriptors
 *   wiresOf      the wires: a signal wire is read from the device's config, a supply wire from the project (projectWiring.ts), or it
 *                comes with the connector the device is plugged into
 *   canvasOf     the canvas once the project is changed: the same parts, their settings and wires as they are then
 *   cablesOf     the cables that bring power in from outside (feeds.ts), each on an inlet of the board or a device's own terminal
 *   pinFit       whether two pins go together, or why not
 *   connected    the part of the project with a wire made; disconnected   with one taken off
 */

/** Where power may come in: through a USB socket, or by bare leads and a plug; the voltages it takes. */
export interface Intake {
  readonly usb?: true
  readonly mV?: { readonly min: number; readonly max: number }
}

/** What a pin does for a wire. */
export type PinRole =
  /** A pin a config may name: of the chip, of a chip of the board, of a module. */
  | { readonly kind: 'pin'; readonly at: PinRef }
  /** A config field that takes such a pin. */
  | { readonly kind: 'use'; readonly field: string; readonly slot?: number }
  /** A line of the bus a config field names: the bus's own field that has its pin. */
  | { readonly kind: 'line'; readonly field: string; readonly line: string }
  /** An output of a motor driver, and a motor's end of it. */
  | { readonly kind: 'output'; readonly device: number; readonly out: number }
  | { readonly kind: 'motor'; readonly field: string; readonly end: number }
  /** `intake`: a supply of the board that is its input itself, so power may come in there too. */
  | { readonly kind: 'source'; readonly supply: string; readonly intake?: Intake }
  | { readonly kind: 'load'; readonly terminal: string }
  /** `out`: a ground a device hands on to others. */
  | { readonly kind: 'ground'; readonly out?: true }
  /** Where power comes into the board. */
  | { readonly kind: 'inlet'; readonly intake: Intake }
  | { readonly kind: 'none' }

export interface CanvasPin {
  readonly key: string
  readonly part: string
  /** Its place in the part, for the project's file (`j1.0`). */
  readonly id: string
  readonly connector: string
  readonly label: string
  /** As it is printed on the part, where that is not its label. */
  readonly print?: string
  readonly role: PinRole
  /** mm from the part's corner. */
  readonly x: number
  readonly y: number
  readonly side: PinSide
  readonly shape: ConnectorShape
}

export interface CanvasPart {
  readonly key: string
  /** Absent: the board. */
  readonly device?: DeviceInfo
  readonly label: string
  /** Its drawing, as its model looks. */
  readonly def: PartDef
  /** mm. */
  readonly w: number
  readonly h: number
  /** How many times its repeated piece is drawn, and how many of them side by side. */
  readonly pieces: number
  readonly row: number
  readonly pins: readonly CanvasPin[]
  /** How it is turned: its size and its pins are as it stands, its drawing is turned with them (placement.ts). */
  readonly turn: Turn
}

export type WireKind = 'signal' | 'bus' | 'motor' | 'supply' | 'ground'

export interface Wire {
  readonly key: string
  readonly kind: WireKind
  /** The device's end, and the other. */
  readonly from: CanvasPin
  readonly to: CanvasPin
  /** It comes with the connector the device is plugged into: not kept anywhere. */
  readonly implied?: true
}

/** A cable from outside that feeds a pin, and the ground beside it. */
export interface Cable {
  readonly key: string
  readonly feed: PowerFeed
  readonly pin: CanvasPin
  readonly ground?: CanvasPin
}

/** A pin whose setting names a pin that is on no connector: nothing to draw a wire to. */
export interface LooseEnd {
  readonly pin: CanvasPin
  readonly at: PinRef
}

export const BOARD_PART = 'board'
export const partKey = (device: number | undefined): string => (device === undefined ? BOARD_PART : `d${device}`)

const HBRIDGE = 'HBRIDGE'
const PITCH = 2.54

/** The devices that are parts: not the board's own (they are on it), nor the chip's controllers, nor another board's. */
export const isPart = (device: DeviceInfo): boolean =>
  !device.system && device.board === undefined && device.type !== undefined && !isBuiltinType(device.type) && !device.type.controller && device.type.category !== 'virtual'

/* ---- pins ---- */

export const fieldOf = (device: DeviceInfo, id: string): WireField | undefined => device.type?.config?.fields.find((f) => f.id === id)
const slotsOf = (field: WireField): number => Math.max(1, (field.size ?? PIN_REF_SIZE) / PIN_REF_SIZE)
const isPin = (value: unknown): value is PinRef => typeof value === 'object' && value !== null && 'device' in value && 'pin' in value
const samePin = (a: PinRef, b: PinRef): boolean => a.device === b.device && a.pin === b.pin

const GROUND = 'GND'
/** What the board itself is fed by: a supply it hands on. */
export const INPUT = 'input'
/** A USB socket that feeds a board whose descriptor names no inlets. */
const USB = 'usb'
const NONE: PinRole = { kind: 'none' }

/** What a board that runs at one voltage takes at its input: USB's own tolerance. */
const around = (mV: number) => ({ min: mV * 0.9, max: mV * 1.1 })

/** The supply a device hands on from its own terminal: whatever that is wired to (supply.ts). */
export const throughSupply = (device: number, terminal: string): string => `through:${device}:${terminal}`

/** What a pin of a device's package is, and its name. */
const deviceRole = (device: DeviceInfo, ref: string): { readonly role: PinRole; readonly label: string } => {
  const [, head = ref, slot, tail] = /^([^.[]+)(?:\[(\d+)\])?(?:\.(.+))?$/.exec(ref) ?? []
  if (head === 'power' && tail) {
    const kind = device.type?.powerPins?.find((p) => p.name === tail)?.kind
    return { role: kind === 'gnd' || (kind === undefined && tail === GROUND) ? { kind: 'ground' } : { kind: 'load', terminal: tail }, label: tail }
  }
  if (head === 'through' && tail) return { role: tail === GROUND ? { kind: 'ground', out: true } : { kind: 'source', supply: throughSupply(device.id, tail) }, label: tail }
  if (head === 'pin' && tail) {
    const pin = Number(tail)
    return { role: { kind: 'pin', at: { device: device.id, pin } }, label: device.pinAliases.get(pin) ?? devicePins(device)?.labels?.[pin] ?? `#${pin}` }
  }
  const field = fieldOf(device, head)
  if (!field) return { role: NONE, label: head === 'nc' ? tail ?? ref : ref }
  if (field.pinRef) return { role: { kind: 'use', field: head, ...(slot !== undefined ? { slot: Number(slot) } : {}) }, label: slot === undefined ? field.label : `${field.label} ${Number(slot) + 1}` }
  if (field.type === 'device' && tail) {
    if (field.requiresContract === HBRIDGE) return { role: { kind: 'motor', field: head, end: Number(tail.replace('out', '')) }, label: tail === 'out0' ? 'M+' : 'M−' }
    return { role: { kind: 'line', field: head, line: tail }, label: tail.toUpperCase() }
  }
  return { role: NONE, label: ref }
}

/** What a pin of a board's package is, and its name. */
const boardRole = (def: PartDef, { hardware, board }: WiringContext, chip: number | undefined, ref: string): { readonly role: PinRole; readonly label: string } => {
  const { max_mV } = board.power.limits
  if (ref === GROUND) return { role: { kind: 'ground' }, label: GROUND }
  if (ref === INPUT) return { role: { kind: 'source', supply: INPUT }, label: 'Input' }
  if (ref === USB) return { role: { kind: 'inlet', intake: { usb: true, mV: around(max_mV) } }, label: 'USB' }
  if (ref in def.supplies) return { role: { kind: 'source', supply: ref, ...(def.supplies[ref] === max_mV ? { intake: { mV: around(max_mV) } } : {}) }, label: ref }
  const dot = ref.indexOf('.')
  const head = ref.slice(0, dot)
  const tail = ref.slice(dot + 1)
  if (head === 'nc') return { role: NONE, label: tail }
  if (head === 'gpio') return { role: chip === undefined ? NONE : { kind: 'pin', at: { device: chip, pin: Number(tail) } }, label: `IO${tail}` }
  const terminal = hardware?.terminals.find((t) => t.id === head)
  const pin = terminal?.pins.find((p) => p.name === tail)
  if (!terminal || !pin) return { role: NONE, label: tail }
  const label = pin.kind === 'analog_in' ? terminal.name : pin.name
  if (pin.kind === 'gnd') return { role: { kind: 'ground' }, label }
  if (pin.kind === 'power_in') return { role: { kind: 'inlet', intake: { ...(terminal.type === 'usb_c' ? { usb: true as const } : {}), ...(pin.mV ? { mV: pin.mV } : {}) } }, label }
  if (pin.kind === 'power_out') return { role: { kind: 'source', supply: pin.rail ?? pin.name }, label }
  if (!pin.at) return { role: NONE, label }
  return { role: pin.kind === 'hbridge_out' ? { kind: 'output', device: pin.at.device, out: pin.at.pin } : { kind: 'pin', at: pin.at }, label }
}

const GENERIC_WIDTH = 30
/** A header down one edge of a plain part. */
const column = (id: string, side: 'left' | 'right', pins: readonly string[]): PartConnector[] =>
  (pins.length > 0 ? [{ id, shape: 'header', side, x: side === 'left' ? 1.3 : GENERIC_WIDTH - 1.3, y: 6, dx: 0, dy: PITCH, pins }] : [])

/** The pins of a type with no package, by its descriptor: what it takes on the left, its own pins on the right. */
const genericConnectors = (device: DeviceInfo, catalog: ServiceCatalog): PartConnector[] => {
  const fields = device.type?.config?.fields ?? []
  const lines = (field: WireField): string[] => {
    if (field.requiresContract === HBRIDGE) return ['out0', 'out1']
    const bus = [...catalog.devices.values()].find((t) => t.controller && t.contracts.includes(field.requiresContract ?? ''))
    return (bus?.config?.fields ?? []).filter((f) => f.pinRef && !f.optional).map((f) => f.id)
  }
  const left = [
    ...(device.type?.powerPins ?? []).filter((p) => p.kind !== 'nc').map((p) => `power.${p.name}`),
    ...fields.flatMap((f) => (f.type === 'device' ? lines(f).map((line) => `${f.id}.${line}`) : [])),
    ...fields.filter((f) => f.pinRef).flatMap((f) => (slotsOf(f) === 1 ? [f.id] : Array.from({ length: slotsOf(f) }, (_, i) => `${f.id}[${i}]`))),
  ]
  const right = pinList(devicePins(device)).map((pin) => `pin.${pin}`)
  return [...column('in', 'left', left), ...column('out', 'right', right)]
}

/** A plain board with these pins, for what has no package. */
const plainPart = (label: string, pcb: PcbColour, h: number, connectors: readonly PartConnector[], supplies: Readonly<Record<string, number>> = {}): PartDef =>
  ({ id: 'plain', label, size: { w: GENERIC_WIDTH, h }, svg: plateSvg(pcb, GENERIC_WIDTH, h), looks: new Map(), models: [], supplies, converted: {}, needs: [], connectors })

export const pinsOf = (part: string, connectors: readonly PartConnector[], what: (ref: string) => { readonly role: PinRole; readonly label: string }): CanvasPin[] =>
  connectors.flatMap((c) => c.pins.map((pin, i): CanvasPin => {
    const id = `${c.id}.${i}`
    const [ref = pin, print] = pin.split('=')
    return { key: `${part}:${id}`, part, id, connector: c.id, ...what(ref), ...(print ? { print } : {}), x: c.x + i * c.dx, y: c.y + i * c.dy, side: c.side, shape: c.shape }
  }))

/** What the canvas is made of: a board's view, as the Devices view has it. */
export interface WiringContext {
  readonly catalog: ServiceCatalog
  readonly board: BoardDescriptor
  /** Which bundled board it is, and what its descriptor says of its connectors. */
  readonly kind: string | undefined
  readonly hardware: BoardHardware | undefined
  readonly devices: readonly DeviceInfo[]
  readonly parts: PartLibrary
  /** Which model each device is, where the user said: it may look otherwise. */
  readonly models: readonly DeviceModel[]
  /** What feeds it from outside. */
  readonly feeds: readonly PowerFeed[]
}

/** The board's part when the app has no drawing of it: every free pin of its chip. */
const unknownBoard = (ctx: WiringContext, chip: DeviceInfo | undefined): PartDef => {
  const pins = chip ? pinList(devicePins(chip)).filter((pin) => mayOffer(ctx.board, chip, pin)).map((pin) => `gpio.${pin}`) : []
  const half = Math.ceil(pins.length / 2)
  const rows = Math.max(half, 1)
  return plainPart(ctx.board.name, 'black', rows * PITCH + 10, [...column('left', 'left', ['3V3', ...pins.slice(0, half)]), ...column('right', 'right', [GROUND, ...pins.slice(half)])], { '3V3': 3300 })
}

/** Two supplies on one connector that are printed alike (V+) are told apart by the names of their rails. */
const byRail = (pins: readonly CanvasPin[], { power }: BoardDescriptor): CanvasPin[] => pins.map((pin) => {
  const supply = pin.role.kind === 'source' ? pin.role.supply : undefined
  const alike = pins.some((p) => p.connector === pin.connector && p.label === pin.label && p.role.kind === 'source' && p.role.supply !== supply)
  const rail = supply !== undefined && alike ? power.rails.find((r) => r.id === supply) : undefined
  return rail ? { ...pin, label: rail.name } : pin
})

export const partsOf = (ctx: WiringContext): CanvasPart[] => {
  const chip = ctx.devices.find((d) => d.system && isBuiltinType(d.type))
  const drawn = ctx.kind === undefined ? undefined : ctx.parts.boards.get(ctx.kind)
  const def = drawn ?? unknownBoard(ctx, chip)
  const board: CanvasPart = {
    key: BOARD_PART, label: def.label, def, ...def.size, turn: 0, pieces: 0, row: 0,
    pins: byRail(pinsOf(BOARD_PART, def.connectors, (ref) => boardRole(def, ctx, chip?.id, ref)), ctx.board),
  }
  const packaged = (device: DeviceInfo): PartDef | undefined => {
    const own = ctx.parts.devices.get(device.type!.id)
    return own && looksAs(own, modelIn(own, ctx.models.find((m) => m.device === device.id)?.model))
  }
  const generic = (device: DeviceInfo): PartDef => {
    const connectors = genericConnectors(device, ctx.catalog)
    return plainPart(device.name, 'blue', Math.max(1, ...connectors.map((c) => c.pins.length)) * PITCH + 9, connectors)
  }
  return [board, ...ctx.devices.filter(isPart).map((device): CanvasPart => {
    const key = partKey(device.id)
    const def = packaged(device) ?? generic(device)
    return { key, device, label: device.name, def, ...partSize(def, configOf(device)), turn: 0, pins: pinsOf(key, def.connectors, (ref) => deviceRole(device, ref)) }
  })]
}

/** A device's config with what its descriptor gives a field that is not set. */
export const configOf = (device: DeviceInfo): FieldValues =>
  Object.fromEntries((device.type?.config?.fields ?? []).flatMap((f) => { const v = fieldValue(f, device.config); return v === undefined ? [] : [[f.id, v]] })) as FieldValues

/* ---- wires ---- */

/** The pins of the canvas by what they are. */
const findPin = (parts: readonly CanvasPart[], is: (role: PinRole) => boolean): CanvasPin | undefined => {
  for (const part of parts) for (const pin of part.pins) if (is(pin.role)) return pin
  return undefined
}

/** How many of a motor driver's outputs one of its channels has: two while it is made of full bridges. */
const outputsPerChannel = (ctx: WiringContext, parts: readonly CanvasPart[], bridge: number): number => {
  const outs = parts.flatMap((p) => p.pins).filter((p) => p.role.kind === 'output' && p.role.device === bridge).length
  const count = devicePins(ctx.devices.find((d) => d.id === bridge))?.count
  return count && outs >= count ? Math.floor(outs / count) : 1
}

/** The pin a device's setting names for one of its pins; undefined: not set. */
export const settingOf = (ctx: WiringContext, device: DeviceInfo, role: PinRole): PinRef | undefined => {
  if (role.kind === 'use') {
    const value = device.config[role.field]
    const pin: unknown = Array.isArray(value) ? value[role.slot ?? 0] : value
    return isPin(pin) ? pin : undefined
  }
  if (role.kind !== 'line') return undefined
  const bus = ctx.devices.find((d) => d.id === configOf(device)[role.field])
  const pin = bus?.config[role.line]
  return isPin(pin) ? pin : undefined
}

const KIND: Partial<Record<PinRole['kind'], WireKind>> = { use: 'signal', line: 'bus', motor: 'motor', load: 'supply', ground: 'ground' }

export const pinAt = (parts: readonly CanvasPart[], end: WireEnd): CanvasPin | undefined => parts.find((p) => p.key === partKey(end.device))?.pins.find((p) => p.id === end.pin)

/** What a device needs of the supply, not what it hands on. */
export const isSupply = ({ role }: CanvasPin): boolean => role.kind === 'load' || (role.kind === 'ground' && !role.out)

/** The supply others take from a device behind this terminal of it; undefined: it keeps what it gets there. */
export const handedOn = ({ device, pins }: CanvasPart, { role }: CanvasPin): string | undefined => {
  const id = device && role.kind === 'load' ? throughSupply(device.id, role.terminal) : undefined
  return pins.some((p) => p.role.kind === 'source' && p.role.supply === id) ? id : undefined
}
/** What a device runs from itself. */
const ownSupply = (part: CanvasPart): CanvasPin[] => part.pins.filter((p) => isSupply(p) && handedOn(part, p) === undefined)

/** Where a connector gives a device its supply too: it has the ground and one supply only. */
const suppliesOf = (part: CanvasPart, connector: string): { readonly source: CanvasPin; readonly ground: CanvasPin } | undefined => {
  const pins = part.pins.filter((p) => p.connector === connector)
  const sources = pins.filter((p) => p.role.kind === 'source')
  const ground = pins.find((p) => p.role.kind === 'ground')
  const one = new Set(sources.map((p) => (p.role.kind === 'source' ? p.role.supply : ''))).size === 1
  return one && ground ? { source: sources[0]!, ground } : undefined
}

/** Whether a pin is one of a device's own signals, which it is wired by; whether it gives one to others. */
export const isSignal = ({ role }: CanvasPin): boolean => role.kind === 'use' || role.kind === 'line' || role.kind === 'motor'
export const givesSignal = ({ role }: CanvasPin): boolean => role.kind === 'pin' || role.kind === 'output'

/**
 * What a connector gives a device plugged into it. A row with more signals than the device has is not one to plug it into, and one of a
 * voltage the device does not take is not where it gets its supply: then it is wired pin by pin.
 */
export const pluggedInto = (ctx: WiringContext, parts: readonly CanvasPart[], item: CanvasPart, { part, connector }: CanvasPin): ReturnType<typeof suppliesOf> => {
  const host = parts.find((p) => p.key === part)!
  const gives = host.pins.filter((p) => p.connector === connector && givesSignal(p)).length <= item.pins.filter(isSignal).length ? suppliesOf(host, connector) : undefined
  return gives && ownSupply(item).every((pin) => suits(ctx.models, parts, pin, gives.source)) ? gives : undefined
}

export const wiresOf = (ctx: WiringContext, parts: readonly CanvasPart[], supply: readonly SupplyWire[]): { readonly wires: readonly Wire[]; readonly loose: readonly LooseEnd[] } => {
  const wires: Wire[] = []
  const loose: LooseEnd[] = []
  const add = (from: CanvasPin, to: CanvasPin, implied = false) => {
    wires.push({ key: from.key, kind: KIND[from.role.kind] ?? 'signal', from, to, ...(implied ? { implied: true } : {}) })
  }
  for (const part of parts) {
    const { device } = part
    if (!device) continue
    const before = wires.length
    for (const pin of part.pins) {
      const { role } = pin
      if (role.kind === 'motor') {
        const { [role.field]: bridge, channel } = configOf(device)
        if (typeof bridge !== 'number') continue
        const each = outputsPerChannel(ctx, parts, bridge)
        const out = Number(channel ?? 0) * each + role.end
        const to = role.end < each ? findPin(parts, (r) => r.kind === 'output' && r.device === bridge && r.out === out) : undefined
        if (to) add(pin, to)
        continue
      }
      const at = settingOf(ctx, device, role)
      if (!at) continue
      const to = findPin(parts, (r) => r.kind === 'pin' && samePin(r.at, at))
      if (to) add(pin, to)
      else loose.push({ pin, at })
    }
    const plugged = wires.slice(before).map((w) => pluggedInto(ctx, parts, part, w.to)).find((gives) => gives !== undefined)
    for (const pin of part.pins.filter(isSupply)) {
      if (ctx.feeds.some((f) => f.to.device === device.id && f.to.pin === pin.id)) continue
      const kept = supply.find((w) => w.device === device.id && w.pin === pin.id)
      const to = kept && pinAt(parts, kept.to)
      if (to && pinFitRoles(pin.role, to.role)) add(pin, to)
      else if (plugged && handedOn(part, pin) === undefined) add(pin, pin.role.kind === 'ground' ? plugged.ground : plugged.source, true)
    }
  }
  return { wires, loose }
}

/** What is on the canvas: its parts and how they are wired. */
export interface WiredCanvas {
  readonly ctx: WiringContext
  readonly parts: readonly CanvasPart[]
  readonly wires: readonly Wire[]
  readonly cables: readonly Cable[]
}

/** The canvas once the project is `part`: the same parts where they stand, with their settings, wires and cables as they are then. */
export const canvasOf = (part: BoardPart, was: WiringContext, stood: readonly CanvasPart[]): WiredCanvas => {
  const { models, feeds, supply } = wiringOf(part)
  const ctx = { ...was, devices: deviceList(part, was.catalog, was.board), models, feeds }
  const parts = stood.map((p) => { const device = p.device && ctx.devices.find((d) => d.id === p.device!.id); return device ? { ...p, device } : p })
  return { ctx, parts, wires: wiresOf(ctx, parts, supply).wires, cables: cablesOf(parts, feeds) }
}

/* ---- power from outside ---- */

/** Where a feed may go: an inlet, or a terminal of a device that takes a supply; undefined: nowhere. */
export const intakeOf = ({ role }: CanvasPin): Intake | undefined =>
  (role.kind === 'inlet' ? role.intake : role.kind === 'source' ? role.intake : role.kind === 'load' ? {} : undefined)

/** Whether this cable goes into this pin: a USB plug into a USB socket, any other to anything else. */
export const feedFits = (pin: CanvasPin, kind: FeedKind): boolean => { const intake = intakeOf(pin); return intake !== undefined && (intake.usb === true) === (kind === 'usb') }

export const cableKey = (pin: CanvasPin): string => `feed:${pin.key}`

export const cablesOf = (parts: readonly CanvasPart[], feeds: readonly PowerFeed[]): Cable[] => feeds.flatMap((feed) => {
  const pin = pinAt(parts, feed.to)
  if (!pin || !feedFits(pin, feed.kind)) return []
  const far = (p: CanvasPin) => Math.hypot(p.x - pin.x, p.y - pin.y)
  // Its minus goes on the ground nearest to it on the same connector; a USB plug has both.
  const [ground] = feed.kind === 'usb' ? [] : parts.find((p) => p.key === pin.part)!.pins.filter((p) => p.connector === pin.connector && p.role.kind === 'ground').sort((a, b) => far(a) - far(b))
  return [{ key: cableKey(pin), feed, pin, ...(ground ? { ground } : {}) }]
})

export const fed = <T extends BoardPart>(part: T, parts: readonly CanvasPart[], pin: CanvasPin, feed: Omit<PowerFeed, 'to'>): T => ({ ...part, wiring: withFeed(wiringOf(part), { ...feed, to: endOf(parts, pin) }) })
export const unplugged = <T extends BoardPart>(part: T, { feed }: Cable): T => ({ ...part, wiring: withoutFeed(wiringOf(part), feed.to) })

/* ---- linking ---- */

/** Whether a wire can go from a device's pin to another at all, whatever is on them. */
const pinFitRoles = (from: PinRole, to: PinRole): boolean =>
  ((from.kind === 'use' || from.kind === 'line') && to.kind === 'pin') || (from.kind === 'motor' && to.kind === 'output') || (from.kind === 'load' && to.kind === 'source')
  || (from.kind === 'ground' && !from.out && to.kind === 'ground')

/** The device's end of a wire between two pins and the other end, whichever was given first. */
const ends = (a: CanvasPin, b: CanvasPin): readonly [CanvasPin, CanvasPin] | undefined => {
  if (a.part === b.part) return undefined
  if (a.part !== BOARD_PART && pinFitRoles(a.role, b.role)) return [a, b]
  return b.part !== BOARD_PART && pinFitRoles(b.role, a.role) ? [b, a] : undefined
}

export type PinFit = { readonly ok: true; readonly from: CanvasPin; readonly to: CanvasPin } | { readonly ok: false; readonly why: string }

const no = (why: string): PinFit => ({ ok: false, why })

/** Whether a wire goes between two pins, or why not. */
export const pinFit = (ctx: WiringContext, parts: readonly CanvasPart[], a: CanvasPin, b: CanvasPin): PinFit => {
  const pair = ends(a, b)
  if (!pair) return no('These two pins do not go together.')
  const [from, to] = pair
  const device = parts.find((p) => p.key === from.part)!.device!
  const yes: PinFit = { ok: true, from, to }
  if (from.role.kind === 'line' && to.role.kind === 'pin') return busOf(ctx, device, from.role, to.role.at) === undefined ? no(`No bus of the board has its ${from.label} on this pin.`) : yes
  if (from.role.kind === 'motor' && to.role.kind === 'output') {
    const each = outputsPerChannel(ctx, parts, to.role.device)
    return to.role.out % each === from.role.end % each ? yes : no('M+ goes on the first output of a pair, M− on the second: to turn it the other way, use the motor\'s Reverse direction.')
  }
  if (from.role.kind !== 'use' || to.role.kind !== 'pin') return yes
  const { at } = to.role
  const giver = ctx.devices.find((d) => d.id === at.device)
  const field = fieldOf(device, from.role.field)
  if (!giver?.type?.pins || !field) return no('This pin is of no device.')
  if (!pinCan(giver.type.pins, at.pin, field.requires)) return no(`${field.label} needs a pin with ${field.requires?.toUpperCase()}.`)
  if (field.ofChip && !isBuiltinType(giver.type)) return no(`${field.label} needs a pin of the chip itself.`)
  if (!mayOffer(ctx.board, giver, at.pin)) return no('The board keeps this pin for itself.')
  const user = pinUsers(ctx.devices, giver).find((u) => u.use.pin.pin === at.pin)
  const own = settingOf(ctx, device, from.role)
  if (user && !(user.by.id === device.id && own && samePin(own, at))) return no(`${user.by.name} uses this pin already.`)
  return yes
}

/** The bus that has the line on this pin. */
export const busOf = (ctx: WiringContext, device: DeviceInfo, role: Extract<PinRole, { kind: 'line' }>, at: PinRef): DeviceInfo | undefined => {
  const contract = fieldOf(device, role.field)?.requiresContract
  return ctx.devices.find((d) => {
    const pin = d.type?.contracts.includes(contract ?? '') ? d.config[role.line] : undefined
    return isPin(pin) && samePin(pin, at)
  })
}

const withConfig = <T extends BoardPart>(part: T, id: number, change: (config: FieldValues) => FieldValues): T =>
  ({ ...part, devices: part.devices.map((d) => (d.id === id ? { ...d, config: change(d.config ?? {}) } : d)) })

/** The config with the pin of a `use` set, or taken off (null). */
const withPin = (device: DeviceInfo, role: Extract<PinRole, { kind: 'use' }>, pin: PinRef | null) => (config: FieldValues): FieldValues => {
  const field = fieldOf(device, role.field)!
  const count = slotsOf(field)
  if (count === 1) {
    if (pin) return { ...config, [role.field]: { ...pin } }
    const { [role.field]: _off, ...rest } = config
    return rest
  }
  const now = config[role.field] as readonly (PinRef | null)[] | undefined
  return { ...config, [role.field]: Array.from({ length: count }, (_, i) => (i === (role.slot ?? 0) ? pin && { ...pin } : now?.[i] ?? null)) } as FieldValues
}

const wiringOf = (part: BoardPart) => part.wiring ?? EMPTY_WIRING

const endOf = (parts: readonly CanvasPart[], pin: CanvasPin): WireEnd => {
  const device = parts.find((p) => p.key === pin.part)?.device?.id
  return { ...(device !== undefined ? { device } : {}), pin: pin.id }
}

/** The part of the project with a wire between two pins that go together (`pinFit`); as it is when they do not. */
export const connected = <T extends BoardPart>(part: T, ctx: WiringContext, parts: readonly CanvasPart[], a: CanvasPin, b: CanvasPin): T => {
  const fit = pinFit(ctx, parts, a, b)
  if (!fit.ok) return part
  const { from, to } = fit
  const device = parts.find((p) => p.key === from.part)!.device!
  const { role } = from
  if (role.kind === 'use' && to.role.kind === 'pin') return withConfig(part, device.id, withPin(device, role, to.role.at))
  if (role.kind === 'line' && to.role.kind === 'pin') {
    const bus = busOf(ctx, device, role, to.role.at)!
    return withConfig(part, device.id, (config) => ({ ...config, [role.field]: bus.id }))
  }
  if (role.kind === 'motor' && to.role.kind === 'output') {
    const { device: bridge, out } = to.role
    return withConfig(part, device.id, (config) => ({ ...config, [role.field]: bridge, channel: Math.floor(out / outputsPerChannel(ctx, parts, bridge)) }))
  }
  return { ...part, wiring: withSupply(wiringOf(part), device.id, from.id, endOf(parts, to)) }
}

/** The part of the project with a wire taken off. One that comes with a connector goes when the device leaves it. */
export const disconnected = <T extends BoardPart>(part: T, parts: readonly CanvasPart[], wire: Wire): T => {
  if (wire.implied) return part
  const device = parts.find((p) => p.key === wire.from.part)!.device!
  const { role } = wire.from
  if (role.kind === 'use') return withConfig(part, device.id, withPin(device, role, null))
  if (role.kind === 'line' || role.kind === 'motor') return withConfig(part, device.id, ({ [role.field]: _off, ...rest }) => rest)
  return { ...part, wiring: withSupply(wiringOf(part), device.id, wire.from.id, undefined) }
}
