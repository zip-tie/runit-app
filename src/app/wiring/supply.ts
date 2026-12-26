import type { ServiceCatalog, SupplyRange } from '@backend'
import type { DeviceInfo } from '../devices/devices'
import type { BoardPart, Step } from '../project/projectFile'
import { drawOf } from './loads'
import type { Activity } from './loads'
import { modelIn } from './partLibrary'
import type { PartModel } from './partLibrary'
import { BOARD_PART, configOf, isPart, isSupply, partKey, throughSupply } from './wiring'
import type { CanvasPart, CanvasPin, Wire, WiringContext } from './wiring'

/*
 * The supply of the parts, simulated in a simple way, pure: each source with the loads wired to it, what they draw by their models
 * while they rest, run or are at their worst, and the voltage that is left. It is to find gross mistakes (a wrong voltage, a source
 * that gives too little), not to be exact: no wires, no ramps, no capacitors.
 */

export interface NetLoad {
  readonly device: DeviceInfo
  /** What it draws now; undefined: nothing says. */
  readonly mA: number | undefined
  /** The voltages it takes; undefined: nothing says. */
  readonly range: SupplyRange | undefined
}

export interface SupplyNet {
  readonly id: string
  readonly name: string
  readonly loads: readonly NetLoad[]
  /** What the source is set to; undefined: not set, or the program sets it. */
  readonly set_mV: number | undefined
  /** What is left of it with these loads. */
  readonly mV: number | undefined
  readonly mA: number
  /** Whether every load says what it draws: else `mA` is the least. */
  readonly complete: boolean
  readonly limit_mA: number | undefined
  /** The regulator of the board that gives it. */
  readonly regulator?: DeviceInfo
}

/** A voltage a regulator could be set to for its loads: the user is asked. */
export interface VoltageOffer {
  readonly regulator: DeviceInfo
  readonly net: string
  readonly mV: number
  /** What every load of it takes. */
  readonly range: SupplyRange
}

export interface SupplyHint {
  readonly severity: 'error' | 'warning' | 'info'
  readonly text: string
  /** The parts it is about (their keys). */
  readonly parts: readonly string[]
  readonly offer?: VoltageOffer
}

export interface SupplyState {
  readonly nets: readonly SupplyNet[]
  readonly hints: readonly SupplyHint[]
}

const VREG = 'POWER_VREG'
const VOLTAGE = 'VOLTAGE'
const ENABLE = 'ENABLE'

export const volts = (mV: number): string => `${Number((mV / 1000).toFixed(2))} V`
export const amps = (mA: number): string => (mA < 1000 ? `${Math.round(mA)} mA` : `${Number((mA / 1000).toFixed(2))} A`)

/* ---- a load ---- */

/** The model a device is: the one the user picked, else the first of its package. */
export const modelOf = (part: BoardPart, item: CanvasPart): PartModel | undefined =>
  modelIn(item.def, part.wiring?.models.find((m) => m.device === item.device?.id)?.model)

/** What a part draws, mA, at the voltage it gets; undefined when neither its model, the user nor its descriptor says. */
export const currentOf = (part: BoardPart, item: CanvasPart, activity: Activity, mV?: number): number | undefined => {
  const device = item.device!
  const own = part.wiring?.models.find((m) => m.device === device.id)
  if (activity === 'run' && own?.run_mA !== undefined) return own.run_mA
  if (activity === 'peak' && own?.peak_mA !== undefined) return own.peak_mA
  const model = modelOf(part, item)
  return model ? drawOf(model.load, activity, configOf(device), mV, own?.load_pct === undefined ? undefined : own.load_pct / 100) : device.type?.maxCurrentMa
}

const overlap = (ranges: readonly (SupplyRange | undefined)[]): SupplyRange | undefined | 'none' => {
  const known = ranges.filter((r) => r !== undefined)
  if (known.length === 0) return undefined
  const min = Math.max(...known.map((r) => r.min))
  const max = Math.min(...known.map((r) => r.max))
  const nominal = known.map((r) => r.nominal).find((n) => n !== undefined && n >= min && n <= max)
  return min > max ? 'none' : { min, max, ...(nominal !== undefined ? { nominal } : {}) }
}

/** The voltages a part takes at a terminal: its descriptor's and its model's. */
const rangeOf = (part: BoardPart, item: CanvasPart, pin: CanvasPin): SupplyRange | undefined => {
  const terminal = pin.role.kind === 'load' ? pin.role.terminal : undefined
  const both = overlap([item.device?.type?.powerPins?.find((p) => p.name === terminal)?.voltage, modelOf(part, item)?.mV])
  return both === 'none' ? undefined : both
}

/* ---- a source ---- */

