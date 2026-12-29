import { bundledEnums } from '@backend'
import { TEMPLATE_DECIMALS_MAX } from '@engine'
import { colorHex } from '@ui/components/ColorField/color'
import type { Catalog, CompileResult, Project, WatchPlan } from '@engine'
import type { LiveValue, TimedValue } from '../run/live'
import type { ChartSample } from './chartScale'
import type { TwinAsk } from './boardTwins'
import { STEP_MS_BOARD } from '../useVm'
import { BIND_PROP_ENUM, defaultSlotDecimals, formatSlotSeconds, resolveSourceRef, screenSourceLabel, screenSourceType, sourceLiveKey, unmarked } from './screenBindings'
import type { BindProp, OtherProgram, ScreenSource, TextTemplate } from './screenBindings'
import { CHART_POINTS, hasPoints, screenLimits, screenOf } from './screens'
import type { ProjectScreens, ScreenObject } from './screens'

/*
 * The display's twin, pure: the screen the board shows (sys_screen's SHOWN), drawn with the values the program puts in
 * its widgets. The board's vm_screen_adapter turns a bound value into a SET (vm_screen_adapter.md); the twin does the
 * same with the program's telemetry: only the sources bound on the screen shown are asked for (`twinSources`,
 * `twinPlan`), and each widget property takes its value as the board would (`twinScreens`: a number rounded and cut to
 * the property's bytes, a colour past 0xFFFFFF or a font the board has not refused, a text template rendered as
 * `vm_screen_template.c` renders it). A chart's points are the trail of its value (`twinTrails`). What has no value yet
 * is drawn as designed. The design view of a watched program draws the same values with the same functions
 * (`designScreens`, `templateParts`), but for the place and the size, which are being edited there. A value of another board's program comes from that board's telemetry (`twinAsks`,
 * boardTwins.ts).
 */

/** A value of the program, as the twin reads it: its last value and, for a chart's points, every one it took with when it came, newest last. */
export interface TwinValues {
  readonly value: (key: string) => LiveValue | undefined
  readonly history: (key: string) => readonly TimedValue[]
}

/** The widgets inside screen `shown` (at any depth), in the design's order. */
const widgetsOf = (s: ProjectScreens, shown: number): ScreenObject[] =>
  s.objects.filter((o) => o.kind !== 'screen' && screenOf(s, o.id)?.id === shown)

/** Whether a label's text comes from its template (a template with slots wins over a text binding, as `screenBindingCalls` sends it). */
const templated = (o: ScreenObject): o is ScreenObject & { readonly textTemplate: TextTemplate } =>
  o.kind === 'label' && o.textTemplate !== undefined && o.textTemplate.slots.length > 0

/** The bound properties of `o` the board sets (a templated label's text binding is not sent). */
const boundProps = (o: ScreenObject): [BindProp, ScreenSource][] =>
  Object.entries(o.bindings ?? {})
    .filter(([prop, binding]) => binding !== undefined && !(prop === 'text' && templated(o)))
    .map(([prop, binding]) => [prop as BindProp, binding!.source])

/**
 * Every source of one program bound on the widgets of screen `shown`, as that program names them: this board's (the values the
 * twin asks the board for), or that of `board`.
 */
export const twinSources = (s: ProjectScreens, shown: number | undefined, board?: number): ScreenSource[] =>
  sourcesShown(s, shown).filter((source) => source.board === board).map(unmarked)

const sourcesShown = (s: ProjectScreens, shown: number | undefined): ScreenSource[] => {
  if (shown === undefined) return []
  const out: ScreenSource[] = []
  for (const o of widgetsOf(s, shown)) {
    for (const [, source] of boundProps(o)) out.push(source)
    if (templated(o)) out.push(...o.textTemplate.slots.map((slot) => slot.source))
  }
  return out
}

/**
 * A chart's points kept per value: every value of a chart of screen `shown` bound to one program (`board` as in
 * `twinSources`), its key in that program's telemetry and the chart's points.
 */
