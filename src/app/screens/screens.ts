import { bundledEnums, bundledEnumValue, bundledLimit, bundledServiceCatalog, firmwareConst, getFirmware, requestFrame, serviceCall } from '@backend'
import widgetsSpec from '../ui-specs/widgets.json'
import type { FieldValues, ServiceCatalog } from '@backend'
import type { DeviceInfo, Section } from '../devices/devices'
import type { BoardPart } from '../project/projectFile'
import { freshId } from '../project/references'
import { readBindings, readTextTemplate } from './screenBindings'
import type { BindProp, PropertyBinding, TextTemplate } from './screenBindings'

/*
 * The Screens view, pure: the project's screens and their widgets as the board's sys_screen holds them (sys_screen.md), the
 * commands that make them (SCREEN ADD, SET, SHOW), what changes between two designs (the live view sends only that), the
 * record Write stores (`SYS_ACTIONS_ID_SCREENS`: the render adapter started, then the screens) and the look of LVGL's default
 * theme the canvas draws them in (`lvglLook`).
 */

/** The service of the screens (`contract_screen.json`) and of the render adapter. */
const SCREEN = 'SCREEN'
export const RENDER = 'RENDER'

/** What an object is: a screen, or a widget of `sys_screen_type_e` (its member is `SYS_SCREEN_TYPE_<KIND>`). */
export type ScreenKind = 'screen' | WidgetKind
/** The widget types, in the order the toolbar offers them. */
export const WIDGET_KINDS = ['label', 'bar', 'arc', 'led', 'chart', 'container'] as const
export type WidgetKind = (typeof WIDGET_KINDS)[number]

/**
 * One object of the board's table: its ID there (1 .. `objectsMax`), a screen or a widget in its parent (a screen or a
 * container). A widget's position is in its parent's content box; its size absent is the widget's own (`defaultSize`).
 */
export interface ScreenObject {
  readonly id: number
  readonly kind: ScreenKind
  readonly name: string
  /** A widget's parent: the ID of a screen or a container of the list. */
  readonly parent?: number
  readonly x?: number
  readonly y?: number
  readonly w?: number
  readonly h?: number
  /** A label's text. */
  readonly text?: string
  /** A bar's or an arc's value in its range, a LED's brightness 0 .. 255 (`valueRange`). */
  readonly value?: number
  /** A bar's, an arc's or a chart's range (`rangeOf`; absent: 0 .. 100). */
  readonly min?: number
  readonly max?: number
  /** A chart's points (absent: `CHART_POINTS`), the time it shows in seconds (absent: a point for each value), whether its scale fits the values and its axes have texts. */
  readonly points?: number
  readonly span?: number
  readonly fit?: boolean
  readonly axes?: boolean
  /** A chart whose scale fits the values: both its lines in one scale (absent: the second in its own, at the right). */
  readonly oneScale?: boolean
  /** Its look (`LOOK`: which kinds have which): colours `#rrggbb` and a font's px; absent, the theme's, or what its parent passes on (a text's colour and font). */
  readonly textColor?: string
  readonly bgColor?: string
  readonly borderColor?: string
  readonly indicatorColor?: string
  /** A chart's second line. */
  readonly indicatorColor2?: string
  readonly font?: number
  /** A container's shape: the radius of its corners (`RADIUS_ROUND`: fully round) and its border's width, px; absent, the theme's. */
  readonly radius?: number
  readonly borderWidth?: number
  /** Dynamic VM bindings per single-value property (`VM_SCREEN` `BIND`, sent with the VM program). */
  readonly bindings?: Readonly<Partial<Record<BindProp, PropertyBinding>>>
  /** Formatted label text template (`VM_SCREEN` `BIND_TEMPLATE`, sent with the VM program). */
  readonly textTemplate?: TextTemplate
}

/** A property of an object's look: a colour or the font. */
export type LookProp = 'textColor' | 'bgColor' | 'borderColor' | 'indicatorColor' | 'indicatorColor2' | 'font'

/** The look's properties: each one's `SYS_SCREEN_PROP_<prop>` and the kinds that have it (`ui-specs/widgets.json`). */
export const LOOK: Readonly<Record<LookProp, { readonly prop: string; readonly kinds: readonly ScreenKind[] }>> =
  widgetsSpec.look as unknown as Readonly<Record<LookProp, { readonly prop: string; readonly kinds: readonly ScreenKind[] }>>

/** A container's shape: each property's `SYS_SCREEN_PROP_<prop>` (`ui-specs/widgets.json`). */
export const SHAPE = widgetsSpec.shape as { readonly radius: 'RADIUS'; readonly borderWidth: 'BORDER_WIDTH' }
export type ShapeProp = keyof typeof SHAPE
/** A radius that rounds the corners fully (`SYS_SCREEN_RADIUS_ROUND`, from `firmware.json`): a circle when the width and the height are equal. */
export const RADIUS_ROUND = firmwareConst('SYS_SCREEN_RADIUS_ROUND')
/** Whether a kind has a shape (a container's). */
export const hasShape = (kind: ScreenKind): boolean => kind === 'container'

/** The look's properties a kind has. */
export const lookOf = (kind: ScreenKind): LookProp[] => (Object.keys(LOOK) as LookProp[]).filter((p) => LOOK[p].kinds.includes(kind))

/** Whether a text is a colour of the look (`#rrggbb`). */
export const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