const voltageField = (catalog: ServiceCatalog) => catalog.contracts.get(VREG)?.commands.get(VOLTAGE)?.write?.args?.fields[0]

const isRegulatorStep = (step: Step, device: number, command: string): step is Extract<Step, { kind: 'device' }> =>
  step.kind === 'device' && step.device === device && step.contract === VREG && step.command === command

/** The voltage a regulator's start commands set, mV. */
const startVoltage = (catalog: ServiceCatalog, regulator: DeviceInfo): number | undefined => {
  const field = voltageField(catalog)
  const step = [...regulator.defaults].reverse().find((s) => isRegulatorStep(s, regulator.id, VOLTAGE))
  const value = field && step?.kind === 'device' ? Number(step.args?.[field.id]) : NaN
  return Number.isFinite(value) ? Math.round(value * (field!.scale ?? 1)) : undefined
}

/** A regulator's start commands with its voltage set, and it turned on. */
export const withVoltage = (steps: readonly Step[], catalog: ServiceCatalog, regulator: number, mV: number): Step[] => {
  const field = voltageField(catalog)
  if (!field) return [...steps]
  const set: Step = { kind: 'device', device: regulator, contract: VREG, command: VOLTAGE, args: { [field.id]: mV / (field.scale ?? 1) } }
  const on = steps.find((s) => isRegulatorStep(s, regulator, ENABLE)) ?? { kind: 'device', device: regulator, contract: VREG, command: ENABLE, args: { enable: true } }
  return [...steps.filter((s) => !isRegulatorStep(s, regulator, VOLTAGE) && !isRegulatorStep(s, regulator, ENABLE)), set, on as Step]
}

const names = (devices: readonly DeviceInfo[]): string => devices.map((d) => d.name).join(', ')
const span = (r: SupplyRange): string => `${volts(r.min).replace(' V', '')} to ${volts(r.max)}`

