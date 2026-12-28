import type { ServiceCatalog, SupplyRange } from '@backend'
import type { DeviceInfo } from '../devices/devices'
import type { BoardPart, Step } from '../project/projectFile'
import { POWER_PD_KEY, powerPdValues, powerSettingsOf, powerValues } from '../settings/settings'
import { feedName, givesOf, offersOf, underLoad, USB_MV } from './feeds'
import type { ChargerOffer, Gives } from './feeds'
import type { FeedKind } from './projectWiring'
import { drawOf } from './loads'
import type { Activity } from './loads'
import { modelOf, overlap, rangeOf } from './voltage'
import { BOARD_PART, cablesOf, configOf, feedFits, handedOn, INPUT, intakeOf, isPart, isSupply, partKey } from './wiring'
import type { Cable, CanvasPart, CanvasPin, Wire, WiringContext } from './wiring'

/*
 * The supply of the parts, simulated in a simple way, pure: each source with the loads wired to it, what they draw by their models
 * while they rest, run or are at their worst, and the voltage that is left; then what the board and its loads take from the battery,
 * the supply or the charger that feeds them (feeds.ts). It is to find gross mistakes (a wrong voltage, a source that gives too little),
 * not to be exact: no wires, no ramps, no capacitors.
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
  /** The wires that carry it (their keys), a motor's through its driver too. */
  readonly wires: readonly string[]
  /** What the source is set to; undefined: not set, or the program sets it. */
  readonly set_mV: number | undefined
  /** What is left of it with these loads. */
  readonly mV: number | undefined
  /** It does not fall past its limit but switches off: a USB-C charger's over-current protection. */
  readonly off?: boolean
  readonly mA: number
  /** Whether every load says what it draws: else `mA` is the least. */
  readonly complete: boolean
  readonly limit_mA: number | undefined
  /** The current limit its start commands set, of a rail. */
  readonly own_mA?: number
  /** The limit is its share of what feeds the board, which the power manager holds it to. */
  readonly shared?: boolean
  /** The regulator of the board that gives it. */
  readonly regulator?: DeviceInfo
  /** The cable it comes in by, and of a battery how long it lasts like this, minutes. */
  readonly cable?: Cable
  readonly lasts_min?: number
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
  /** The supply it is about, where it is about one as a whole. */
  readonly net?: string
  readonly offer?: VoltageOffer
  /** The pin to wire (its key), where that is what is missing. */
  readonly pin?: string
}

export interface SupplyState {
  readonly nets: readonly SupplyNet[]
  readonly hints: readonly SupplyHint[]
}

const VREG = 'POWER_VREG'
const VOLTAGE = 'VOLTAGE'
const CURRENT = 'CURRENT'
const ENABLE = 'ENABLE'
const MUX = 'POWER_SUPPLY'
const SOURCE = 'SOURCE'
const USB_PD = 'POWER_USB_PD'
const REQUEST = 'SETTINGS'
/** `sys_power_pd_mode_e`: what the power manager asks a charger for. */
const PD_MODE = { highest: 1, set: 2 } as const

export const volts = (mV: number): string => `${Number((mV / 1000).toFixed(2))} V`
export const amps = (mA: number): string => (mA < 1000 ? `${Math.round(mA)} mA` : `${Number((mA / 1000).toFixed(2))} A`)

export const watts = (mW: number): string => `${Number((mW / 1000).toFixed(mW < 10_000 ? 1 : 0))} W`

/** Above this much of what a source can give there is little left. */
const NEAR_PCT = 80
/** How much of what it can give is taken from a source, percent, rounded up past its limit; without a known limit only that it is fine. */
export const loadOf = ({ mA, limit_mA }: Pick<SupplyNet, 'mA' | 'limit_mA'>): { readonly percent?: number; readonly state: 'fine' | 'near' | 'over' } => {
  if (limit_mA === undefined) return { state: 'fine' }
  // A rail the power manager has nothing left for.
  if (limit_mA < 1) return mA > 0 ? { percent: 100, state: 'over' } : { percent: 0, state: 'fine' }
  const share = (mA / limit_mA) * 100
  return share > 100 ? { percent: Math.ceil(share), state: 'over' } : { percent: Math.round(share), state: share >= NEAR_PCT ? 'near' : 'fine' }
}