/** The line of each font LVGL has (`line_height` of `lv_font_montserrat_<px>.c`, from `firmware.json`), by px. */
const FONT_LINE: Readonly<Record<number, number>> = Object.fromEntries(
  Object.entries(getFirmware().lvgl.font_line_heights).map(([px, line]) => [Number(px), line]),
)

/** The line height of font `px` in LVGL (`line_height` of `lv_font_montserrat_<px>.c`). */
export const fontLineHeight = (px: number): number => FONT_LINE[px] ?? Math.round(px * 1.15)

/** The fonts the board has (`sys_screen_font_e`: `SYS_SCREEN_FONT_<px>`), each its px, its name and its line in px. */
export const screenFonts = (): { readonly px: number; readonly label: string; readonly line: number }[] =>
  (bundledEnums().sys_screen_font_e?.members ?? []).map((m) => {
    const px = Number(/_(\d+)$/.exec(m.name)?.[1])
    return { px, label: m.alias ?? `${px} px`, line: fontLineHeight(px) }
  })

/** Display rotation matching `sys_display_orientation_e`: 0 = 0°, 1 = 90°, 2 = 180°, 3 = 270°. */
export type ScreenRotation = 0 | 1 | 2 | 3

export const isRotation = (value: unknown): value is ScreenRotation => value === 0 || value === 1 || value === 2 || value === 3

export const rotationLabel = (rotation: ScreenRotation): string => `${rotation * 90}°`

/**
 * The project's screens: every object, a parent before its children, optional display rotation and start screen (absent: the
 * first), and what the render adapter is installed with (absent: the descriptor's defaults, `renderSettings`).
 */
export interface ProjectScreens {
  readonly objects: readonly ScreenObject[]
  readonly start?: number
  readonly rotation?: ScreenRotation
  /** LVGL's memory pool, bytes. */
  readonly heapBytes?: number
  readonly refreshHz?: number
}

export const EMPTY_SCREENS: ProjectScreens = { objects: [] }

/** The board's part with `screens`; without any when they say nothing: no object, and the display and its adapter as they are by default. */
export const withScreens = (part: BoardPart, screens: ProjectScreens): BoardPart => {
  if (saysSomething(screens)) return { ...part, screens }
  const { screens: _gone, ...rest } = part
  return rest
}
export const saysSomething = (s: ProjectScreens): boolean =>
  s.objects.length > 0 || s.rotation !== undefined || s.heapBytes !== undefined || s.refreshHz !== undefined

/** The board's limits (sys_screen's Kconfig): the size of its table (screens and widgets), the longest text in bytes. */
export const screenLimits = () => ({
  objects: bundledLimit('SYS_SCREEN_OBJECTS_MAX'),
  text: bundledLimit('SYS_SCREEN_TEXT_MAX'),
  /** The app's own: how deep widgets go in a screen (a widget on it is on level 1). LVGL draws and deletes the tree recursively on the render task's stack. */
  levels: SCREEN_LEVELS,
})

/** The most levels of widgets in a screen, the app's (`ui-specs/widgets.json`). */
const SCREEN_LEVELS = widgetsSpec.maxLevels

/** A range until it is set (`SYS_SCREEN_PROP_RANGE`, from `ui-specs/widgets.json`): a bar's, an arc's, a chart's. */
export const DEFAULT_RANGE = widgetsSpec.defaultRange
/** A LED's brightness (`SYS_SCREEN_PROP_VALUE`: 0 .. 255; LVGL's dimmest `LV_LED_BRIGHT_MIN` from `firmware.json` is its "off"). */
export const LED_BRIGHT = { min: 0, max: 255, dimmest: getFirmware().lvgl.led_bright_min } as const

/** A colour `#rrggbb` darkened to `bright` of 255, as LVGL mixes a LED's colour with black: `#rrggbb` again. */
export const darken = (color: string, bright: number): string => {
  const clamped = Math.max(0, Math.min(255, bright))
  const n = parseInt(color.slice(1), 16)
  const c = (shift: number) => Math.round((((n >> shift) & 0xff) * clamped) / 255).toString(16).padStart(2, '0')
  return `#${c(16)}${c(8)}${c(0)}`
}
/** A chart's points until they are set (`LV_CHART_POINT_CNT_DEF`, from `firmware.json`), the most a `u16` takes. */
export const CHART_POINTS = getFirmware().lvgl.chart_point_cnt_def
export const CHART_POINTS_MAX = 0xffff
/** The longest time a chart shows, s (a `u16`). */
export const CHART_SPAN_MAX = 0xffff
/** What makes a chart one over time: its points, time, scale and axes, as a new chart has them. */
export const chartOverTime = (): Pick<ScreenObject, 'points' | 'span' | 'fit' | 'axes'> => {
  const { points, span, fit, axes } = WIDGETS.chart.start
  return { points: points!, span: span!, fit: fit!, axes: axes! }
}
/** The property a kind's value is (`SYS_SCREEN_PROP_<name>`): a chart takes a sample, with its fraction. */
export const valuePropOf = (kind: ScreenKind): string => widgetOf(kind)?.valueProp ?? 'VALUE'

/**
 * What the app knows of each widget type, loaded from `ui-specs/widgets.json`: what a new one starts with, its own size
 * (its LVGL class's `width_def`, `height_def`), what the toolbar says of it, and which of value/range/points it has.
 */
