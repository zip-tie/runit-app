import { getRuntimeBundle, onRuntimeBundleChange } from '@backend'
import { markupProblemOf, SVG_ATTRIBUTES, SVG_TAGS } from '@ui/markup'
import type { LoadModel, MotionPoint } from './loads'
import { PCB_COLOURS, PIECES, pieceSvg, plateSvg } from './pieces'
import type { PcbColour, PieceOptions } from './pieces'

/*
 * The parts of the device canvas, each a JSON file (`parts/README.md` says how to add one): a board's in `parts/`, a device type's next to
 * its driver, in the firmware or in its package, from where the bundle brings it. A part is data,
 * never code: the board or the device type it draws, its size in mm, its drawing, where its pins are and the models it comes in.
 * Which pins there are, what each does and what limits it has are the descriptors' (wiring.ts); a part only gives them a place. A
 * file that is not one is refused with why.
 */

const KIND = 'device-part'

export type ConnectorShape = 'header' | 'pad' | 'tab' | 'screw' | 'terminal' | 'lead' | 'usb_c' | 'usb_micro' | 'xt60'
export type PinSide = 'left' | 'right' | 'top' | 'bottom'
const SHAPES: readonly string[] = ['header', 'pad', 'tab', 'screw', 'terminal', 'lead', 'usb_c', 'usb_micro', 'xt60'] satisfies ConnectorShape[]
const SIDES: readonly string[] = ['left', 'right', 'top', 'bottom'] satisfies PinSide[]

/** A row of pins: the first at `x`, `y` (mm, from the part's corner), each next one `dx`, `dy` on. Wires leave it to its `side`. */
export interface PartConnector {
  readonly id: string
  readonly label?: string
  readonly shape: ConnectorShape
  readonly side: PinSide
  readonly x: number
  readonly y: number
  readonly dx: number
  readonly dy: number
  /**
   * What each pin is. Of a board: `gpio.17`, a pin of a connector its descriptor names (`pwm0.SIG`), one of `supplies`, `GND`, `input`
   * (what feeds the board, handed on), `usb` (a USB socket that feeds a board whose descriptor names no inlets), `nc.EN` (no use for a wire). Of a device: a config field that takes a pin (`pwm_pin`, `in_pin[0]`), a line of a bus or a bridge a field names
   * (`i2c_bus.sda`, `bridge.out0`), a pin of its own (`pin.3`), a supply terminal (`power.VCC`), and what it hands on from one of them to
   * other devices (`through.V+`, `through.GND`). After an `=` how the part has it printed, where that is not its name (`gpio.17=17`).
   */
  readonly pins: readonly string[]
}

/** A piece drawn as many times as a config field says (the LEDs of a strip), at least `row` of them side by side. */
export interface PartRepeat {
  readonly field: string
  readonly width: number
  readonly row: number
  readonly svg: string
}

/** A common part of this kind: the voltages it takes, what it draws (loads.ts), and where these figures are from. */
export interface PartModel {
  readonly id: string
  readonly label: string
  readonly mV?: { readonly min: number; readonly max: number }
  readonly load: LoadModel
  readonly source: readonly string[]
  /** Which of the part's `looks` it has; absent: the part's own. */
  readonly look?: string
}

/** How a part looks: a model that is another thing to look at has its own, with the same pins at other places. */
export interface PartLook {
  readonly size: { readonly w: number; readonly h: number }
  readonly svg: string
  readonly connectors: readonly PartConnector[]
}

/** What moves in its drawing: a read of the device type's own, and the config fields with the values at both ends of the way. */
export interface PartLive {
  readonly command: string
  readonly from: string
  readonly to: string
}

export interface PartDef extends PartLook {
  readonly id: string
  readonly label: string
  /** The board kind it draws, or the device type. */
  readonly board?: string
  readonly device?: string
  readonly looks: ReadonlyMap<string, PartLook>
  readonly repeat?: PartRepeat
  readonly live?: PartLive
  readonly models: readonly PartModel[]
  /** A board's own supplies, by the name printed at their pins, mV. */
  readonly supplies: Readonly<Record<string, number>>
  /** Those a switching converter makes from the board's input, with its output voltage, mV: a diode may follow it. The others take their current from the input as it is. */
  readonly converted: Readonly<Record<string, number>>
  /** The settings its device type leaves optional that this module does not work without. */
  readonly needs: readonly string[]
}

export type ReadPart = { readonly ok: true; readonly part: PartDef } | { readonly ok: false; readonly error: string }

/*
 * A drawing is a list, the first at the bottom: a string is markup, an object a piece every part shares (pieces.ts) at its places.
 * Beside plain shapes the markup may have `data-turn="x y from to"`: the element turns round x, y with what the part reads live, from one
 * angle to the other, half way while nothing is read; and `class="part-lamp"`: a light, in the order of a strip's.
 */
const ALLOWED = { tags: new Set<string>(SVG_TAGS.filter((t) => t !== 'svg' && t !== 'text')), attributes: new Set<string>([...SVG_ATTRIBUTES, 'data-turn']) }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isLength = (value: unknown): value is number => isNumber(value) && value > 0
const isCurrent = (value: unknown): value is number => isNumber(value) && value >= 0
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1