export const twinTrails = (s: ProjectScreens, shown: number | undefined, board?: number): Map<string, number> => {
  const out = new Map<string, number>()
  if (shown === undefined) return out
  for (const o of widgetsOf(s, shown)) {
    if (o.kind !== 'chart') continue
    for (const source of [o.bindings?.value?.source, o.bindings?.value2?.source]) {
      if (!source || source.board !== board) continue
      const key = sourceLiveKey(unmarked(source))
      out.set(key, Math.max(out.get(key) ?? 0, trailLength(o)))
    }
  }
  return out
}

/** What screen `shown` asks of other boards' programs, by board; undefined when it shows none of their values. */
export const twinAsks = (s: ProjectScreens, shown: number | undefined): ReadonlyMap<number, TwinAsk> | undefined => {
  const boards = new Set(sourcesShown(s, shown).flatMap((source) => (source.board === undefined ? [] : [source.board])))
  return boards.size === 0 ? undefined : new Map([...boards].map((board) => [board, { sources: twinSources(s, shown, board), trails: twinTrails(s, shown, board) }]))
}

/** The objects to subscribe to for `sources` in a compiled program (each the object of a value, an output or a When done), most `max`. */
export const twinPlan = (result: CompileResult, sources: readonly ScreenSource[], max: number): WatchPlan => {
  const targets = new Map<number, string[]>()
  const ids: number[] = []
  let dropped = 0
  for (const source of sources) {
    const ref = resolveSourceRef(result, source)
    if (!ref) continue
    const key = sourceLiveKey(source)
    const keys = targets.get(ref.obj_id)
    if (keys) {
      if (!keys.includes(key)) keys.push(key)
      continue
    }
    if (ids.length >= max) {
      dropped += 1
      continue
    }
    targets.set(ref.obj_id, [key])
    ids.push(ref.obj_id)
  }
  return { ids, targets, dropped }
}

/* ---- a value as the board takes it ---- */

/** Element `idx` of a value (a text is always whole; a single value is element 0). */
const elementOf = (value: LiveValue | undefined, idx: number): LiveValue | undefined => {
  if (value === undefined || value instanceof Uint8Array) return value
  if (Array.isArray(value)) return value[idx]
  return idx === 0 ? value : undefined
}

/** A number as `vm_screen_number` reads it: a boolean 0 / 1, a finite number; else none. */
const numberOf = (value: LiveValue | undefined): number | undefined =>
  typeof value === 'boolean' ? (value ? 1 : 0) : typeof value === 'number' && Number.isFinite(value) ? value : undefined

/** A text's bytes up to its NUL, as UTF-8. */
const textOf = (bytes: Uint8Array): string => {
  const end = bytes.indexOf(0)
  return new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end))
}

/** `text` cut to `max` bytes between UTF-8 characters (`vm_screen_utf8_fit`). */
const fitText = (text: string, max: number): string => {
  const encoder = new TextEncoder()
  let out = ''
  let bytes = 0
  for (const ch of text) {
    const n = encoder.encode(ch).length
    if (bytes + n > max) break
    out += ch
    bytes += n
  }
  return out
}

/**
 * A number as `bind_encode` packs it for a property of `size` bytes, read back as sys_screen reads it (`signed`: i16, i32);
 * undefined when the board sets nothing (not a number, or past the u32 / i32 range).
 */
const packed = (value: LiveValue | undefined, size: 1 | 2 | 4, signed: boolean): number | undefined => {
  const x = numberOf(value)
  if (x === undefined || x < -2147483648 || x >= 4294967296) return undefined
  const n = x < 0 ? Math.ceil(x - 0.5) : Math.floor(x + 0.5)
  const unsigned = size === 4 ? n >>> 0 : ((n % (1 << (8 * size))) + (1 << (8 * size))) % (1 << (8 * size))
  if (!signed) return unsigned
  const half = size === 4 ? 0x80000000 : 1 << (8 * size - 1)
  return unsigned >= half ? unsigned - (size === 4 ? 0x100000000 : 1 << (8 * size)) : unsigned
}

/** A colour as sys_screen takes it: a u32 0xRRGGBB, one past 0xFFFFFF refused. */
const colorOf = (value: LiveValue | undefined): string | undefined => {
  const n = packed(value, 4, false)
  return n === undefined || n > 0xffffff ? undefined : colorHex(n)
}