export const WIDGETS: Readonly<Record<WidgetKind, {
  readonly start: Partial<ScreenObject>
  readonly size?: { readonly w?: number; readonly h: number }
  readonly help: string
  readonly value?: boolean
  readonly range?: boolean
  readonly points?: boolean
  readonly valueProp?: string
}>> = widgetsSpec.widgets as unknown as Readonly<Record<WidgetKind, {
  readonly start: Partial<ScreenObject>
  readonly size?: { readonly w?: number; readonly h: number }
  readonly help: string
  readonly value?: boolean
  readonly range?: boolean
  readonly points?: boolean
  readonly valueProp?: string
}>>

/** Data type of a palette drag: the widget kind it puts on the screen. */
export const WIDGET_DRAG_TYPE = 'application/x-runit-widget'

/** Whether a text is a widget kind (what a palette drag carries). */
export const isWidgetKind = (value: string): value is WidgetKind => (WIDGET_KINDS as readonly string[]).includes(value)

const widgetOf = (kind: ScreenKind) => (kind === 'screen' ? undefined : WIDGETS[kind])

/** An object's range: what it has set, else 0 .. 100. */
export const rangeOf = (o: ScreenObject): { readonly min: number; readonly max: number } => ({ min: o.min ?? DEFAULT_RANGE.min, max: o.max ?? DEFAULT_RANGE.max })

/** The values an object's value takes: a LED's brightness, else its range. */
export const valueRange = (o: ScreenObject): { readonly min: number; readonly max: number } => (o.kind === 'led' ? LED_BRIGHT : rangeOf(o))

/** Whether a kind has a value the app sets, a range, points. */
export const hasValue = (kind: ScreenKind): boolean => widgetOf(kind)?.value === true
export const hasRange = (kind: ScreenKind): boolean => widgetOf(kind)?.range === true
export const hasPoints = (kind: ScreenKind): boolean => widgetOf(kind)?.points === true

export const isWidget = (o: ScreenObject): boolean => o.kind !== 'screen'
export const screensOf = (s: ProjectScreens): ScreenObject[] => s.objects.filter((o) => o.kind === 'screen')
export const objectOf = (s: ProjectScreens, id: number | undefined): ScreenObject | undefined => s.objects.find((o) => o.id === id)
export const childrenOf = (s: ProjectScreens, id: number): ScreenObject[] => s.objects.filter((o) => o.parent === id)

/** An object's level in its screen: a screen 0, a widget its parent's + 1. */
export const levelOf = (s: ProjectScreens, id: number): number => {
  let level = 0
  const seen = new Set<number>()
  for (let o = objectOf(s, id); o && o.kind !== 'screen'; o = objectOf(s, o.parent)) {
    if (seen.has(o.id)) break
    seen.add(o.id)
    level++
  }
  return level
}

/** Whether a new widget can go in object `id`: a screen or a container, the widget no deeper than the levels' most. */
export const canHold = (s: ProjectScreens, id: number): boolean => {
  const o = objectOf(s, id)
  return (o?.kind === 'screen' || o?.kind === 'container') && levelOf(s, id) < screenLimits().levels
}

/** The screen an object is on (itself for a screen). */
export const screenOf = (s: ProjectScreens, id: number | undefined): ScreenObject | undefined => {
  const seen = new Set<number>()
  for (let o = objectOf(s, id); o; o = objectOf(s, o.parent)) {
    if (seen.has(o.id)) return undefined
    seen.add(o.id)
    if (o.kind === 'screen') return o
  }
  return undefined
}

/** The screen shown at start: the chosen one, else the first. */
export const startScreen = (s: ProjectScreens): ScreenObject | undefined => {
  const chosen = objectOf(s, s.start)
  return chosen?.kind === 'screen' ? chosen : screensOf(s)[0]
}

/**
 * The ID of a new object: the lowest of the table that no object has, nor a block still names (`named`, `namedIds`: a
 * screen that is gone); undefined when the table is full.
 */
const freeId = (s: ProjectScreens, named: ReadonlySet<number>): number | undefined =>
  freshId(1, screenLimits().objects, new Set(s.objects.map((o) => o.id)), named)

const NONE_NAMED: ReadonlySet<number> = new Set()

/** The kind's name in the published enum (`sys_screen_type_e`'s alias). */
export const kindLabel = (kind: ScreenKind): string =>
  kind === 'screen' ? 'Screen' : bundledEnums().sys_screen_type_e?.members.find((m) => m.name === `SYS_SCREEN_TYPE_${kind.toUpperCase()}`)?.alias ?? kind