export const supplyOf = (ctx: WiringContext, part: BoardPart, parts: readonly CanvasPart[], wires: readonly Wire[], activity: Activity): SupplyState => {
  const { catalog, board, hardware } = ctx
  const hints: SupplyHint[] = []
  const fixed = parts.find((p) => p.key === BOARD_PART)?.def.supplies ?? {}
  const railOf = (id: string) => board.power.rails.find((r) => r.id === id)
  const regulatorOf = (id: string) => ctx.devices.find((d) => d.id === railOf(id)?.regulator)
  const setOf = (id: string): number | undefined => { const regulator = regulatorOf(id); return regulator ? startVoltage(catalog, regulator) : fixed[id] }
  const itemOf = (key: string) => parts.find((p) => p.key === key)!
  /** The terminals that hand their supply on, by the supply others take there. */
  const sourceId = ({ role }: CanvasPin): string => (role.kind === 'source' ? role.supply : '')
  const through = new Map(parts.flatMap(({ device, pins }) => pins.flatMap((pin) => {
    const id = device && pin.role.kind === 'load' ? throughSupply(device.id, pin.role.terminal) : undefined
    return id !== undefined && pins.some((p) => sourceId(p) === id) ? [[id, pin] as const] : []
  })))
  const isThrough = (pin: CanvasPin): boolean => [...through.values()].some((p) => p.key === pin.key)

  /** The supply a wire's end is of: what a device hands on is of the one its own terminal is wired to. Undefined: of none yet. */
  const supplyAt = ({ role }: CanvasPin, seen: readonly string[] = []): string | undefined => {
    if (role.kind !== 'source') return undefined
    if (!through.has(role.supply)) return role.supply
    const feed = wires.find((w) => w.from.key === through.get(role.supply)?.key)
    return feed && !seen.includes(role.supply) ? supplyAt(feed.to, [...seen, role.supply]) : undefined
  }
  const groups = new Map<string, NetLoad[]>()
  const join = (id: string, load: NetLoad) => groups.set(id, [...(groups.get(id) ?? []), load])
  for (const wire of wires) {
    const item = itemOf(wire.from.part)
    const supply = supplyAt(wire.to)
    // What only goes through a device is drawn by the devices behind it.
    if (supply !== undefined && !isThrough(wire.from)) join(supply, { device: item.device!, mA: currentOf(part, item, activity, setOf(supply)), range: rangeOf(part, item, wire.from) })
    // A motor draws through its driver: one load, whichever of its wires is asked.
    if (wire.to.role.kind === 'output' && wire.from.role.kind === 'motor' && wire.from.role.end === 0) join(`bridge:${wire.to.role.device}`, { device: item.device!, mA: currentOf(part, item, activity), range: undefined })
  }

  const nets = [...groups].map(([id, loads]): SupplyNet => {
    const known = loads.filter((l) => l.mA !== undefined)
    const mA = known.reduce((sum, l) => sum + l.mA!, 0)
    const rail = railOf(id)
    const source = id.startsWith('bridge:') ? ctx.devices.find((d) => d.id === Number(id.slice(7))) : regulatorOf(id)
    // A fixed supply is the board's input itself when it has its voltage; what makes a lower one is not described.
    const limit = source?.type?.maxCurrentMa ?? (fixed[id] === board.power.limits.max_mV ? board.power.limits.max_mA : undefined)
    const set = setOf(id)
    const sags = set !== undefined && limit !== undefined && mA > limit
    return {
      id, name: rail?.name ?? (id.startsWith('bridge:') ? source?.name ?? id : id), loads, set_mV: set, mV: set === undefined ? undefined : sags ? Math.round((set * limit) / mA) : set, mA,
      complete: known.length === loads.length, limit_mA: limit, ...(rail && source ? { regulator: source } : {}),
    }
  })

  for (const net of nets) {
    const devices = net.loads.map((l) => l.device)
    const keys = devices.map((d) => partKey(d.id))
    const say = (severity: SupplyHint['severity'], text: string, offer?: VoltageOffer) => hints.push({ severity, text, parts: keys, ...(offer ? { offer } : {}) })
    const range = overlap(net.loads.map((l) => l.range))
    if (range === 'none') say('error', `${net.name}: ${names(devices)} need different voltages.`)
    else if (range) {
      const { regulator } = net
      const gives = hardware?.rails.find((r) => r.id === net.id)
      const least = Math.max(range.min, gives?.min_mV ?? 0)
      const most = Math.min(range.max, gives?.max_mV ?? Infinity)
      const wanted = Math.min(most, Math.max(least, range.nominal ?? least))
      const offer = regulator && least <= most ? { regulator, net: net.name, mV: wanted, range } : undefined
      const byProgram = regulator !== undefined && part.program.blocks.some((b) => b.device === regulator.id)
      if (net.set_mV === undefined) {
        if (regulator && !byProgram) say('warning', `${net.name} has no voltage set: ${names(devices)} ${devices.length > 1 ? 'need' : 'needs'} ${span(range)}.`, offer)
      } else if (net.set_mV > range.max) say('error', `${net.name} gives ${volts(net.set_mV)}: too much for ${names(net.loads.filter((l) => l.range && l.range.max < net.set_mV!).map((l) => l.device))} (${volts(range.max)}).`, offer)
      else if (net.set_mV < range.min) say('error', `${net.name} gives ${volts(net.set_mV)}: too little for ${names(net.loads.filter((l) => l.range && l.range.min > net.set_mV!).map((l) => l.device))} (${volts(range.min)}).`, offer)
    }
    if (net.limit_mA !== undefined && net.mA > net.limit_mA) {
      say(activity === 'peak' ? 'warning' : 'error', `${net.name} is overloaded: ${amps(net.mA)} of ${amps(net.limit_mA)}${net.mV !== undefined ? `, it falls to about ${volts(net.mV)}` : ''}.`)
    }
    const silent = net.loads.filter((l) => l.mA === undefined).map((l) => l.device)
    if (silent.length > 0) say('info', `${names(silent)}: the current is not known.`)
  }

  for (const item of parts.filter((p) => p.device && isPart(p.device))) {
    // A terminal that only hands its supply on may stay free until something takes it there.
    const open = item.pins.filter((p) => isSupply(p) && !wires.some((w) => w.from.key === p.key) && (!isThrough(p) || wires.some((w) => through.get(sourceId(w.to))?.key === p.key)))
    if (open.length > 0) hints.push({ severity: 'info', text: `${item.label}: ${open.map((p) => p.label).join(' and ')} not connected.`, parts: [item.key] })
  }

  // The whole board against its input: what the regulators give, with what they lose.
  const { max_mV, max_mA, vreg_efficiency_pct: efficiency } = board.power.limits
  const drawn = nets.reduce((sum, n) => sum + (n.set_mV === undefined ? 0 : n.regulator ? (n.set_mV * n.mA) / (efficiency / 100) : n.mA * max_mV) / 1000, 0)
  const budget = (max_mV * max_mA) / 1000
  if (drawn > budget && !nets.some((n) => n.limit_mA !== undefined && n.mA > n.limit_mA)) {
    hints.push({ severity: activity === 'peak' ? 'warning' : 'error', text: `The board is overloaded: ${(drawn / 1000).toFixed(1)} W of ${(budget / 1000).toFixed(1)} W.`, parts: [BOARD_PART] })
  }
  const order = { error: 0, warning: 1, info: 2 }
  return { nets, hints: hints.sort((a, b) => order[a.severity] - order[b.severity]) }
}
