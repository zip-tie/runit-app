import type { ScreenSource } from '../screens/screenBindings'
import { placeOf } from './remoteApi'
import type { ChannelKind, PropValue, WidgetChannel, WidgetDef } from './widgetLibrary'

/*
 * The remote's panel as the project keeps it, pure: widgets on a grid of cells (COLUMNS wide, as many rows as they need), each
 * with its type (widgetLibrary.ts), place, props, what its channels are bound to and which keys and gamepad inputs move them. No
 * two widgets cover each other: a place that is taken is refused.
 */

export const COLUMNS = 24
/** The rows the panel shows at least. */
export const MIN_ROWS = 12

/** What a channel reads and writes, and the value at each of its ends (0 and 1 of its place). */
export interface ChannelBinding {
  readonly source: ScreenSource
  readonly from: number
  readonly to: number
  /** A control's values are this far apart; absent: as its range asks for (`stepOf`). */
  readonly step?: number
  /** A control's default: where it goes when the drive begins and, sprung, when it is let go; absent: it begins where the board has it, and its rest is as usual (`restOf`). */
  readonly rest?: number
}

/** A gamepad's input: an axis (-1 to 1) or a button (0 to 1), by its number. */
export interface PadInput {
  readonly kind: 'axis' | 'button'
  readonly index: number
  readonly invert?: boolean
}

/** How a control answers to the gamepad and the keys; what is absent is as usual (drive.ts). */
export interface ChannelTune {
  /** A stick this near its middle is in it, 0 to 1. */
  readonly deadZone?: number
  /** 0: straight; 1: the finest near the middle, the ends still reached. */
  readonly expo?: number
  /** From one end to the other of a control that stays, ms. */
  readonly travelMs?: number
}

/** What moves a control besides the pointer: keys (`KeyboardEvent.code`) and a gamepad's inputs, one each way; a flag has no `minus`, `padMinus` and `tune`. */
export interface ChannelInput {
  readonly plus?: string
  readonly minus?: string
  readonly pad?: PadInput
  readonly padMinus?: PadInput
  readonly tune?: ChannelTune
}