/** A name not taken yet: the kind's, numbered. */
const freeName = (s: ProjectScreens, kind: ScreenKind): string => {
  const base = kindLabel(kind)
  const taken = new Set(s.objects.map((o) => o.name))
  for (let n = 1; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`
}

/** The screens with a new empty screen; unchanged when the table is full. `named`: the screens blocks name (`freeId`). */
export const addScreen = (s: ProjectScreens, named = NONE_NAMED): { readonly screens: ProjectScreens; readonly id?: number } => {
  const id = freeId(s, named)
  if (id === undefined) return { screens: s }
  return { screens: { ...s, objects: [...s.objects, { id, kind: 'screen', name: freeName(s, 'screen') }] }, id }
}

/** The gap a new widget keeps under the others of its parent, px. */
const NEW_GAP = 8

/** A width and a height, px. */
export interface Size {
  readonly w: number
  readonly h: number
}

/** Where a new widget goes in `parent`: under the lowest of the others there (a label's height is its line's). */
const nextPlace = (s: ProjectScreens, parent: number): { readonly x: number; readonly y: number } => {
  const bottoms = childrenOf(s, parent).map((o) => (o.y ?? 0) + (o.h ?? defaultSize(o.kind)?.h ?? lvglLook(0).font.lineHeight))
  return { x: NEW_GAP, y: bottoms.length > 0 ? Math.max(...bottoms) + NEW_GAP : NEW_GAP }
}

/**
 * The room a child of `parent` has, px: the display's (`screen`) in a screen, else LVGL's content box, the container's
 * size less its border and padding on each side.
 */
export const contentSize = (s: ProjectScreens, parent: number, screen: Size): Size => {
  const o = objectOf(s, parent)
  if (!o || o.kind === 'screen') return screen
  const look = lvglLook(screen.w)
  const own = defaultSize(o.kind)
  const inset = 2 * ((o.borderWidth ?? look.container.border) + look.container.pad)
  return { w: Math.max(0, (o.w ?? own?.w ?? screen.w) - inset), h: Math.max(0, (o.h ?? own?.h ?? 0) - inset) }
}

/**
 * The screens with a new widget in `parent` (a screen or a container, `canHold`), at (x, y) (absent: under the others there);
 * unchanged when the table is full or the parent is on the levels' last. With the parent's `room` (`contentSize`) a widget larger than it shrinks to fit, its proportions
 * kept, and its place is moved inside it. `named`: the screens blocks name (`freeId`).
 */
export const addWidget = (s: ProjectScreens, kind: WidgetKind, parent: number, x?: number, y?: number, room?: Size, named = NONE_NAMED): { readonly screens: ProjectScreens; readonly id?: number } => {
  const id = freeId(s, named)
  if (id === undefined || !canHold(s, parent)) return { screens: s }
  const start = WIDGETS[kind].start
  const own = defaultSize(kind)
  const w = start.w ?? own?.w
  const h = start.h ?? own?.h
  const k = room && w !== undefined && h !== undefined ? Math.min(1, room.w / w, room.h / h) : 1
  const size = k < 1 ? { w: Math.max(1, Math.floor(w! * k)), h: Math.max(1, Math.floor(h! * k)) } : {}
  const at = x !== undefined && y !== undefined ? { x, y } : nextPlace(s, parent)
  const inside = (v: number, length: number | undefined, span: number | undefined) => (span === undefined ? v : Math.max(0, Math.min(v, span - (length ?? 0))))
  const place = { x: inside(at.x, size.w ?? w, room?.w), y: inside(at.y, size.h ?? h, room?.h) }
  const widget: ScreenObject = { id, kind, name: freeName(s, kind), parent, ...place, ...start, ...size }
  // After its parent's last descendant: a parent stays before its children.
  const last = Math.max(s.objects.findIndex((o) => o.id === parent), ...s.objects.map((o, i) => (descends(s, o.id, parent) ? i : -1)))
  return { screens: { ...s, objects: [...s.objects.slice(0, last + 1), widget, ...s.objects.slice(last + 1)] }, id }
}

/** Whether `id` is inside `ancestor` (at any depth). */
const descends = (s: ProjectScreens, id: number, ancestor: number): boolean => {
  const seen = new Set<number>()
  for (let o = objectOf(s, objectOf(s, id)?.parent); o; o = objectOf(s, o.parent)) {
    if (seen.has(o.id)) return false
    seen.add(o.id)
    if (o.id === ancestor) return true
  }
  return false
}

/** The screens without `id` and everything inside it. */
export const removeObject = (s: ProjectScreens, id: number): ProjectScreens => {
  const objects = s.objects.filter((o) => o.id !== id && !descends(s, o.id, id))
  return {
    objects,
    ...(s.start !== undefined && objects.some((o) => o.id === s.start) ? { start: s.start } : {}),
    ...(s.rotation !== undefined ? { rotation: s.rotation } : {}),
  }
}

/** The screens with display rotation set (omitted when it matches the display's own default `base`). */
export const setScreenRotation = (s: ProjectScreens, rotation: ScreenRotation, base?: ScreenRotation): ProjectScreens => {
  const { rotation: _prev, ...rest } = s
  return base !== undefined && rotation === base ? rest : { ...rest, rotation }
}

/** The screens with object `id` changed (keys set to `undefined` are removed so in-memory objects stay minimal). */
export const updateObject = (s: ProjectScreens, id: number, change: Partial<Omit<ScreenObject, 'id' | 'kind' | 'parent'>>): ProjectScreens => ({
  ...s,
  objects: s.objects.map((o) => {
    if (o.id !== id) return o
    const next = { ...o, ...change } as Record<string, unknown>
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k]
    return next as unknown as ScreenObject
  }),
})

/** The bytes of a text (UTF-8, what the board counts against its limit). */
export const textBytes = (text: string): number => new TextEncoder().encode(text).length

/** What is wrong with the screens before they go to the board. */
export const screenProblems = (s: ProjectScreens): string[] => {
  const limits = screenLimits()
  const problems: string[] = []
  for (const o of s.objects) {
    if (o.kind === 'label' && textBytes(o.text ?? '') > limits.text) problems.push(`${o.name}: its text is longer than ${limits.text} bytes.`)
    if (hasRange(o.kind) && !o.fit && rangeOf(o).min >= rangeOf(o).max) problems.push(`${o.name}: its range's min is not below its max.`)
    // One program sets a template: all its values are of one board.
    if (new Set(o.textTemplate?.slots.map((slot) => slot.source.board)).size > 1) problems.push(`${o.name}: its text shows values of more than one board: one program sets it.`)
  }
  return problems
}