/** A font as sys_screen takes it: a u8 `sys_screen_font_e`, its px; one the board has not refused. */
const fontOf = (value: LiveValue | undefined): number | undefined => {
  const n = packed(value, 1, false)
  const member = bundledEnums().sys_screen_font_e?.members.find((m) => m.value === n)
  const px = Number(/_(\d+)$/.exec(member?.name ?? '')?.[1])
  return Number.isFinite(px) ? px : undefined
}

/** A chart's points: its own, 0 is 1 (`lv_chart`). */
const chartPoints = (o: ScreenObject): number => Math.max(1, o.points ?? CHART_POINTS)

/** The most values kept for a chart over a time. */
const TRAIL_MAX = 20000
/** The values a chart needs of its source: its points, or all of its time, at most one a pass. */
const trailLength = (o: ScreenObject): number => (o.span ? Math.min(TRAIL_MAX, Math.ceil((o.span * 1000) / STEP_MS_BOARD)) : chartPoints(o))

/** What a property bound to `value` makes of `o`; nothing when the board sets nothing. */
const boundChange = (o: ScreenObject, prop: BindProp, value: LiveValue | undefined): Partial<ScreenObject> => {
  const text = screenLimits().text
  switch (BIND_PROP_ENUM[prop]) {
    case 'X': { const n = packed(value, 2, true); return n === undefined ? {} : { x: n } }
    case 'Y': { const n = packed(value, 2, true); return n === undefined ? {} : { y: n } }
    case 'WIDTH': { const n = packed(value, 2, true); return n === undefined ? {} : { w: n } }
    case 'HEIGHT': { const n = packed(value, 2, true); return n === undefined ? {} : { h: n } }
    case 'VALUE': { const n = packed(value, 4, true); return n === undefined || hasPoints(o.kind) ? {} : { value: n } }
    case 'POINTS': { const n = packed(value, 2, false); return n === undefined ? {} : { points: Math.max(1, n) } }
    case 'TEXT': return value instanceof Uint8Array ? { text: fitText(textOf(value), text) } : {}
    case 'TEXT_COLOR': { const c = colorOf(value); return c === undefined ? {} : { textColor: c } }
    case 'BG_COLOR': { const c = colorOf(value); return c === undefined ? {} : { bgColor: c } }
    case 'BORDER_COLOR': { const c = colorOf(value); return c === undefined ? {} : { borderColor: c } }
    case 'INDICATOR_COLOR': { const c = colorOf(value); return c === undefined ? {} : { indicatorColor: c } }
    case 'INDICATOR_COLOR_2': { const c = colorOf(value); return c === undefined ? {} : { indicatorColor2: c } }
    case 'FONT': { const f = fontOf(value); return f === undefined ? {} : { font: f } }
    default: return {}
  }
}

/** A piece of a label's template as it is drawn: text, or the name of a value that has none yet (`name`). */
export interface TemplatePart {
  readonly text: string
  readonly name?: boolean
}

/** A slot's value as the board renders it: a text whole, a number by its format; undefined without one. */
const slotText = (slot: TextTemplate['slots'][number], values: TwinValues | undefined, program: Project, catalog: Catalog, others: readonly OtherProgram[]): string | undefined => {
  const value = elementOf(values?.value(sourceLiveKey(slot.source)), slot.source.kind === 'variable' ? slot.source.idx ?? 0 : 0)
  if (value instanceof Uint8Array) return textOf(value)
  const x = numberOf(value)
  if (x === undefined) return undefined
  const format = slot.format ?? 'number'
  if (format !== 'number') return formatSlotSeconds(x, format)
  const type = screenSourceType(program, catalog, slot.source, others)
  const wanted = slot.decimals ?? defaultSlotDecimals(type)
  const decimals = type === 'f32'
    ? Math.max(0, Math.min(TEMPLATE_DECIMALS_MAX, Number.isFinite(wanted) ? Math.trunc(wanted) : defaultSlotDecimals(type)))
    : 0
  return x.toFixed(decimals)
}

