import type { SupplyRange } from '@backend'
import type { Point } from '@ui/canvas/geometry'
import { baseConfig, deviceProblems, isBuiltinType } from '../devices/devices'
import type { DeviceInfo } from '../devices/devices'
import { activate, busAddress, controllers, devicesOnBus, holderOf } from '../interfaces/interfaces'
import type { BoardPart } from '../project/projectFile'
import { pinPoint } from './placement'
import { openPins, supplyOf } from './supply'
import { overlap, rangeOf } from './voltage'
import { BOARD_PART, busOf, canvasOf, configOf, connected, fieldOf, givesSignal, handedOn, isSignal, isSupply, partKey, pinFit, pluggedInto, settingOf } from './wiring'
import type { CanvasPart, CanvasPin, WiredCanvas } from './wiring'

/*
 * Wires made without the user naming each, pure:
 *
 *   withSet         the supply and the ground that go with a signal the user wired, where the board has a supply of its own that the
 *                   device takes; a regulator is never chosen for them
 *   autoConnected   everything the devices still miss: their signals, their bus (turned on when the board has none), their motor
 *                   driver, their supply. Nothing that is set is changed, and no voltage is: a regulator's is offered, as ever
 *
 * Which pins go together is `pinFit`'s to say, as for a wire by hand. Of those the best is taken: a connector that gives the device its
 * supply too, the supply nearest to what it runs at, the pin nearest to it. One that brings a mistake Write or the supply's
 * simulation would tell of is not taken at all: the pin stays free, and the user hears why.
 */

export type Places = ReadonlyMap<string, Point>

/** The project on its way, with the canvas as it is by then. */
interface Draft extends WiredCanvas {
  readonly part: BoardPart
}
const draftOf = (part: BoardPart, { ctx, parts }: Pick<WiredCanvas, 'ctx' | 'parts'>): Draft => ({ part, ...canvasOf(part, ctx, parts) })
const wiredTo = (draft: Draft, from: CanvasPin, to: CanvasPin): Draft => draftOf(connected(draft.part, draft.ctx, draft.parts, from, to), draft)
const itemOf = ({ parts }: Pick<WiredCanvas, 'parts'>, key: string): CanvasPart => parts.find((p) => p.key === key)!

type Far = (a: CanvasPin, b: CanvasPin) => number
const farIn = (places: Places): Far => (a, b) => { const [p, q] = [a, b].map((pin) => pinPoint(pin, places.get(pin.part) ?? { x: 0, y: 0 })); return Math.hypot(p!.x - q!.x, p!.y - q!.y) }

/* ---- which pin ---- */

/** A pin a wire could go to, less good the higher it ranks: `first` before anything else, `then` after what the supply warns of. Of those of a `kind` only the best is tried. */
interface Candidate {
  readonly pin: CanvasPin
  readonly kind: unknown
  readonly first: number
  readonly then: number
}

const inOrder = (from: CanvasPin, candidates: readonly Candidate[], far: Far): Candidate[] =>
  [...candidates].sort((a, b) => a.first - b.first || a.then - b.then || far(from, a.pin) - far(from, b.pin))

/** What is wrong with the project now: what Write would say, and the supply. */
const flawsOf = ({ part, ctx, parts, wires }: Draft) => {
  const { nets, hints } = supplyOf(ctx, part, parts, wires, 'run')
  const texts = (severity: string) => hints.filter((h) => h.severity === severity).map((h) => h.text)
  return { nets, errors: [...deviceProblems(part, ctx.catalog, ctx.board), ...texts('error')], warnings: texts('warning').length }
}
type Flaws = ReturnType<typeof flawsOf>

/** What a change made wrong, a part that has just got a supply of which nothing says the voltage too. */
const madeWrong = (before: Flaws, now: Flaws): string[] => [
  ...now.errors.filter((text) => !before.errors.includes(text)),
  ...now.nets.filter((net) => net.set_mV === undefined && !net.regulator
    && net.loads.some((l) => l.range && !before.nets.some((b) => b.id === net.id && b.loads.some((o) => o.device.id === l.device.id)))).map((net) => `nothing says what ${net.name} gives.`),
]