/* ---- a load ---- */

/** What a part draws, mA, at the voltage it gets; undefined when neither its model, the user nor its descriptor says. */
export const currentOf = (part: BoardPart, item: CanvasPart, activity: Activity, mV?: number): number | undefined => {
  const device = item.device!
  const own = part.wiring?.models.find((m) => m.device === device.id)
  if (activity === 'run' && own?.run_mA !== undefined) return own.run_mA
  if (activity === 'peak' && own?.peak_mA !== undefined) return own.peak_mA
  const model = modelOf(part.wiring?.models ?? [], item)
  return model ? drawOf(model.load, activity, configOf(device), mV, own?.load_pct === undefined ? undefined : own.load_pct / 100) : device.type?.maxCurrentMa
}

/* ---- a source ---- */

const fieldOf = (catalog: ServiceCatalog, contract: string, command: string, field?: string) =>
  catalog.contracts.get(contract)?.commands.get(command)?.write?.args?.fields.find((f) => field === undefined || f.id === field)
const voltageField = (catalog: ServiceCatalog) => fieldOf(catalog, VREG, VOLTAGE)

const isStep = (step: Step, device: number, contract: string, command: string): step is Extract<Step, { kind: 'device' }> =>
  step.kind === 'device' && step.device === device && step.contract === contract && step.command === command
const isRegulatorStep = (step: Step, device: number, command: string) => isStep(step, device, VREG, command)

/** The number a device's start commands set a field to; undefined: they do not. */
const startValue = (catalog: ServiceCatalog, device: DeviceInfo | undefined, contract: string, command: string, id?: string): number | undefined => {
  const field = fieldOf(catalog, contract, command, id)
  const step = device && [...device.defaults].reverse().find((s) => isStep(s, device.id, contract, command))
  const value = field && step?.kind === 'device' ? Number(step.args?.[field.id]) : NaN
  return Number.isFinite(value) ? value * (field!.scale ?? 1) : undefined
}