/** A label's template in pieces: its text, and each value as the board shows it, or its name while it has none. */
export const templateParts = (template: TextTemplate, values: TwinValues | undefined, program: Project, catalog: Catalog, others: readonly OtherProgram[] = []): TemplatePart[] => {
  const parts: TemplatePart[] = []
  let at = 0
  for (const m of template.text.matchAll(/\{(\d+)\}/g)) {
    const idx = m.index ?? 0
    if (idx > at) parts.push({ text: template.text.slice(at, idx) })
    at = idx + m[0].length
    const slot = template.slots[Number(m[1])]
    if (!slot) continue
    const text = slotText(slot, values, program, catalog, others)
    parts.push(text === undefined ? { text: screenSourceLabel(program, catalog, slot.source, others), name: true } : { text })
  }
  if (at < template.text.length) parts.push({ text: template.text.slice(at) })
  return parts
}

/** A label's text template as the board renders it (`vm_screen_template_render`): `--` for a value it has none of. */
export const renderTemplate = (template: TextTemplate, values: TwinValues, program: Project, catalog: Catalog, others: readonly OtherProgram[] = []): string =>
  fitText(templateParts(template, values, program, catalog, others).map((p) => (p.name ? '--' : p.text)).join(''), screenLimits().text)

/** The properties a gesture in the design view edits: there they stay as designed. */
const PLACE: readonly BindProp[] = ['x', 'y', 'w', 'h']

/** What a chart's first and second line show, newest last; none of the second is no second line. */
export type ChartLines = readonly [readonly ChartSample[], readonly ChartSample[]]

export interface DrawnScreens {
  readonly screens: ProjectScreens
  readonly charts: ReadonlyMap<number, ChartLines>
}

/** The bound properties `take` lets through, with the program's values, in the widgets of screen `shown`; what each bound chart shows, newest last (without a time at most its points). */
const withValues = (s: ProjectScreens, shown: number, values: TwinValues, take: (prop: BindProp) => boolean): DrawnScreens => {
  const inside = new Set(widgetsOf(s, shown).map((o) => o.id))
  const charts = new Map<number, ChartLines>()
  const objects = s.objects.map((o) => {
    if (!inside.has(o.id)) return o
    let next: ScreenObject = o
    for (const [prop, source] of boundProps(o)) {
      if (!take(prop)) continue
      const idx = source.kind === 'variable' ? source.idx ?? 0 : 0
      next = { ...next, ...boundChange(next, prop, elementOf(values.value(sourceLiveKey(source)), idx)) }
      if (o.kind === 'chart' && (prop === 'value' || prop === 'value2')) {
        const samples = values.history(sourceLiveKey(source)).flatMap(({ at, value }) => {
          const y = numberOf(elementOf(value, idx))
          return y === undefined ? [] : [{ at, y }]
        })
        const line = next.span ? samples : samples.slice(-chartPoints(next))
        const [first, second] = charts.get(o.id) ?? [[], []]
        charts.set(o.id, prop === 'value' ? [line, second] : [first, line])
      }
    }
    return next
  })
  return { screens: { ...s, objects }, charts }
}

/** The design view of a watched program: what its values make of the widgets, their place and size as designed. */
export const designScreens = (s: ProjectScreens, shown: number, values: TwinValues): DrawnScreens =>
  withValues(s, shown, values, (prop) => !PLACE.includes(prop))

/** The charts' points of every screen of a design (`twinTrails`): what the design view of a watched program keeps. */
export const designTrails = (s: ProjectScreens | undefined): Map<string, number> => {
  const out = new Map<string, number>()
  for (const screen of s?.objects.filter((o) => o.kind === 'screen') ?? []) {
    for (const [key, points] of twinTrails(s!, screen.id)) out.set(key, Math.max(out.get(key) ?? 0, points))
  }
  return out
}

/** The design with the program's values in the widgets of screen `shown`, a templated label's text rendered; each bound chart's points. */
export const twinScreens = (
  s: ProjectScreens,
  shown: number,
  values: TwinValues,
  program: Project,
  catalog: Catalog,
  others: readonly OtherProgram[] = [],
): DrawnScreens => {
  const drawn = withValues(s, shown, values, () => true)
  const inside = new Set(widgetsOf(s, shown).map((o) => o.id))
  const objects = drawn.screens.objects.map((o) =>
    (inside.has(o.id) && templated(o) ? { ...o, text: renderTemplate(o.textTemplate, values, program, catalog, others) } : o))
  return { ...drawn, screens: { ...s, objects } }
}