/** The project with the pin wired to the best of these, or why to none. */
const wiredBest = (draft: Draft, from: CanvasPin, candidates: readonly Candidate[], far: Far, none: string): Draft | string => {
  const before = flawsOf(draft)
  const best = new Map<unknown, Candidate>()
  for (const c of inOrder(from, candidates, far)) if (!best.has(c.kind)) best.set(c.kind, c)
  const tried = [...best.values()].map((c) => { const made = wiredTo(draft, from, c.pin); const flaws = flawsOf(made); return { ...c, made, wrong: madeWrong(before, flaws), warnings: flaws.warnings } })
  const good = tried.filter((t) => t.wrong.length === 0).sort((a, b) => a.first - b.first || a.warnings - b.warnings || a.then - b.then || far(from, a.pin) - far(from, b.pin))[0]
  const wrong = tried[0]?.wrong[0]
  return good?.made ?? (wrong === undefined ? none : `${from.label} is left free, else ${wrong}`)
}

/* ---- the supply ---- */

/** The voltages a terminal takes; of one that hands its supply on, those of what is behind it. */
const takes = ({ ctx, parts, wires }: Draft, item: CanvasPart, pin: CanvasPin): SupplyRange | undefined => {
  const supply = handedOn(item, pin)
  if (supply === undefined) return rangeOf(ctx.models, item, pin)
  const all = overlap(wires.filter((w) => w.to.role.kind === 'source' && w.to.role.supply === supply).map((w) => rangeOf(ctx.models, itemOf({ parts }, w.from.part), w.from)))
  return all === 'none' ? undefined : all
}

/** Any fixed supply is before one that has to be set. */
const TO_BE_SET = 1_000_000

/** Where on the board an open terminal or ground of a device may go. */
const sourcesFor = (draft: Draft, item: CanvasPart, pin: CanvasPin): Candidate[] => {
  const { ctx, parts, wires } = draft
  const board = itemOf(draft, BOARD_PART)
  const range = takes(draft, item, pin)
  if (pin.role.kind !== 'ground' && !range) return []
  // A plain terminal before a pin of a connector something else is plugged into, or could be.
  const busy = (p: CanvasPin): number => Number(board.pins.some((o) => o.connector === p.connector && givesSignal(o))) * 2 + Number(wires.some((w) => w.to.key === p.key))
  const beside = new Set(wires.filter((w) => w.from.part === item.key && w.kind === 'supply').map((w) => w.to.connector))
  return board.pins.filter((p) => pinFit(ctx, parts, pin, p).ok).flatMap((p): Candidate[] => {
    if (p.role.kind !== 'source' || !range) return [{ pin: p, kind: 'ground', first: Number(!beside.has(p.connector)), then: busy(p) }]
    const mV = board.def.supplies[p.role.supply]
    if (mV !== undefined && (mV < range.min || mV > range.max)) return []
    return [{ pin: p, kind: p.role.supply, first: mV === undefined ? TO_BE_SET : Math.abs(mV - (range.nominal ?? range.min)), then: busy(p) }]
  })
}

export const withSet = (part: BoardPart, { ctx, parts }: Pick<WiredCanvas, 'ctx' | 'parts'>, places: Places, a: CanvasPin, b: CanvasPin): BoardPart => {
  const fit = pinFit(ctx, parts, a, b)
  if (!fit.ok || (fit.from.role.kind !== 'use' && fit.from.role.kind !== 'line') || fit.to.part !== BOARD_PART) return part
  const far = farIn(places)
  let draft = draftOf(part, { ctx, parts })
  // With the device as it is now: the connector it has just been plugged into may give it all it needs.
  for (const pin of openPins(itemOf(draft, fit.from.part), draft.wires, draft.cables)) {
    const [best] = inOrder(pin, sourcesFor(draft, itemOf(draft, pin.part), pin).filter((c) => c.first < TO_BE_SET), far)
    if (best) draft = wiredTo(draft, pin, best.pin)
  }
  return draft.part
}

/* ---- the signals ---- */

/** The device a setting names, when it is one the setting can name. */
const namedBy = (ctx: WiredCanvas['ctx'], device: DeviceInfo, field: string): DeviceInfo | undefined => {
  const contract = fieldOf(device, field)?.requiresContract
  const id = configOf(device)[field]
  return ctx.devices.find((d) => d.id === id && d.type?.contracts.includes(contract ?? ''))
}

