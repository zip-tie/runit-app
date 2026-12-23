import type { SimControl } from '@backend'

/** A value of a control as the user reads it: in its unit (10000 of 1/1000 V is "10 V"), or a word for one that is only on or off. */
export const simText = (control: SimControl): string => {
  if (control.unit !== '') return `${simValue(control)} ${control.unit}`
  if (control.min !== 0 || control.max !== 1) return String(simValue(control))
  if (pinOf(control) !== undefined) return control.value ? 'High' : 'Low'
  return control.value ? 'On' : 'Off'
}

export const simValue = ({ value, scale }: Pick<SimControl, 'value' | 'scale'>): number => value / scale

/** What the user typed, as the board takes it: whole steps of 1/scale. */
export const simRaw = (control: SimControl, typed: number): number => Math.min(control.max, Math.max(control.min, Math.round(typed * control.scale)))

/** The pin of a control, on a device with pins: the number its ID ends with ("0.level_4"). */
const pinOf = (control: SimControl): number | undefined => {
  const end = /_(\d+)$/.exec(control.id)
  return end ? Number(end[1]) : undefined
}

const byPin = (a: SimControl, b: SimControl): number => (pinOf(a) ?? Number.MAX_SAFE_INTEGER) - (pinOf(b) ?? Number.MAX_SAFE_INTEGER)

export interface SimGroup {
  readonly device: number
  readonly name: string
  readonly controls: readonly SimControl[]
}

/** The controls of each device by pin, the ones of no pin last, under the project's name for it; `only`: of that device, or of one pin of it. */
export const simGroups = (controls: readonly SimControl[], nameOf: (device: number) => string | undefined, only: { readonly device?: number; readonly pin?: number } = {}): readonly SimGroup[] => {
  const groups = new Map<number, SimControl[]>()
  for (const control of controls) {
    if (only.device !== undefined && control.device !== only.device) continue
    if (only.pin !== undefined && pinOf(control) !== only.pin) continue
    const group = groups.get(control.device)
    if (group) group.push(control)
    else groups.set(control.device, [control])
  }
  return [...groups].map(([device, own]) => ({ device, name: nameOf(device) ?? `Device ${device}`, controls: own.sort(byPin) }))
}