export interface Place { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

export interface RemoteWidget extends Place {
  readonly id: number
  /** The widget's id in the library; one the library does not have stays in the project. */
  readonly type: string
  readonly props: Readonly<Record<string, PropValue>>
  readonly bind: Readonly<Record<string, ChannelBinding>>
  readonly input: Readonly<Record<string, ChannelInput>>
}

export interface RemotePanel {
  readonly widgets: readonly RemoteWidget[]
  /** False: the board goes on when the app falls silent while the user drives. Absent: it goes to its safe state. */
  readonly stopOnLoss?: false
  /** What stops the board while the user drives (Safe stop), as a flag's input. */
  readonly stop?: ChannelInput
}

export const EMPTY_PANEL: RemotePanel = { widgets: [] }

/** What a control may be tuned to (`ChannelTune`): a dead zone past this leaves too little of the stick. */
export const DEAD_ZONE_MAX = 0.9
export const TRAVEL_MS = { min: 50, max: 60_000 }

/** The values at a channel's ends when it is bound. */
export const usualRange = (kind: ChannelKind): { readonly from: number; readonly to: number } =>
  kind === 'axis' ? { from: -100, to: 100 } : kind === 'flag' ? { from: 0, to: 1 } : { from: 0, to: 100 }

/* ---- places ---- */

const covers = (a: Place, b: Place): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const inside = (p: Place): boolean => p.x >= 0 && p.y >= 0 && p.w >= 1 && p.h >= 1 && p.x + p.w <= COLUMNS

/** Whether `place` is on the grid and free, but for widget `self`. */
export const isFree = (panel: RemotePanel, place: Place, self?: number): boolean =>
  inside(place) && !panel.widgets.some((w) => w.id !== self && covers(w, place))

/** The first free place for a widget of this size, row by row. */
export const freePlace = (panel: RemotePanel, size: Pick<Place, 'w' | 'h'>): Place => {
  for (let y = 0; ; y++) for (let x = 0; x + size.w <= COLUMNS; x++) if (isFree(panel, { x, y, ...size })) return { x, y, w: size.w, h: size.h }
}

export const rowsOf = (panel: RemotePanel): number => Math.max(MIN_ROWS, ...panel.widgets.map((w) => w.y + w.h))

/* ---- edits ---- */

/** A new widget at the cell `at` (its nearest place on the grid) when that is free, else at the first free place. */
export const addWidget = (panel: RemotePanel, def: WidgetDef, at?: { readonly x: number; readonly y: number }): { readonly panel: RemotePanel; readonly id: number } => {
  const { w, h } = def.size
  const wanted = at && { x: Math.min(Math.max(0, at.x), COLUMNS - w), y: Math.max(0, at.y), w, h }
  const place = wanted && isFree(panel, wanted) ? wanted : freePlace(panel, { w, h })
  const id = Math.max(0, ...panel.widgets.map((widget) => widget.id)) + 1
  return { panel: { ...panel, widgets: [...panel.widgets, { id, type: def.id, ...place, props: {}, bind: {}, input: {} }] }, id }
}

export const removeWidget = (panel: RemotePanel, id: number): RemotePanel => ({ ...panel, widgets: panel.widgets.filter((w) => w.id !== id) })

export const updateWidget = (panel: RemotePanel, id: number, change: (widget: RemoteWidget) => RemoteWidget): RemotePanel =>
  ({ ...panel, widgets: panel.widgets.map((w) => (w.id === id ? change(w) : w)) })

/** The widget moved or resized; the panel as it is when the place is taken or off the grid. */
export const placeWidget = (panel: RemotePanel, id: number, place: Place): RemotePanel =>
  isFree(panel, place, id) ? updateWidget(panel, id, (w) => ({ ...w, ...place })) : panel

/** Whether the board goes to its safe state when the app falls silent while the user drives. */
export const withStopOnLoss = ({ stopOnLoss: _old, ...panel }: RemotePanel, on: boolean): RemotePanel => (on ? panel : { ...panel, stopOnLoss: false })

export const withStop = ({ stop: _old, ...panel }: RemotePanel, stop: ChannelInput | undefined): RemotePanel => (stop ? { ...panel, stop } : panel)

/** An input with `part` set, or taken off when it is undefined; undefined when nothing is left of it. */
export const withInput = <K extends keyof ChannelInput>(input: ChannelInput, part: K, value: ChannelInput[K] | undefined): ChannelInput | undefined => {
  const { [part]: _old, ...rest } = input
  const next = value === undefined ? rest : { ...rest, [part]: value }
  return Object.keys(next).length > 0 ? next : undefined
}

/** `record` with `key` set, or without it when `value` is undefined. */
export const withEntry = <T>(record: Readonly<Record<string, T>>, key: string, value: T | undefined): Readonly<Record<string, T>> => {
  const { [key]: _old, ...rest } = record
  return value === undefined ? rest : { ...rest, [key]: value }
}

/* ---- a widget with its type ---- */

export const propOf = (widget: RemoteWidget, def: WidgetDef, id: string): PropValue | undefined =>
  widget.props[id] ?? def.props.find((p) => p.id === id)?.default

export const springs = (widget: RemoteWidget, def: WidgetDef, channel: WidgetChannel): boolean =>
  typeof channel.spring === 'string' ? propOf(widget, def, channel.spring) === true : channel.spring === true

/** Whether the values at a channel's ends mean something: a text and a line show the value itself. */
export const hasRange = (kind: ChannelKind): boolean => kind !== 'text' && kind !== 'line'

/** Where a channel is while nothing moves it: at its default, else in the middle of an axis and at the start of the others. */
export const restOf = (kind: ChannelKind, binding?: ChannelBinding): number => placeOf(binding?.rest, binding ?? usualRange(kind)) ?? (kind === 'axis' ? 0.5 : 0)

/** Names a widget's channel among the panel's. */
export const channelKey = (widget: number, channel: string): string => `${widget}.${channel}`

/* ---- the project's file ---- */

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isWhole = (value: unknown): value is number => Number.isInteger(value)

const isSource = (s: unknown): s is ScreenSource => isObject(s) && (
  (s.kind === 'variable' && typeof s.id === 'string' && (s.idx === undefined || isWhole(s.idx)))
  || (s.kind === 'output' && typeof s.block === 'string' && isWhole(s.pin)) || (s.kind === 'done' && typeof s.block === 'string'))
const isBinding = (b: unknown): b is ChannelBinding => isObject(b) && isSource(b.source) && Number.isFinite(b.from) && Number.isFinite(b.to)
  && (b.step === undefined || (Number.isFinite(b.step) && (b.step as number) > 0)) && (b.rest === undefined || Number.isFinite(b.rest))
const isPad = (p: unknown): p is PadInput => isObject(p) && (p.kind === 'axis' || p.kind === 'button') && isWhole(p.index) && p.index >= 0
const isWithin = (n: unknown, least: number, most: number): boolean => n === undefined || (typeof n === 'number' && n >= least && n <= most)
const isTune = (t: unknown): t is ChannelTune => isObject(t) && isWithin(t.deadZone, 0, DEAD_ZONE_MAX) && isWithin(t.expo, 0, 1) && isWithin(t.travelMs, TRAVEL_MS.min, TRAVEL_MS.max)
const isInput = (i: unknown): i is ChannelInput => isObject(i) && [i.plus, i.minus].every((k) => k === undefined || typeof k === 'string')
  && [i.pad, i.padMinus].every((p) => p === undefined || isPad(p)) && (i.tune === undefined || isTune(i.tune))
const isProp = (p: unknown): p is PropValue => ['string', 'number', 'boolean'].includes(typeof p)

const readable = <T>(raw: unknown, is: (value: unknown) => value is T): Record<string, T> =>
  Object.fromEntries(Object.entries(isObject(raw) ? raw : {}).filter((entry): entry is [string, T] => is(entry[1])))

/** The panel in a project's file: what is not readable is left out, a widget on a taken place gets a free one. */
export const readPanel = (raw: unknown): RemotePanel | undefined => {
  if (!isObject(raw) || !Array.isArray(raw.widgets)) return undefined
  let panel: RemotePanel = { widgets: [], ...(raw.stopOnLoss === false ? { stopOnLoss: false } : {}), ...(isInput(raw.stop) ? { stop: raw.stop } : {}) }
  for (const w of raw.widgets as unknown[]) {
    if (!isObject(w) || !isWhole(w.id) || typeof w.type !== 'string' || ![w.x, w.y, w.w, w.h].every(isWhole)) continue
    if (panel.widgets.some((other) => other.id === w.id)) continue
    const size = { w: Math.min(COLUMNS, Math.max(1, w.w as number)), h: Math.max(1, w.h as number) }
    const place = { x: w.x as number, y: w.y as number, ...size }
    panel = { ...panel, widgets: [...panel.widgets, { id: w.id, type: w.type, ...(isFree(panel, place) ? place : freePlace(panel, size)), props: readable(w.props, isProp), bind: readable(w.bind, isBinding), input: readable(w.input, isInput) }] }
  }
  return panel.widgets.length > 0 || panel.stop || panel.stopOnLoss === false ? panel : undefined
}