/** The pins of a device that miss a wire: its signals, then its supply. What a setting names already is the user's, on a connector or not. */
export const missingWires = ({ ctx, wires, cables }: WiredCanvas, item: CanvasPart): CanvasPin[] => {
  const { device, def } = item
  if (!device) return []
  const signals = item.pins.filter((pin) => {
    const { role } = pin
    if (role.kind === 'use') return settingOf(ctx, device, role) === undefined && (!fieldOf(device, role.field)?.optional || def.needs.includes(role.field))
    if (role.kind === 'line') { const bus = namedBy(ctx, device, role.field); return !bus || bus.uses.length === 0 }
    return role.kind === 'motor' && !namedBy(ctx, device, role.field)
  })
  return [...signals, ...openPins(item, wires, cables)]
}

/** Another device with the same address on a bus: the two would answer at once. */
const twinOn = ({ ctx }: Draft, device: DeviceInfo, bus: number): DeviceInfo | undefined => {
  const address = (d: DeviceInfo) => busAddress({ ...d, config: configOf(d) })
  return address(device) === undefined ? undefined : devicesOnBus(ctx.devices, bus).find((d) => d.id !== device.id && address(d) === address(device))
}

/** The project with one more bus for a device: one that is on but has no pins yet, else the chip's next free one, its lines on the free pins nearest to the device's. */
const withBus = (draft: Draft, item: CanvasPart, lines: readonly CanvasPin[], field: string, far: Far): Draft | undefined => {
  const { ctx, part, parts } = draft
  const contract = fieldOf(item.device!, field)?.requiresContract ?? ''
  const bare = ctx.devices.find((d) => !d.system && d.board === undefined && d.type?.controller && d.type.contracts.includes(contract) && d.uses.length === 0)
  const kind = [...ctx.catalog.devices.values()].find((t) => t.controller && t.contracts.includes(contract))?.controller?.kind
  const free = kind && controllers(ctx.catalog, kind, ctx.board.platform).find((c) => !holderOf(ctx.devices, c))
  if (!bare && !free) return undefined
  const on = bare ? { part, id: bare.id } : activate(part, ctx.board, ctx.catalog, free!, undefined)
  // A bus is no part of the canvas: here it is one, with the device's own lines as its pins.
  const key = partKey(on.id)
  const ends = lines.map((l): CanvasPin => ({ ...l, key: `${key}:${l.id}`, part: key, role: { kind: 'use', field: l.role.kind === 'line' ? l.role.line : '' } }))
  const opened = canvasOf(on.part, ctx, parts)
  let now = draftOf(on.part, { ctx, parts: [...parts, { ...item, key, device: opened.ctx.devices.find((d) => d.id === on.id)!, pins: ends }] })
  for (const [i, end] of ends.entries()) {
    const chip = itemOf(now, BOARD_PART).pins.filter((p) => p.role.kind === 'pin' && isBuiltinType(ctx.devices.find((d) => p.role.kind === 'pin' && d.id === p.role.at.device)?.type) && pinFit(now.ctx, now.parts, end, p).ok)
    const [nearest] = chip.sort((a, b) => far(lines[i]!, a) - far(lines[i]!, b))
    if (!nearest) return undefined
    now = wiredTo(now, end, nearest)
  }
  return draftOf(now.part, draft)
}

const onBus = (draft: Draft, item: CanvasPart, pin: CanvasPin, field: string, far: Far): Draft | string => {
  const { ctx, parts } = draft
  const device = item.device!
  const lines = item.pins.filter((p) => p.role.kind === 'line' && p.role.field === field)
  const usual = baseConfig(device.type, ctx.board)[field]
  const reached = lines.map((line) => ({ line, on: itemOf(draft, BOARD_PART).pins.flatMap((p) => { const bus = line.role.kind === 'line' && p.role.kind === 'pin' && pinFit(ctx, parts, line, p).ok ? busOf(ctx, device, line.role, p.role.at) : undefined; return bus ? [{ pin: p, bus }] : [] }) }))
  const { line, on } = reached.find((r) => r.on.length > 0) ?? { line: pin, on: [] }
  const free = on.filter(({ bus }) => !twinOn(draft, device, bus.id))
  if (free.length > 0) return wiredBest(draft, line, free.map(({ pin: p, bus }) => ({ pin: p, kind: bus.id, first: Number(bus.id !== usual), then: 0 })), far, '')
  const more = withBus(draft, item, lines, field, far)
  if (more) return onBus(more, itemOf(more, item.key), pin, field, far)
  const twin = on.map(({ bus }) => twinOn(draft, device, bus.id)).find((d) => d !== undefined)
  return twin ? `it has the address of ${twin.name}.` : `no free pins for its ${fieldOf(device, field)?.label ?? field}.`
}

