/*
 * The remote's widgets, each a JSON file (`widgets/widget_*.json`; the desktop app adds those of its `remote-widgets` folder).
 * A widget is data, never code: its channels, its props, the HTML it is drawn from and its CSS. What it does is told by
 * attributes in the HTML, which the app acts on (WidgetView.tsx):
 *
 *   data-drag="x:right y:up"   a drag over the element sets the channels to where the pointer is (right, left, up, down)
 *   data-inset="0.18"          with data-drag: how far from its edges the ends of the travel are, as part of its size
 *   data-toggle="on"           a press flips the channel
 *   data-hold="on"             the channel is on while the element is pressed
 *   data-entry="value"         a field for the channel's value: Enter sends what is typed, leaving it or Esc puts the board's back
 *   data-choice="value:list"   a list of values with names, which the prop `list` has (`Off=0, Low=50`): the one picked is sent
 *   data-text="value"          the element's text is the channel's value; `value:from`, `value:to`: the value at that end of its range
 *   data-prop="caption"        the element's text is the prop's
 *   data-chart="a b"           on a canvas: the channels' values over time, a line each (chart.ts), by the props `seconds` (the time it
 *                              shows), `fit` (the scale fits the values) or `min` and `max`, and `color-<channel>`
 *
 * The widget's root carries the state for the CSS: `--<channel>` (its place, 0 to 1), `data-<channel>` (it is on: past its
 * middle), `data-held-<channel>` (the user has hold of it), `data-empty-<channel>` (it
 * has no value), `--p-<prop>` (a colour, a number) and `data-p-<prop>` (a switch that is on, a choice). A file that is not one is refused
 * with why: it may come from anyone, so its HTML is held to the elements and attributes below.
 */

const KIND = 'remote-widget'

/** `axis` rests in its middle, `level` at its start unless its binding has a default; `flag` is off or on; `text` is a value as it is, shown or entered, `line` a number over time. */
export type ChannelKind = 'axis' | 'level' | 'flag' | 'text' | 'line'

export interface WidgetChannel {
  readonly id: string
  readonly label: string
  /** `control` writes a variable (and shows what the board has), `show` only shows. */
  readonly dir: 'control' | 'show'
  readonly kind: ChannelKind
  /** A control that goes back to rest when it is let go; a prop's id: when that switch is on. */
  readonly spring?: boolean | string
}

export type PropValue = string | number | boolean

export interface WidgetProp {
  readonly id: string
  readonly label: string
  readonly type: 'text' | 'number' | 'switch' | 'color' | 'choice'
  readonly default: PropValue
  readonly options?: readonly { readonly value: string; readonly label: string }[]
  readonly min?: number
  readonly max?: number
}

export interface WidgetDef {
  readonly id: string
  readonly label: string
  readonly icon: string
  readonly help: string
  /** The size it starts with and its least, in cells. */
  readonly size: { readonly w: number; readonly h: number; readonly minW: number; readonly minH: number }
  readonly channels: readonly WidgetChannel[]
  readonly props: readonly WidgetProp[]
  readonly html: string
  readonly css: string
}

export type ReadWidget = { readonly ok: true; readonly widget: WidgetDef } | { readonly ok: false; readonly error: string }

const ID = /^[a-z][a-z0-9_-]*$/
const TAGS = new Set(['div', 'span', 'p', 'b', 'i', 'svg', 'g', 'path', 'circle', 'rect', 'line', 'text', 'canvas'])
const ATTRIBUTES = new Set(['class', 'viewBox', 'preserveAspectRatio', 'd', 'cx', 'cy', 'r', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'rx', 'ry', 'width', 'height', 'pathLength', 'transform',
  'data-drag', 'data-inset', 'data-toggle', 'data-hold', 'data-entry', 'data-choice', 'data-text', 'data-prop', 'data-chart'])
const TOKEN = /<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z][a-zA-Z0-9-]*="[^"<>]*")*)\s*(\/?)>|[^<>]+/y