/* ---- the commands ---- */

/** One SCREEN command (a write), its arguments by field id. */
export interface ScreenCommand {
  readonly command: 'ADD' | 'REMOVE' | 'SET' | 'SHOW'
  readonly args: FieldValues
}

const typeValue = (kind: ScreenKind): number => bundledEnumValue('sys_screen_type_e', `SYS_SCREEN_TYPE_${kind.toUpperCase()}`)
const propValue = (prop: string): number => bundledEnumValue('sys_screen_prop_e', `SYS_SCREEN_PROP_${prop}`)

/** Little-endian bytes of `value`, `width` bytes (the board's values are packed, little-endian). */
const le = (value: number, width: 2 | 4): number[] => Array.from({ length: width }, (_, i) => (value >> (8 * i)) & 0xff)

const set = (id: number, prop: Parameters<typeof propValue>[0], value: readonly number[]): ScreenCommand =>
  ({ command: 'SET', args: { id, prop: propValue(prop), value: [...value] } })

/** The value of a look's property on the wire: a colour a u32 0xRRGGBB, a font its `sys_screen_font_e`. */
const lookBytes = (p: LookProp, value: string | number): number[] =>
  p === 'font' ? [bundledEnumValue('sys_screen_font_e', `SYS_SCREEN_FONT_${value}`)] : le(parseInt(String(value).slice(1), 16), 4)

/** The SETs of an object: all on its ADD (`before` absent), else what changed (0 bytes resets width, height, colours, font or shape). */
const propCommands = (o: ScreenObject, before?: ScreenObject): ScreenCommand[] => {
  const out: ScreenCommand[] = []
  if (isWidget(o)) {
    if (!before || before.x !== o.x) out.push(set(o.id, 'X', le(o.x ?? 0, 2)))
    if (!before || before.y !== o.y) out.push(set(o.id, 'Y', le(o.y ?? 0, 2)))
    if (o.w !== undefined && (!before || before.w !== o.w)) out.push(set(o.id, 'WIDTH', le(o.w, 2)))
    else if (o.w === undefined && before?.w !== undefined) out.push(set(o.id, 'WIDTH', []))
    if (o.h !== undefined && (!before || before.h !== o.h)) out.push(set(o.id, 'HEIGHT', le(o.h, 2)))
    else if (o.h === undefined && before?.h !== undefined) out.push(set(o.id, 'HEIGHT', []))
  }
  if (o.kind === 'label' && (!before || before.text !== o.text)) out.push(set(o.id, 'TEXT', [...new TextEncoder().encode(o.text ?? '')]))
  // The range before the value: the engine clamps the value to it, so a changed range takes the value again.
  const ranged = hasRange(o.kind) && (before ? before.min !== o.min || before.max !== o.max : o.min !== undefined || o.max !== undefined)
  if (ranged) {
    const range = rangeOf(o)
    out.push(set(o.id, 'RANGE', [...le(range.min, 4), ...le(range.max, 4)]))
  }
  if (hasPoints(o.kind) && (before ? before.points !== o.points : o.points !== undefined)) out.push(set(o.id, 'POINTS', le(o.points ?? CHART_POINTS, 2)))
  if (hasPoints(o.kind)) {
    if ((before?.span ?? 0) !== (o.span ?? 0)) out.push(set(o.id, 'SPAN', le(o.span ?? 0, 2)))
    if ((before?.fit ?? false) !== (o.fit ?? false)) out.push(set(o.id, 'FIT', [o.fit ? 1 : 0]))
    if ((before?.axes ?? false) !== (o.axes ?? false)) out.push(set(o.id, 'AXES', [o.axes ? 1 : 0]))
    if ((before?.oneScale ?? false) !== (o.oneScale ?? false)) out.push(set(o.id, 'ONE_SCALE', [o.oneScale ? 1 : 0]))
  }
  if (hasValue(o.kind) && (!before || ranged || before.value !== o.value)) out.push(set(o.id, 'VALUE', le(o.value ?? valueRange(o).min, 4)))
  if (hasShape(o.kind)) {
    for (const p of Object.keys(SHAPE) as ShapeProp[]) {
      const value = o[p]
      if (value !== undefined && (!before || before[p] !== value)) out.push(set(o.id, SHAPE[p], le(value, 2)))
      else if (value === undefined && before?.[p] !== undefined) out.push(set(o.id, SHAPE[p], []))
    }
  }
  for (const p of lookOf(o.kind)) {
    const value = o[p]
    if (value !== undefined && (!before || before[p] !== value)) out.push(set(o.id, LOOK[p].prop, lookBytes(p, value)))
    else if (value === undefined && before?.[p] !== undefined) out.push(set(o.id, LOOK[p].prop, []))
  }
  return out
}

const makeCommands = (o: ScreenObject): ScreenCommand[] => [
  { command: 'ADD', args: { id: o.id, type: typeValue(o.kind), parent: o.kind === 'screen' ? 0 : o.parent! } },
  ...propCommands(o),
]