/** The project with a pin of a device wired where it is best, or why it is not. */
const wiredUp = (draft: Draft, item: CanvasPart, pin: CanvasPin, far: Far): Draft | string => {
  const { ctx, parts, wires } = draft
  const { role } = pin
  if (isSupply(pin)) {
    const sources = sourcesFor(draft, item, pin)
    return wiredBest(draft, pin, sources, far, takes(draft, item, pin) || role.kind === 'ground' ? `nothing here gives what ${pin.label} takes.` : `what ${pin.label} takes is not known.`)
  }
  if (role.kind === 'line') return onBus(draft, item, pin, role.field, far)
  const fits = parts.flatMap((p) => p.pins).filter((p) => pinFit(ctx, parts, pin, p).ok)
  if (role.kind === 'motor') {
    const free = fits.filter((p) => !wires.some((w) => w.to.key === p.key))
    return wiredBest(draft, pin, free.map((p) => ({ pin: p, kind: p.role.kind === 'output' ? p.role.device : undefined, first: 0, then: 0 })), far, 'no free motor output.')
  }
  // A device with one signal is plugged into a connector that has its supply too, where there is one; any other signal is best on the chip itself.
  const plug = item.pins.filter(isSignal).length === 1
  return wiredBest(draft, pin, fits.map((p) => {
    const gives = plug ? pluggedInto(ctx, parts, item, p)?.source.role : undefined
    const giver = p.role.kind === 'pin' ? p.role.at.device : undefined
    const chip = isBuiltinType(ctx.devices.find((d) => d.id === giver)?.type)
    const supply = gives?.kind === 'source' ? gives.supply : ''
    return { pin: p, kind: `${giver} ${supply}`, first: gives ? 0 : chip ? 1 : 2, then: 0 }
  }), far, `no free pin for ${pin.label}.`)
}

export interface AutoWired {
  readonly part: BoardPart
  /** The names of the devices that got a wire, and of the buses turned on for them. */
  readonly wired: readonly string[]
  readonly turnedOn: readonly string[]
  /** What could not be wired, and why. */
  readonly left: readonly string[]
}

/** The project with everything wired that is not yet, of the part `only` or of all; with what they are plugged into, which may need its own supply for them. */
export const autoConnected = (part: BoardPart, canvas: Pick<WiredCanvas, 'ctx' | 'parts'>, places: Places, only?: string): AutoWired => {
  const far = farIn(places)
  const start = draftOf(part, canvas)
  let draft = start
  const left = new Set<string>()
  const tried = new Set<string>()
  const wireUp = (key: string) => {
    for (;;) {
      const item = itemOf(draft, key)
      const pin = missingWires(draft, item).find((p) => !tried.has(p.key))
      if (!pin) return
      tried.add(pin.key)
      const next = wiredUp(draft, item, pin, far)
      if (typeof next === 'string') left.add(`${item.label}: ${next}`)
      else draft = next
    }
  }
  /** How many pins the signal of a part with the least choice may go to: those with few go first. */
  const choice = (item: CanvasPart): number => Math.min(...missingWires(start, item).filter((p) => !isSupply(p)).map((pin) => start.parts.flatMap((p) => p.pins).filter((p) => pinFit(start.ctx, start.parts, pin, p).ok).length))
  const targets = start.parts.filter((p) => p.device && (only === undefined || p.key === only)).map((item) => ({ key: item.key, choice: choice(item) })).sort((a, b) => (a.choice === b.choice ? 0 : a.choice - b.choice))
  const reached = new Set(targets.map((t) => t.key))
  for (let before = -1; before !== tried.size;) {
    before = tried.size
    for (const key of [...reached]) wireUp(key)
    for (const wire of draft.wires) if (reached.has(wire.from.part) && wire.to.part !== BOARD_PART) reached.add(wire.to.part)
  }
  const had = new Set(start.wires.map((w) => `${w.key}>${w.to.key}`))
  const got = new Set(draft.wires.filter((w) => !had.has(`${w.key}>${w.to.key}`)).map((w) => w.from.part))
  return {
    part: draft.part,
    wired: draft.parts.filter((p) => got.has(p.key)).map((p) => p.label),
    turnedOn: draft.part.devices.filter((d) => !part.devices.some((o) => o.id === d.id)).map((d) => d.name),
    left: [...left],
  }
}