/** What the HTML has that a widget may not; undefined when it is fine. */
export const markupProblem = (html: string): string | undefined => {
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < html.length) {
    const at = TOKEN.lastIndex
    const token = TOKEN.exec(html)
    if (!token) return `its HTML is not readable at "${html.slice(at, at + 20)}"`
    const [, , tag, attributes = ''] = token
    if (tag === undefined) continue
    if (!TAGS.has(tag)) return `its HTML has <${tag}>`
    for (const [, name] of attributes.matchAll(/([a-zA-Z][a-zA-Z0-9-]*)="/g)) if (!ATTRIBUTES.has(name!)) return `its HTML has the attribute ${name}`
  }
  return undefined
}

/** CSS that would load something, or hide that it does. */
const styleProblem = (css: string): string | undefined => (/url\s*\(|@import|image-set|\\/i.test(css) ? 'its CSS loads something or has a backslash' : undefined)

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isCells = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1

const DEFAULT_TYPE = { text: 'string', number: 'number', switch: 'boolean', color: 'string', choice: 'string' } as const

const isChannel = (c: unknown): c is WidgetChannel => isObject(c) && isText(c.id) && ID.test(c.id) && isText(c.label)
  && (c.dir === 'control' || c.dir === 'show') && ['axis', 'level', 'flag', 'text', 'line'].includes(c.kind as string)
  && !(c.dir === 'control' && c.kind === 'line') && ['undefined', 'boolean', 'string'].includes(typeof c.spring)

const isProp = (p: unknown): p is WidgetProp => isObject(p) && isText(p.id) && ID.test(p.id) && isText(p.label)
  && typeof p.type === 'string' && p.type in DEFAULT_TYPE && typeof p.default === DEFAULT_TYPE[p.type as WidgetProp['type']]
  && (p.type !== 'choice' || (Array.isArray(p.options) && p.options.every((o) => isObject(o) && isText(o.value) && isText(o.label)) && p.options.some((o) => (o as { value: string }).value === p.default)))

/** The channels an attribute names: `x:right y:up`, `on`. */
export const channelsNamed = (attribute: string): string[] => attribute.split(/\s+/).filter(Boolean).map((part) => part.split(':')[0]!)

/** The values a list names, as its prop has them: `Off=0, Low=50`; one without a name is its own. */
export const choicesOf = (list: string): readonly { readonly name: string; readonly value: string }[] => list.split(',').flatMap((part) => {
  const at = part.lastIndexOf('=')
  const value = part.slice(at + 1).trim()
  const name = at < 0 ? value : part.slice(0, at).trim()
  return value === '' ? [] : [{ name: name || value, value }]
})

/** Which of the choices the board's value is (`text`: as the widget shows it), by its number for one; -1: none. */
export const choiceAt = (choices: ReturnType<typeof choicesOf>, text: string): number => {
  const same = choices.findIndex((c) => c.value === text)
  // The value is shown in five digits.
  return same >= 0 || text.trim() === '' ? same : choices.findIndex((c) => Math.abs(Number(c.value) - Number(text)) <= Math.abs(Number(text)) * 1e-4)
}

/** A widget file as a widget, or why it is none. */
export const readWidget = (json: unknown): ReadWidget => {
  const no = (error: string): ReadWidget => ({ ok: false, error })
  if (!isObject(json) || json.kind !== KIND || json.schemaVersion !== 1) return no('it is not a remote widget')
  const { id, label, icon, help, size, channels, props = [], html, css } = json
  if (!isText(id) || !ID.test(id) || !isText(label) || !isText(icon) || !isText(help)) return no('it needs an id, a label, an icon and a help')
  if (!isObject(size) || !isCells(size.w) || !isCells(size.h) || !isCells(size.minW) || !isCells(size.minH) || size.minW > size.w || size.minH > size.h) return no('its size is not readable')
  if (!Array.isArray(channels) || !channels.every(isChannel)) return no('its channels are not readable')
  if (!Array.isArray(props) || !props.every(isProp)) return no('its props are not readable')
  if (!isText(html) || typeof css !== 'string') return no('it needs its HTML and its CSS')
  const ids = channels.map((c) => c.id)
  if (new Set(ids).size !== ids.length || new Set(props.map((p) => p.id)).size !== props.length) return no('two of its channels or props share an id')
  const spring = channels.find((c) => typeof c.spring === 'string' && !props.some((p) => p.id === c.spring && p.type === 'switch'))
  if (spring) return no(`channel ${spring.id} springs by a switch it does not have`)
  const problem = markupProblem(html) ?? styleProblem(css)
  if (problem) return no(problem)
  for (const [, action, value] of html.matchAll(/data-(drag|toggle|hold|entry|choice|text|chart|prop)="([^"]*)"/g)) {
    const unknown = channelsNamed(value!).find((name) => !(action === 'prop' ? props.some((p) => p.id === name) : ids.includes(name)))
    if (unknown) return no(`data-${action} names ${unknown}, which it does not have`)
    if (action !== 'entry' && action !== 'choice') continue
    const [id, list] = value!.split(':')
    if (!channels.some((c) => c.id === id && c.dir === 'control' && c.kind === 'text')) return no(`data-${action} names ${id}, which is no control of kind text`)
    if (action === 'choice' && !props.some((p) => p.id === list && p.type === 'text')) return no('data-choice names no text prop with its list')
  }
  return { ok: true, widget: { id, label, icon, help, size: size as unknown as WidgetDef['size'], channels, props, html, css } }
}

export interface WidgetLibrary {
  readonly widgets: ReadonlyMap<string, WidgetDef>
  /** The files that are no widgets, each with why. */
  readonly problems: readonly string[]
}

/** The library of these files; a later one with the id of an earlier takes its place. */
export const widgetLibrary = (files: readonly { readonly source: string; readonly json: unknown }[]): WidgetLibrary => {
  const widgets = new Map<string, WidgetDef>()
  const problems: string[] = []
  for (const { source, json } of files) {
    const read = readWidget(json)
    if (read.ok) widgets.set(read.widget.id, read.widget)
    else problems.push(`${source}: ${read.error}.`)
  }
  return { widgets, problems }
}

const FILES = import.meta.glob<unknown>('./widgets/widget_*.json', { eager: true, import: 'default' })

/** The widgets the app ships with. */
export const bundledWidgetFiles = Object.entries(FILES).map(([source, json]) => ({ source, json }))