const isConnector = (c: unknown): c is PartConnector => isObject(c) && isText(c.id) && (c.label === undefined || isText(c.label))
  && SHAPES.includes(c.shape as string) && SIDES.includes(c.side as string) && [c.x, c.y, c.dx, c.dy].every(isNumber)
  && Array.isArray(c.pins) && c.pins.length > 0 && c.pins.every(isText) && (c.pins.length === 1 || c.dx !== 0 || c.dy !== 0)

const isPoint = (p: unknown): p is MotionPoint => isObject(p) && isLength(p.mV) && isCurrent(p.free_mA) && isLength(p.stall_mA) && p.free_mA <= p.stall_mA
const isLoad = (l: unknown): l is LoadModel => isObject(l) && (
  ((l.kind === 'motor' || l.kind === 'servo') && Array.isArray(l.points) && l.points.length > 0 && l.points.every(isPoint) && [l.run_mA, l.rest_mA].every((mA) => mA === undefined || isCurrent(mA)))
  || (l.kind === 'leds' && isText(l.per) && isText(l.pct) && isCurrent(l.dark_mA) && Array.isArray(l.channel_mA) && l.channel_mA.length > 0 && l.channel_mA.every(isCurrent))
  || (l.kind === 'steady' && isCurrent(l.mA)))
const isModel = (m: unknown): m is PartModel => isObject(m) && isText(m.id) && isText(m.label) && isLoad(m.load)
  && (m.mV === undefined || (isObject(m.mV) && isLength(m.mV.min) && isLength(m.mV.max) && m.mV.min <= m.mV.max))
  && (m.look === undefined || isText(m.look)) && Array.isArray(m.source) && m.source.length > 0 && m.source.every((s) => isText(s) && s.startsWith('https://'))

type Read<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string }
const no = (error: string) => ({ ok: false, error }) as const