/** The commands that make every object, then SHOW `shown` (absent: the start screen). */
export const buildCommands = (s: ProjectScreens, shown?: number): ScreenCommand[] => {
  const show = objectOf(s, shown)?.kind === 'screen' ? shown : startScreen(s)?.id
  return [...s.objects.flatMap(makeCommands), ...(show !== undefined ? [{ command: 'SHOW' as const, args: { id: show } }] : [])]
}

/**
 * The commands that turn the board's objects from `prev` into `next` and show `shown`; `'rebuild'` only when an existing
 * ID changed kind or parent. Resets (size, colours, font) use 0-byte SET; removing the shown screen switches to another
 * existing screen first when one exists.
 */
export const diffCommands = (prev: ProjectScreens, next: ProjectScreens, shownBefore: number | undefined, shown: number | undefined): ScreenCommand[] | 'rebuild' => {
  if (prev.heapBytes !== next.heapBytes || prev.refreshHz !== next.refreshHz) return 'rebuild'
  const before = new Map(prev.objects.map((o) => [o.id, o]))
  const after = new Map(next.objects.map((o) => [o.id, o]))
  for (const o of prev.objects) {
    const n = after.get(o.id)
    if (!n) continue
    if (n.kind !== o.kind || n.parent !== o.parent) return 'rebuild'
  }
  const out: ScreenCommand[] = []
  const show = objectOf(next, shown)?.kind === 'screen' ? shown : startScreen(next)?.id
  const shownRemoved = shownBefore !== undefined && !after.has(shownBefore)
  const switchedEarly = shownRemoved && show !== undefined && before.has(show)
  if (switchedEarly) out.push({ command: 'SHOW', args: { id: show } })
  // A removed widget inside a removed parent goes with it.
  for (const o of prev.objects) if (!after.has(o.id) && !(o.parent !== undefined && !after.has(o.parent) && before.has(o.parent))) out.push({ command: 'REMOVE', args: { id: o.id } })
  for (const o of next.objects) {
    const b = before.get(o.id)
    out.push(...(b ? propCommands(o, b) : makeCommands(o)))
  }
  if (show !== undefined && !switchedEarly && (show !== shownBefore || !before.has(show))) out.push({ command: 'SHOW', args: { id: show } })
  return out
}

/* ---- the render adapter and the record ---- */

/** The display the screens are drawn on: the first device with the DISPLAY contract (the board's or the project's). */
export const screenDisplay = (devices: readonly DeviceInfo[]): DeviceInfo | undefined =>
  devices.find((d) => d.board === undefined && d.type?.contracts.includes('DISPLAY'))

/** The devices the display needs on the board, each after those it uses (its config's device fields: the SPI bus), itself last. */
export const displayChain = (devices: readonly DeviceInfo[], display: DeviceInfo): DeviceInfo[] => {
  const chain: DeviceInfo[] = []
  const visit = (device: DeviceInfo) => {
    if (chain.includes(device)) return
    for (const field of device.type?.config?.fields ?? []) {
      const used = field.type === 'device' ? devices.find((d) => d.id === device.config[field.id]) : undefined
      if (used) visit(used)
    }
    chain.push(device)
  }
  visit(display)
  return chain
}

/** The display's own configured orientation (set, else the descriptor's default), as 0..3. */
export const displayOrientation = (display: DeviceInfo): ScreenRotation => {
  const raw = display.config.orientation ?? display.type?.config?.fields.find((f) => f.id === 'orientation')?.default
  const value = typeof raw === 'string' ? bundledEnumValue('sys_display_orientation_e', raw) : typeof raw === 'number' ? raw : 0
  return (isRotation(value) ? value : 0)
}

/** Effective rotation for `s` on `display`: project override if set, else the display's own orientation. */
export const effectiveRotation = (s: ProjectScreens, display: DeviceInfo): ScreenRotation => s.rotation ?? displayOrientation(display)

/** The display's size in px as LVGL lays it out: its glass's width and height (set, else the descriptor's), turned by `rotation` (absent: the display's own orientation; 90 and 270 swap them). */
export const displaySize = (display: DeviceInfo, rotation?: ScreenRotation): Size => {
  // A field left at its default is not in the config: the descriptor's default is what the board gets.
  const num = (id: string) => {
    const value = display.config[id] ?? display.type?.config?.fields.find((f) => f.id === id)?.default
    return typeof value === 'number' ? value : 0
  }
  const orientation = rotation ?? displayOrientation(display)
  const turned = orientation % 2 === 1
  return turned ? { w: num('height'), h: num('width') } : { w: num('width'), h: num('height') }
}

/** A call of `command` with `args`, as a ServiceCall of the catalog. */
export type ScreenCall = { readonly service: string; readonly command: string; readonly args?: FieldValues }

/** No device (`SYS_DEVICE_ID_NONE`): RENDER INSTALL's touch for a screen without one. */
const deviceNone = (): number => bundledEnumValue('device_id', 'SYS_DEVICE_ID_NONE')

/** What RENDER INSTALL takes besides the devices: the range and the default its descriptor gives the pool and the refresh rate. */
export const renderLimits = (catalog: ServiceCatalog) => {
  const of = (id: string) => {
    const { min, max, default: usual } = catalog.service(RENDER).commands.get('INSTALL')!.write!.args!.fields.find((f) => f.id === id)!
    return { min: min!, max: max!, default: usual as number }
  }
  return { heapBytes: of('heap_bytes'), refreshHz: of('refresh_hz') }
}

