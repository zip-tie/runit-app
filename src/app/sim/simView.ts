import type { SimControl, SimControlSpec, SimDeviceSpec, SimDeviceType, SimSide } from '@backend'

/** A value of a control as the user reads it: in its unit (10000 of 1/1000 V is "10 V"), or a word for one that is only on or off. */
export const simText = (control: SimControl): string => {
  if (control.unit !== '') return `${simValue(control)} ${control.unit}`
  if (control.min !== 0 || control.max !== 1) return String(simValue(control))
  if (numberOf(control) !== undefined) return control.value ? 'High' : 'Low'
  return control.value ? 'On' : 'Off'
}

export const simValue = ({ value, scale }: Pick<SimControl, 'value' | 'scale'>): number => value / scale

/** What the user typed, as the board takes it: whole steps of 1/scale. */
export const simRaw = (control: SimControl, typed: number): number => Math.min(control.max, Math.max(control.min, Math.round(typed * control.scale)))

/** The step of a control's field and slider, in its unit: a power of ten, some hundreds of them in the range, none finer than the board takes. */
export const simStep = ({ min, max, scale }: Pick<SimControl, 'min' | 'max' | 'scale'>): number =>
  Math.max(1 / scale, 10 ** Math.floor(Math.log10((max - min) / scale / 100)))

/** A control's id without its device: "level_4" of "0.level_4". */
const keyOf = (control: SimControl): string => control.id.slice(control.id.indexOf('.') + 1)

/** The number a control's id ends with: of a pin or of a channel, as its device's descriptor says. */
const numberOf = (control: SimControl): number | undefined => {
  const end = /_(\d+)$/.exec(control.id)
  return end ? Number(end[1]) : undefined
}

const sideOf = (control: SimControl): SimSide => (control.kind === 'output' || control.kind === 'display' ? 'output' : control.driven ? 'driven' : 'set')

const N = '{n}'
const PIN = '{pin}'

const hasKey = (control: SimControl, key: string): boolean => {
  const n = numberOf(control)
  return keyOf(control) === (n === undefined ? key : key.replace(N, String(n)).replace(PIN, String(n)))
}

const fits = (control: SimControl, spec: SimControlSpec): boolean =>
  hasKey(control, spec.key) && (spec.side === undefined || spec.side === sideOf(control))

/** One control in its group: `name` as the group calls it, `about` the project's word for its pin. */
export interface SimRow {
  readonly control: SimControl
  readonly name: string
  readonly about?: string
  readonly slider: boolean
}

export interface SimSection {
  readonly title: string
  readonly help?: string
  readonly rows: readonly SimRow[]
}

/** The project's word for a pin of a device: its name, or the device that uses it. */
export type PinAbout = (device: number, pin: number) => string | undefined

/**
 * A device's controls in the groups of its descriptor, a group with no control left out. In a group the controls of no number come
 * first, then the others by number, those of one number in the descriptor's order. What no group names is in the last one, "Other",
 * so nothing the board has is hidden; of a device with no descriptor, that is all.
 */
export const simSections = (controls: readonly SimControl[], spec: SimDeviceSpec | undefined, about: PinAbout = () => undefined): readonly SimSection[] => {
  const left = new Set(controls)
  const row = (control: SimControl, of?: SimControlSpec): SimRow => {
    const n = numberOf(control)
    const word = n !== undefined && of?.key.includes(PIN) ? about(control.device, n) : undefined
    left.delete(control)
    return { control, name: of?.label?.replace(N, String(n)) ?? control.name, ...(word ? { about: word } : {}), slider: of?.control === 'slider' && sideOf(control) === 'set' }
  }
  const byNumber = (a: SimRow, b: SimRow) => (numberOf(a.control) ?? -1) - (numberOf(b.control) ?? -1)
  const sections = (spec?.groups ?? []).flatMap((group): SimSection[] => {
    const rows = group.controls.flatMap((of) => controls.filter((control) => fits(control, of)).map((control) => row(control, of))).sort(byNumber)
    const section = (title: string, own: readonly SimRow[]): SimSection => ({ title, ...(group.help ? { help: group.help } : {}), rows: own })
    if (!group.title.includes(N)) return rows.length > 0 ? [section(group.title, rows)] : []
    const numbers = [...new Set(rows.map((r) => numberOf(r.control)))]
    return numbers.map((n) => section(group.title.replace(N, String(n)), rows.filter((r) => numberOf(r.control) === n)))
  })
  const rest = [...left].map((control) => row(control)).sort(byNumber)
  return rest.length > 0 ? [...sections, { title: sections.length > 0 ? 'Other' : 'Controls', rows: rest }] : sections
}

/** What stands beside a device's name in the list: the values its descriptor names, else how many controls it has. */
export const simSummary = (controls: readonly SimControl[], spec: SimDeviceSpec | undefined): string => {
  const shown = (spec?.summary ?? []).flatMap((key) => controls.filter((control) => hasKey(control, key)))
  return shown.length > 0 ? shown.map(simText).join(' · ') : controls.length === 1 ? '1 control' : `${controls.length} controls`
}

export interface SimDevice {
  readonly device: number
  readonly name: string
  readonly controls: readonly SimControl[]
  readonly spec?: SimDeviceSpec
}

export interface SimCategory {
  readonly category: string
  readonly devices: readonly SimDevice[]
}

const OTHER = 'other'

/** The devices that have simulated hardware, under the project's names for them, by the category of their type; `label`: a category's heading, their order. */
export const simCategories = (controls: readonly SimControl[], nameOf: (device: number) => string | undefined, typeOf: (typeId: number) => SimDeviceType, label: (category: string) => string): readonly SimCategory[] => {
  const devices = new Map<number, SimControl[]>()
  for (const control of controls) {
    const own = devices.get(control.device)
    if (own) own.push(control)
    else devices.set(control.device, [control])
  }
  const categories = new Map<string, SimDevice[]>()
  for (const [device, own] of devices) {
    const { type, spec } = typeOf(own[0]!.type)
    const category = type?.category ?? OTHER
    const entry = { device, name: nameOf(device) ?? type?.label ?? `Device ${device}`, controls: own, ...(spec ? { spec } : {}) }
    categories.set(category, [...(categories.get(category) ?? []), entry])
  }
  return [...categories].map(([category, own]) => ({ category, devices: own })).sort((a, b) => label(a.category).localeCompare(label(b.category)))
}

/** The picture of a device that is a display, among the controls of the whole board. */
export const simDisplay = (controls: readonly SimControl[], device: number): SimControl | undefined =>
  controls.find((control) => control.device === device && control.kind === 'display')

/** Why a display has no picture; `present`: the board has the display, so its simulation is one that does not send pictures. */
export const noPictureText = (present: boolean): string => present
  ? 'The board has this display, but its simulation was built before displays had a picture. In runit-esp run: python tests/qemu/run.py, then connect again.'
  : 'The simulated board has no display yet: Write or Live puts it there.'

/** The controls of one pin of a device, among the device's: those its descriptor gives to a pin. */
export const simPinControls = (controls: readonly SimControl[], spec: SimDeviceSpec | undefined, pin: number): readonly SimControl[] =>
  controls.filter((control) => numberOf(control) === pin && spec?.groups.some((group) => group.controls.some((of) => of.key.includes(PIN) && hasKey(control, of.key))))