/** The voltage a regulator's start commands set, mV. */
const startVoltage = (catalog: ServiceCatalog, regulator: DeviceInfo): number | undefined => {
  const mV = startValue(catalog, regulator, VREG, VOLTAGE)
  return mV === undefined ? undefined : Math.round(mV)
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

/** The voltage the project asks a USB-C charger for: by its power manager, else by the start commands of the board's PD chip; a board with none gets the first. */
const askedOf = (ctx: WiringContext, part: BoardPart): number => {
  const { catalog, board } = ctx
  const sink = ctx.devices.find((d) => d.id === board.power.usbPd)
  if (!sink) return USB_MV
  const settings = powerSettingsOf(part, board.power)
  const managed = settings.manager ? powerPdValues(catalog, part.settings, settings) : undefined
  if (managed) return managed.mode === PD_MODE.highest ? Infinity : managed.mode === PD_MODE.set ? Number(managed.voltage_mV ?? 0) * 1000 : USB_MV
  return startValue(catalog, sink, USB_PD, REQUEST, 'voltage_mV') ?? startVoltage(catalog, sink) ?? USB_MV
}

/** A regulator's start commands with its current limit set, before its output goes on; 0: none of its own. */
export const withLimit = (steps: readonly Step[], regulator: number, mA: number): Step[] => [
  ...(mA > 0 ? [{ kind: 'device', device: regulator, contract: VREG, command: CURRENT, args: { current_mA: mA / 1000 } } as const] : []),
  ...steps.filter((s) => !isStep(s, regulator, VREG, CURRENT)),
]

/** The settings of a project that runs the power manager, with this asked of the charger. Their values are in volts, as the forms have them. */
export const withAskedOfManager = (part: BoardPart, { mV }: ChargerOffer): BoardPart =>
  ({ ...part, settings: { ...part.settings, values: { ...part.settings.values, [POWER_PD_KEY]: { ...part.settings.values[POWER_PD_KEY], mode: PD_MODE.set, voltage_mV: mV / 1000 } } } })

/** The start commands of the board's PD chip with this asked of the charger, in place of what they asked before. */
export const withAskedOfChip = (steps: readonly Step[], sink: number, { mV, mA }: ChargerOffer): Step[] => [
  ...steps.filter((s) => !isStep(s, sink, USB_PD, REQUEST) && !isStep(s, sink, VREG, VOLTAGE)),
  { kind: 'device', device: sink, contract: USB_PD, command: REQUEST, args: { voltage_mV: mV / 1000, current_mA: mA / 1000 } },
]

/** `sys_power_budget_mode_e`: whether the power manager holds the rails within what the source gives. */
const BUDGET_MODE = { off: 0, margin: 2 } as const

/** What a rail's regulator is held to, mA: it does not switch off there, it lowers its voltage. */
interface RailLimit {
  readonly mA: number
  /** The power manager's share of what the source gives, not a limit the project set. */
  readonly shared: boolean
}

/**
 * The current limits of the board's rails, by rail, as the firmware gives them (pwrm_budget.c): the one its start commands set, else,
 * where the project runs the power manager, an equal share of what the source gives after the board itself and the rails with a limit
 * of their own.
 */
const railLimits = (ctx: WiringContext, part: BoardPart, input: Gives | undefined, kind: FeedKind | undefined): ReadonlyMap<string, RailLimit> => {
  const { catalog, board } = ctx
  const { limits } = board.power
  const rails = board.power.rails.flatMap(({ id, regulator: at }) => {
    const regulator = ctx.devices.find((d) => d.id === at)
    const mV = regulator && startVoltage(catalog, regulator)
    return regulator && mV ? [{ id, mV, own_mA: startValue(catalog, regulator, VREG, CURRENT) ?? 0 }] : []
  })
  const held = new Map(rails.filter((r) => r.own_mA > 0).map((r): [string, RailLimit] => [r.id, { mA: r.own_mA, shared: false }]))
  const settings = powerSettingsOf(part, board.power)
  const config = settings.manager ? powerValues(catalog, part.settings, settings, 'POWER_MANAGER.CONFIG') : undefined
  if (!config || !input || Number(config.mode) === BUDGET_MODE.off) return held
  // What the manager takes the source to give: of a charger the offer it asked for, of a supply what the project says of it.
  const asks = Number(powerPdValues(catalog, part.settings, settings)?.mode ?? 0) !== 0
  const told_mA = Number(powerValues(catalog, part.settings, settings, 'POWER_MANAGER.PSU')?.max_mA ?? 0) * 1000
  const source_mA = kind === 'usb' ? (asks ? input.limit_mA : limits.unknown_source_mA) : kind === 'supply' && told_mA > 0 ? told_mA : limits.max_mA
  const margin = Number(config.mode) === BUDGET_MODE.margin ? 1 + Number(config.soft_margin_pct ?? 0) / 100 : 1
  const share = limits.vreg_efficiency_pct / 100
  const fixed_mW = rails.reduce((sum, r) => sum + (r.mV * r.own_mA) / 1000 / share, 0)
  const autos = rails.filter((r) => r.own_mA === 0)
  const each_mW = Math.max(0, (Math.min(input.mV, limits.max_mV) * Math.min(source_mA, limits.max_mA) * margin) / 1000 - limits.reserve_mW - fixed_mW) / autos.length
  for (const r of autos) held.set(r.id, { mA: Math.min(limits.max_mA, (each_mW * share * 1000) / r.mV), shared: true })
  return held
}

const sourceId = ({ role }: CanvasPin): string | undefined => (role.kind === 'source' ? role.supply : undefined)

/** What a device needs of the supply and is wired to nothing yet, in the order of its pins. A terminal that only hands its supply on may stay free until something takes it there. */
export const openPins = (item: CanvasPart, wires: readonly Wire[], cables: readonly Cable[]): CanvasPin[] => item.pins.filter((p) => {
  if (!isSupply(p) || wires.some((w) => w.from.key === p.key) || cables.some((c) => c.pin.key === p.key)) return false
  const supply = handedOn(item, p)
  return supply === undefined || wires.some((w) => sourceId(w.to) === supply)
})

export const supplyOf = (ctx: WiringContext, part: BoardPart, parts: readonly CanvasPart[], wires: readonly Wire[], activity: Activity): SupplyState => {
  const { catalog, board, hardware } = ctx
  const { limits } = board.power
  const hints: SupplyHint[] = []
  const boardItem = parts.find((p) => p.key === BOARD_PART)
  const fixed = boardItem?.def.supplies ?? {}
  const railOf = (id: string) => board.power.rails.find((r) => r.id === id)
  const deviceOf = (id: number | undefined) => ctx.devices.find((d) => d.id === id)
  const itemOf = (key: string) => parts.find((p) => p.key === key)!

  /* What comes in from outside. Of two on the board the USB one feeds it, where it has a switch between them (its schematic: USB before the other input). */
  const cables = cablesOf(parts, ctx.feeds)
  const inlets = cables.filter((c) => c.pin.part === BOARD_PART).sort((a, b) => Number(b.feed.kind === 'usb') - Number(a.feed.kind === 'usb'))
  const [main] = inlets
  const asked = askedOf(ctx, part)
  const gives = new Map(cables.map((c): readonly [string, Gives] => [c.key, givesOf(c.feed, c.pin.part === BOARD_PART ? asked : undefined)]))
  const input = main && gives.get(main.key)
  /** Whether a supply of the board is what the board itself is fed by. */
  const isInput = (id: string): boolean => id === INPUT || fixed[id] === limits.max_mV
  const setOf = (id: string): number | undefined => {
    const regulator = deviceOf(railOf(id)?.regulator)
    return regulator ? startVoltage(catalog, regulator) : gives.get(id)?.mV ?? (isInput(id) ? input?.mV : undefined) ?? fixed[id]
  }

  /** The terminals that hand their supply on, by the supply others take there. */
  const through = new Map(parts.flatMap((item) => item.pins.flatMap((pin) => { const id = handedOn(item, pin); return id === undefined ? [] : [[id, pin] as const] })))
  const isThrough = (pin: CanvasPin): boolean => [...through.values()].some((p) => p.key === pin.key)
  const cableOn = (pin: CanvasPin | undefined) => cables.find((c) => c.pin.key === pin?.key)

  /** The supply a wire's end is of: what a device hands on is of the one its own terminal is wired to. Undefined: of none yet. */
  const supplyAt = ({ role }: CanvasPin, seen: readonly string[] = []): string | undefined => {
    if (role.kind !== 'source') return undefined
    const terminal = through.get(role.supply)
    if (!terminal) return role.supply
    const feed = wires.find((w) => w.from.key === terminal.key)
    return cableOn(terminal)?.key ?? (feed && !seen.includes(role.supply) ? supplyAt(feed.to, [...seen, role.supply]) : undefined)
  }
  /** What a motor driver is fed from: what its mux is set to at the start, the board's input until something says. */
  const bridgeSupply = (bridge: number): { readonly id: string; readonly chosen: boolean } => {
    const mux = hardware?.muxes.find((m) => m.target === bridge)
    const source = mux && startValue(catalog, deviceOf(mux.device), MUX, SOURCE)
    const byProgram = part.program.blocks.some((b) => b.device === mux?.device)
    return { id: (source && mux.sources[source - 1]) || INPUT, chosen: !mux || Boolean(source) || byProgram }
  }

  const groups = new Map<string, NetLoad[]>(cables.map((c) => [c.key, []]))
  const join = (id: string, load: NetLoad) => groups.set(id, [...(groups.get(id) ?? []), load])
  const carriers = new Map<string, string[]>()
  const carry = (id: string, wire: Wire) => carriers.set(id, [...(carriers.get(id) ?? []), wire.key])
  /** What the motors take from the board's input itself, mA. */
  let motors = 0
  const take = (pin: CanvasPin, supply: string) => {
    const item = itemOf(pin.part)
    // What only goes through a device is drawn by the devices behind it.
    if (!isThrough(pin)) join(supply, { device: item.device!, mA: currentOf(part, item, activity, setOf(supply)), range: rangeOf(ctx.models, item, pin) })
  }
  for (const cable of cables) if (cable.pin.part !== BOARD_PART) take(cable.pin, cable.key)
  for (const wire of wires) {
    const supply = supplyAt(wire.to)
    if (supply !== undefined) { take(wire.from, supply); carry(supply, wire) }
    if (wire.to.role.kind === 'output') {
      const { device } = wire.to.role
      carry(`bridge:${device}`, wire)
      const { id } = bridgeSupply(device)
      if (railOf(id)) carry(id, wire)
    }
    // A motor draws through its driver: one load, whichever of its wires is asked.
    if (wire.to.role.kind === 'output' && wire.from.role.kind === 'motor' && wire.from.role.end === 0) {
      const item = itemOf(wire.from.part)
      const { id, chosen } = bridgeSupply(wire.to.role.device)
      const load: NetLoad = { device: item.device!, mA: currentOf(part, item, activity, setOf(id)), range: undefined }
      join(`bridge:${wire.to.role.device}`, load)
      if (railOf(id)) join(id, load)
      else motors += load.mA ?? 0
      const driver = deviceOf(wire.to.role.device)
      const text = `${driver?.name} has no source chosen: its motors stand still.`
      if (!chosen && !hints.some((h) => h.text === text)) hints.push({ severity: 'info', text, parts: [item.key] })
    }
  }

  const held = railLimits(ctx, part, input, main?.feed.kind)
  const nets = [...groups].filter(([id]) => !gives.has(id)).map(([id, loads]): SupplyNet => {
    const known = loads.filter((l) => l.mA !== undefined)
    const mA = known.reduce((sum, l) => sum + l.mA!, 0)
    const rail = railOf(id)
    const bridge = id.startsWith('bridge:') ? Number(id.slice(7)) : undefined
    const source = bridge === undefined ? deviceOf(rail?.regulator) : deviceOf(bridge)
    // A supply that is the board's input itself gives what comes in; what makes a lower one is not described.
    const hold = held.get(id)
    const most = source?.type?.maxCurrentMa ?? (isInput(id) ? Math.min(limits.max_mA, input?.limit_mA ?? Infinity) : undefined)
    const limit = hold && hold.mA < (most ?? Infinity) ? hold.mA : most
    const set = setOf(bridge === undefined ? id : bridgeSupply(bridge).id)
    const sags = bridge === undefined && set !== undefined && limit !== undefined && mA > limit
    return {
      id, name: rail?.name ?? (bridge === undefined ? (id === INPUT ? 'Input' : id) : source?.name ?? id), loads, wires: carriers.get(id) ?? [], set_mV: set, mV: set === undefined ? undefined : sags ? Math.round((set * limit) / mA) : set, mA,
      complete: known.length === loads.length, limit_mA: limit, ...(rail && source ? { regulator: source } : {}), ...(hold && !hold.shared ? { own_mA: hold.mA } : {}), ...(hold?.shared && limit === hold.mA ? { shared: true } : {}),
    }
  })

  /* The board against its input: what the regulators give with what they lose, what goes on as it comes in, and the board itself. */
  const at_mV = input?.mV ?? limits.max_mV
  /** The voltage a switching converter makes a supply at: it takes the same power from the input, and what it loses. Undefined: its current is the input's. */
  const madeAt = (n: SupplyNet): number | undefined => (n.regulator ? n.set_mV ?? 0 : boardItem?.def.converted[n.id])
  const taken_mW = (n: SupplyNet): number => {
    const mV = madeAt(n)
    if (mV === undefined) return (n.mA * at_mV) / 1000
    // A rail at its limit gives no more current, at the voltage it fell to: what is over it never comes to the input.
    const [out_mV, mA] = n.regulator && n.limit_mA !== undefined && n.mA > n.limit_mA ? [n.mV ?? 0, n.limit_mA] : [mV, n.mA]
    return (out_mV * mA) / (limits.vreg_efficiency_pct * 10)
  }
  const board_mW = nets.reduce((sum, n) => sum + (n.id.startsWith('bridge:') ? 0 : taken_mW(n)), (motors * at_mV) / 1000)
  const feeding = cables.map((cable): SupplyNet => {
    const { mV, mohm, limit_mA, mAh } = gives.get(cable.key)!
    const loads = groups.get(cable.key)!
    const direct = (loads.reduce((sum, l) => sum + (l.mA ?? 0), 0) * mV) / 1000
    const load = underLoad({ mV, mohm, limit_mA }, cable === main ? board_mW + limits.reserve_mW : direct)
    // Rails held to all that is left bring it to its very limit, not past it by a rounding.
    const under = Math.abs(load.mA - limit_mA) < 2 ? { ...load, mA: limit_mA } : load
    const off = cable.feed.kind === 'usb' && under.mA > limit_mA
    const sags = under.mA > limit_mA && mohm === 0
    return {
      id: cable.key, name: feedName(cable.feed), loads, wires: carriers.get(cable.key) ?? [], set_mV: mV, ...(off ? { off } : {}), mV: off ? 0 : Math.round(sags ? (mV * limit_mA) / under.mA : under.mV), mA: under.mA, complete: loads.every((l) => l.mA !== undefined), limit_mA, cable,
      ...(mAh !== undefined && under.mA > 0 ? { lasts_min: (mAh / under.mA) * 60 } : {}),
    }
  })

  const on = (net: SupplyNet): string => (net.cable?.pin.part === BOARD_PART ? BOARD_PART : '')
  for (const net of [...feeding, ...nets]) {
    const devices = net.loads.map((l) => l.device)
    const keys = [...(on(net) ? [BOARD_PART] : []), ...devices.map((d) => partKey(d.id))]
    const say = (severity: SupplyHint['severity'], text: string, offer?: VoltageOffer) => hints.push({ severity, text, parts: keys, net: net.id, ...(offer ? { offer } : {}) })
    const range = overlap(net.loads.map((l) => l.range))
    if (range === 'none') say('error', `${net.name}: ${names(devices)} need different voltages.`)
    else if (range) {
      const { regulator } = net
      const able = hardware?.rails.find((r) => r.id === net.id)
      const least = Math.max(range.min, able?.min_mV ?? 0)
      const most = Math.min(range.max, able?.max_mV ?? Infinity)
      const wanted = Math.min(most, Math.max(least, range.nominal ?? least))
      const offer = regulator && least <= most ? { regulator, net: net.name, mV: wanted, range } : undefined
      const byProgram = regulator !== undefined && part.program.blocks.some((b) => b.device === regulator.id)
      if (net.set_mV === undefined) {
        if (regulator && !byProgram) say('warning', `${net.name} has no voltage set: ${names(devices)} ${devices.length > 1 ? 'need' : 'needs'} ${span(range)}.`, offer)
      } else if (net.set_mV > range.max) say('error', `${net.name} gives ${volts(net.set_mV)}: too much for ${names(net.loads.filter((l) => l.range && l.range.max < net.set_mV!).map((l) => l.device))} (${volts(range.max)}).`, offer)
      else if (net.set_mV < range.min) say('error', `${net.name} gives ${volts(net.set_mV)}: too little for ${names(net.loads.filter((l) => l.range && l.range.min > net.set_mV!).map((l) => l.device))} (${volts(range.min)}).`, offer)
    }
    if (net.limit_mA !== undefined && net.mA > net.limit_mA) {
      const more = board.power.usbPd !== undefined && net.cable && net.cable === main && net.cable.feed.kind === 'usb' && offersOf(net.cable.feed, limits.max_mV).some((o) => o.mV > net.set_mV!) ? ` The board asks the charger for only ${volts(net.set_mV!)}: choose more below.` : net.shared ? ' The power manager holds it to its share of what feeds the board.' : ''
      say(activity === 'peak' ? 'warning' : 'error', `${net.name} is overloaded: ${amps(net.mA)} of ${amps(net.limit_mA)}${net.off ? ', its protection (OCP) switches it off' : net.mV !== undefined && net.mV < (net.set_mV ?? 0) ? `, it falls to about ${volts(net.mV)}` : ''}.${more}`)
    }
    // What feeds the board itself, against what its inlet takes.
    const takes = on(net) ? intakeOf(net.cable!.pin)?.mV : undefined
    if (takes && net.set_mV! > takes.max) say('error', `${net.name} gives ${volts(net.set_mV!)}: too much for the board (${volts(takes.max)}).`)
    // One that falls by its load says so already.
    else if (takes && net.mV! < takes.min && !(net.limit_mA !== undefined && net.mA > net.limit_mA && net.set_mV! >= takes.min)) say('error', `${net.name} gives ${volts(net.mV!)}: too little for the board (${volts(takes.min)}).`)
    const silent = net.loads.filter((l) => l.mA === undefined).map((l) => l.device)
    if (silent.length > 0) hints.push({ severity: 'info', text: `${names(silent)}: the current is not known.`, parts: silent.map((d) => partKey(d.id)) })
  }
  if (main?.feed.kind === 'usb' && Number.isFinite(asked) && asked > input!.mV) hints.push({ severity: 'warning', text: `The charger has no ${volts(asked)}: it gives ${volts(input!.mV)}.`, parts: [BOARD_PART], net: main.key })
  if (inlets.length > 1 && !board.power.sourcePins) hints.push({ severity: 'error', text: 'Feed this board from one side only: nothing on it keeps two apart.', parts: [BOARD_PART] })
  const free = boardItem?.pins.find((p) => feedFits(p, 'supply') || feedFits(p, 'usb'))
  if (!main && free && nets.length > 0) hints.push({ severity: 'info', text: 'Nothing feeds the board yet.', parts: [BOARD_PART], pin: free.key })

  for (const item of parts.filter((p) => p.device && isPart(p.device))) {
    const open = openPins(item, wires, cables)
    // One with a supply of its own needs the board's ground too, or its signal has nothing to be measured against.
    const apart = cables.some((c) => c.ground?.key === open[0]?.key)
    if (open.length > 0) hints.push({ severity: apart ? 'warning' : 'info', text: apart ? `${item.label}: join its ground with the board's.` : `${item.label}: ${open.map((p) => p.label).join(' and ')} not connected.`, parts: [item.key], pin: open[0]!.key })
  }

  const taken = (board_mW * 1000) / at_mV
  if (taken > limits.max_mA && ![...feeding, ...nets].some((n) => n.limit_mA !== undefined && n.mA > n.limit_mA)) {
    hints.push({ severity: activity === 'peak' ? 'warning' : 'error', text: `The board is overloaded: ${amps(taken)} of ${amps(limits.max_mA)}.`, parts: [BOARD_PART], ...(main ? { net: main.key } : {}) })
  }
  const order = { error: 0, warning: 1, info: 2 }
  return { nets: [...feeding, ...nets], hints: hints.sort((a, b) => order[a.severity] - order[b.severity]) }
}