/** What the render adapter is installed with: the project's, else the descriptor's. */
export const renderSettings = (catalog: ServiceCatalog, s: ProjectScreens): { readonly heapBytes: number; readonly refreshHz: number } => {
  const limits = renderLimits(catalog)
  return { heapBytes: s.heapBytes ?? limits.heapBytes.default, refreshHz: s.refreshHz ?? limits.refreshHz.default }
}

/** The screens with one of the adapter's settings; the descriptor's default is not kept. */
export const setRenderSetting = (catalog: ServiceCatalog, s: ProjectScreens, key: 'heapBytes' | 'refreshHz', value: number): ProjectScreens => {
  const { [key]: _was, ...rest } = s
  return value === renderLimits(catalog)[key].default ? rest : { ...rest, [key]: value }
}

/**
 * The render adapter started afresh on `display`: RESET (it removes every object, `RENDER_EV_RESET`; nothing when it is
 * empty), INSTALL with the pool and the refresh rate of `s`, its rotation when it has one, START.
 */
export const renderStartCalls = (catalog: ServiceCatalog, display: number, s: ProjectScreens): ScreenCall[] => {
  const { heapBytes, refreshHz } = renderSettings(catalog, s)
  return [
    { service: RENDER, command: 'RESET' },
    { service: RENDER, command: 'INSTALL', args: { display, touch: deviceNone(), heap_bytes: heapBytes, refresh_hz: refreshHz } },
    ...(s.rotation !== undefined ? [{ service: RENDER, command: 'ROTATION', args: { rotation: s.rotation } }] : []),
    { service: RENDER, command: 'START' },
  ]
}

export const screenCalls = (commands: readonly ScreenCommand[]): ScreenCall[] => commands.map((c) => ({ service: SCREEN, command: c.command, args: c.args }))

/** The id of the screens' record (`SYS_ACTIONS_ID_SCREENS`). */
export const screensRecordId = (): number => bundledEnumValue('settings_record', 'SYS_ACTIONS_ID_SCREENS')

/** The record of the project's screens: the render adapter started on `display` (with any project rotation), every object made, the start screen shown. */
export const screensSection = (catalog: ServiceCatalog, s: ProjectScreens, display: number): Section => ({
  id: screensRecordId(),
  frames: [...renderStartCalls(catalog, display, s), ...screenCalls(buildCommands(s))]
    .map((c) => requestFrame(serviceCall(catalog, c.service, c.command, c.args, 'write').request)),
})

/* ---- LVGL's look (lv_theme_default.c, lv_conf.h) ---- */

/** `LV_DPI_DEF` of the board's LVGL (`sys_render/lvgl_impl/lv_conf.h`, from `firmware.json`). */
export const LVGL_DPI = getFirmware().lvgl.dpi

/** The default theme's primary (`lv_palette_main(LV_PALETTE_BLUE)`), secondary (`LV_PALETTE_RED`, as `lv_display.c` starts it) and grey (`lv_palette_lighten(LV_PALETTE_GREY, 2)`). */
const PRIMARY = '#2196f3'
const SECONDARY = '#f44336'
const GREY = '#e0e0e0'

/** `LV_DPX_CALC(LV_DPI_DEF, n)` (lv_display.h). */
const dpx = (n: number): number => (n === 0 ? 0 : Math.max(Math.floor((LVGL_DPI * n + 80) / 160), 1))

/**
 * What the default theme (light) gives a display `width` px wide, in px and colours: a screen's background and text, a
 * container's (a plain object's "card" style), a bar's. Its size class: small up to 320 px, medium below 720, large after.
 */
export const lvglLook = (width: number) => {
  const size = width <= 320 ? 'small' : width < 720 ? 'medium' : 'large'
  return {
    screen: { background: '#f5f5f5', color: '#212121' },
    font: { size: 14, lineHeight: 16 },
    // LVGL's `theme->styles.card` sets `text_color = theme->color_text` directly on containers, so containers start from dark text rather than inheriting the screen's.
    container: { background: '#ffffff', color: '#212121', border: dpx(2), borderColor: '#e0e0e0', radius: dpx(size === 'large' ? 12 : 8), pad: dpx(size === 'large' ? 24 : size === 'medium' ? 20 : 16) },
    // The track: the primary at 20 % on the screen's background, and that as one colour (what a colour dial shows).
    bar: { color: PRIMARY, track: 'rgba(33, 150, 243, 0.2)', trackShown: '#cbe2f5' },
    // `arc_indic` on the main part and the indicator: grey and the primary, rounded; the arc from 135° to 45° clockwise.
    arc: { color: PRIMARY, track: GREY, width: dpx(15), start: 135, sweep: 270 },
    // `led`: its colour (the primary) darkened by its brightness, a glow of its colour.
    led: { color: PRIMARY, glow: dpx(15), spread: dpx(5) },
    // A card (as a container) with `pad_small` and `chart_bg`: 3 grey lines across, 5 down; `chart_series`: the series' line, the primary (a second line's: the secondary), `LV_DPX(3)` wide; `chart_indic`: a dot `LV_DPX(8)` across at each point.
    chart: { pad: dpx(size === 'large' ? 14 : size === 'medium' ? 12 : 10), line: GREY, rows: 3, columns: 5, color: PRIMARY, color2: SECONDARY, lineWidth: dpx(3), point: dpx(8) },
  }
}