const TEXT = /^[^<>&"]{1,40}$/
const OPTIONS: Readonly<Record<keyof PieceOptions, (value: unknown) => boolean>> = {
  w: isLength, h: isLength, legs: isCount, quad: (v) => typeof v === 'boolean', text: (v) => typeof v === 'string' && TEXT.test(v), of: (v) => typeof v === 'string' && /^[a-z]+$/.test(v),
}
const isSpot = (at: unknown): at is number[] => Array.isArray(at) && (at.length === 2 || at.length === 3) && at.every(isNumber)

const readDrawing = (what: string, drawing: unknown): Read<string> => {
  if (!Array.isArray(drawing) || drawing.length === 0) return no(`it needs its ${what}`)
  let svg = ''
  for (const item of drawing) {
    if (typeof item === 'string') {
      const problem = markupProblemOf(what, item, ALLOWED)
      if (problem) return no(problem)
      svg += item
      continue
    }
    if (!isObject(item) || !isText(item.is) || !Object.hasOwn(PIECES, item.is)) return no(`its ${what} has a piece the app does not know: ${isObject(item) ? String(item.is) : String(item)}`)
    const { is, at, ...options } = item
    const wrong = Object.entries(options).find(([key, value]) => !Object.hasOwn(OPTIONS, key) || !OPTIONS[key as keyof PieceOptions](value))
    if (wrong || !Array.isArray(at) || at.length === 0 || !at.every(isSpot)) return no(`its ${what} has a ${is} whose ${wrong ? wrong[0] : 'places'} is not readable`)
    svg += pieceSvg(is, at, options)
  }
  return { ok: true, value: svg }
}

const twice = (ids: readonly string[]): string | undefined => ids.find((id, i) => ids.indexOf(id) !== i)
const pinsOf = (connectors: readonly PartConnector[]): string => connectors.map((c) => `${c.id}:${c.pins.join()}`).join(' ')

const readLook = ({ size, pcb, drawing, connectors }: Record<string, unknown>): Read<PartLook> => {
  if (!isObject(size) || !isLength(size.w) || !isLength(size.h)) return no('its size is not readable')
  if (pcb !== undefined && !(PCB_COLOURS as readonly unknown[]).includes(pcb)) return no(`no board is ${String(pcb)}`)
  if (!Array.isArray(connectors) || !connectors.every(isConnector)) return no('its connectors are not readable')
  const double = twice(connectors.map((c) => c.id))
  if (double) return no(`two of its connectors are called ${double}`)
  const read = readDrawing('drawing', drawing)
  if (!read.ok) return read
  const { w, h } = size
  return { ok: true, value: { size: { w, h }, svg: (pcb ? plateSvg(pcb as PcbColour, w, h) : '') + read.value, connectors } }
}

const readRepeat = (raw: unknown): Read<PartRepeat | undefined> => {
  if (raw === undefined) return { ok: true, value: undefined }
  if (!isObject(raw) || !isText(raw.field) || !isLength(raw.width) || !isCount(raw.row)) return no('its repeated piece is not readable')
  const { field, width, row } = raw
  const read = readDrawing('repeated piece', raw.drawing)
  return read.ok ? { ok: true, value: { field, width, row, svg: read.value } } : read
}

/** A part file as a part, or why it is none. */
export const readPart = (json: unknown): ReadPart => {
  if (!isObject(json) || json.kind !== KIND || json.schemaVersion !== 1) return no('it is not a device part')
  const { id, label, board, device, repeat: repeated, live, looks = {}, models = [], supplies = {}, converted = {}, needs = [] } = json
  if (!isText(id) || !isText(label)) return no('it needs an id and a label')
  if (isText(board) === isText(device)) return no('it draws either a board or a device type')
  if (live !== undefined && !(isObject(live) && [live.command, live.from, live.to].every(isText))) return no('what it reads live is not readable')
  if (!isObject(supplies) || !Object.values(supplies).every(isLength)) return no('its supplies are not readable')
  if (!isObject(converted) || !Object.entries(converted).every(([id, mV]) => id in supplies && isLength(mV))) return no('its converted supplies are not readable')
  if (!Array.isArray(needs) || !needs.every(isText)) return no('what it needs is not readable')
  const own = readLook(json)
  if (!own.ok) return own
  const repeat = readRepeat(repeated)
  if (!repeat.ok) return repeat
  if (!isObject(looks)) return no('its looks are not readable')
  const read = new Map<string, PartLook>()
  for (const [name, raw] of Object.entries(looks)) {
    const look = isObject(raw) ? readLook(raw) : no('it is not one')
    if (!look.ok) return no(`its look ${name}: ${look.error}`)
    // A wire of the project names a pin by its place in its connector, whatever model the device is.
    if (pinsOf(look.value.connectors) !== pinsOf(own.value.connectors)) return no(`its look ${name} has other pins than the part`)
    read.set(name, look.value)
  }
  if (!Array.isArray(models) || !models.every(isModel)) return no('its models are not readable')
  const double = twice(models.map((m) => m.id))
  if (double) return no(`two of its models are called ${double}`)
  const blind = models.find((m) => m.look !== undefined && !read.has(m.look))
  if (blind) return no(`its model ${blind.id} has a look it does not have`)
  return {
    ok: true,
    part: {
      id, label, ...(isText(board) ? { board } : {}), ...(isText(device) ? { device } : {}), ...own.value, looks: read, ...(repeat.value ? { repeat: repeat.value } : {}), ...(live ? { live: live as unknown as PartLive } : {}),
      models, supplies: supplies as Record<string, number>, converted: converted as Record<string, number>, needs,
    },
  }
}

/** The model of a part a device is; the usual one, its first, until the user says which. */
export const modelIn = (part: PartDef, id: string | undefined): PartModel | undefined => part.models.find((m) => m.id === id) ?? part.models[0]

/** The part as this model of it looks. */
export const looksAs = (part: PartDef, model: PartModel | undefined): PartDef => {
  const look = part.looks.get(model?.look ?? '')
  return look ? { ...part, ...look } : part
}

export interface PartLibrary {
  readonly boards: ReadonlyMap<string, PartDef>
  readonly devices: ReadonlyMap<string, PartDef>
  /** The files that are no parts, each with why. */
  readonly problems: readonly string[]
}

/** The library of these files; a later one for the same board or device type takes the place of an earlier. */
export const partLibrary = (files: readonly { readonly source: string; readonly json: unknown }[]): PartLibrary => {
  const boards = new Map<string, PartDef>()
  const devices = new Map<string, PartDef>()
  const problems: string[] = []
  for (const { source, json } of files) {
    const read = readPart(json)
    if (!read.ok) problems.push(`${source}: ${read.error}.`)
    else if (read.part.board !== undefined) boards.set(read.part.board, read.part)
    else devices.set(read.part.device!, read.part)
  }
  return { boards, devices, problems }
}

const BOARDS = import.meta.glob<unknown>('./parts/part_*.json', { eager: true, import: 'default' })

/** Every part there is: the boards' of the app, the device types' of the bundle. */
export const bundledPartFiles = (): readonly { readonly source: string; readonly json: unknown }[] =>
  [...Object.entries(BOARDS).map(([source, json]) => ({ source, json })), ...getRuntimeBundle().parts]

let bundled: PartLibrary | undefined
onRuntimeBundleChange(() => { bundled = undefined })
export const bundledParts = (): PartLibrary => (bundled ??= partLibrary(bundledPartFiles()))

/** How much wider than tall a long strip lies. */
const LYING = 2

/** The size of a part drawn for this config: a strip grows with its LEDs, row by row, its rows longer the more there are. */
export const partSize = (part: PartDef, config: Readonly<Record<string, unknown>>): { readonly w: number; readonly h: number; readonly pieces: number; readonly row: number } => {
  const { repeat, size } = part
  const count = repeat ? Number(config[repeat.field] ?? 1) : 0
  if (!repeat || !Number.isFinite(count) || count < 1) return { ...size, pieces: 0, row: 0 }
  const pieces = Math.floor(count)
  const row = Math.max(repeat.row, Math.ceil(Math.sqrt((LYING * pieces * size.h) / repeat.width)))
  return { w: size.w + Math.min(pieces, row) * repeat.width, h: size.h * Math.ceil(pieces / row), pieces, row }
}