/**
 * The default text colour and font object `id` gets when unset, 1:1 with LVGL's default theme:
 * `font` inherits through screens and containers; `textColor` inherits into labels from their parent, while LVGL's
 * `card` style resets a container's own default text colour to `look.container.color`.
 */
export const inheritedText = (s: ProjectScreens, id: number, look: ReturnType<typeof lvglLook>): { readonly color: string; readonly font: number } => {
  const o = objectOf(s, id)
  let color: string | undefined = o?.kind === 'container' || o?.kind === 'screen' ? look.container.color : undefined
  let font: number | undefined
  const seen = new Set<number>()
  if (o) seen.add(o.id)
  for (let p = objectOf(s, o?.parent); p && (color === undefined || font === undefined); p = objectOf(s, p.parent)) {
    if (seen.has(p.id)) break
    seen.add(p.id)
    if (color === undefined) color = p.textColor ?? (p.kind === 'container' ? look.container.color : undefined)
    font ??= p.font
  }
  return { color: color ?? look.screen.color, font: font ?? look.font.size }
}

/** The background colour shown for object `id` while its own `bgColor` is unset (a label is transparent over its parent). */
export const effectiveBackground = (s: ProjectScreens, id: number, look: ReturnType<typeof lvglLook>): string => {
  const o = objectOf(s, id)
  if (!o || o.kind === 'screen') return look.screen.background
  if (o.kind === 'container' || o.kind === 'chart') return look.container.background
  if (o.kind === 'bar') return look.bar.trackShown
  if (o.kind === 'arc') return look.arc.track
  const parent = objectOf(s, o.parent)
  if (!parent) return look.screen.background
  return parent.bgColor ?? (parent.kind === 'container' ? look.container.background : look.screen.background)
}

/** A widget's own size (its class's `width_def`, `height_def`; no `w`: its parent's width); undefined for a label, which takes its text's. */
export const defaultSize = (kind: ScreenKind): { readonly w?: number; readonly h: number } | undefined => widgetOf(kind)?.size

/** Reads the screens of a project file; whatever is not readable is left out. */
export const readScreens = (data: unknown): ProjectScreens | undefined => {
  if (typeof data !== 'object' || data === null || !Array.isArray((data as { objects?: unknown }).objects)) return undefined
  const raw = data as { objects: unknown[]; start?: unknown; rotation?: unknown; heapBytes?: unknown; refreshHz?: unknown }
  const num = (v: unknown) => (Number.isInteger(v) ? (v as number) : undefined)
  const spanNum = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 && (v as number) <= CHART_SPAN_MAX ? (v as number) : undefined)
  const shapeNum = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= RADIUS_ROUND ? (v as number) : undefined)
  const objects: ScreenObject[] = []
  for (const o of raw.objects) {
    if (typeof o !== 'object' || o === null) continue
    const r = o as Record<string, unknown>
    if (!Number.isInteger(r.id) || (r.id as number) < 1 || typeof r.name !== 'string' || !['screen', ...WIDGET_KINDS].includes(r.kind as string)) continue
    if (objects.some((e) => e.id === r.id)) continue
    const kind = r.kind as ScreenKind
    if (kind !== 'screen' && !objects.some((p) => p.id === r.parent && (p.kind === 'screen' || p.kind === 'container'))) continue
    const look = Object.fromEntries(lookOf(kind).map((p) => [p, p === 'font' ? (screenFonts().some((f) => f.px === r.font) ? r.font : undefined) : isColor(r[p]) ? r[p] : undefined]))
    const bindings = readBindings(r.bindings)
    const textTemplate = kind === 'label' ? readTextTemplate(r.textTemplate) : undefined
    const fields = {
      x: num(r.x), y: num(r.y), w: num(r.w), h: num(r.h), text: typeof r.text === 'string' ? r.text : undefined, parent: kind === 'screen' ? undefined : num(r.parent),
      ...(hasValue(kind) ? { value: num(r.value) } : {}), ...(hasRange(kind) ? { min: num(r.min), max: num(r.max) } : {}), ...(hasPoints(kind) ? { points: num(r.points), span: spanNum(r.span), fit: r.fit === true || undefined, axes: r.axes === true || undefined, oneScale: r.oneScale === true || undefined } : {}), ...look,
      ...(hasShape(kind) ? { radius: shapeNum(r.radius), borderWidth: shapeNum(r.borderWidth) } : {}),
      bindings, textTemplate,
    }
    objects.push({ id: r.id as number, kind, name: r.name, ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) })
  }
  const start = num(raw.start)
  const rotation = isRotation(raw.rotation) ? raw.rotation : undefined
  const limits = renderLimits(bundledServiceCatalog())
  const setting = (key: 'heapBytes' | 'refreshHz') => {
    const value = num(raw[key])
    return value !== undefined && value >= limits[key].min && value <= limits[key].max ? { [key]: value } : {}
  }
  return {
    objects,
    ...setting('heapBytes'),
    ...setting('refreshHz'),
    ...(start !== undefined && objects.some((o) => o.id === start && o.kind === 'screen') ? { start } : {}),
    ...(rotation !== undefined ? { rotation } : {}),
  }
}
