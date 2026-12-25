import { findVariable, flattenVariables } from '@engine'
import type { Project, Value, ValueType, ValueVariable, VariableWrite } from '@engine'
import { INTEGER_RANGE, pathOf } from '../code/variables'
import type { LiveValue } from '../run/live'

/*
 * The one access to the running program's variables from outside it: the remote's widgets, its keys and gamepad, and whoever asks
 * by name. A variable is named by the path the user reads (`motor.speed`, `grid1[2]`); an element of an array by its position
 * after it (`gains[1]`). A value goes in and out as JSON has it: a number, true / false, a text, a list.
 *
 *   remoteVariables, findRemote   what there is, by name
 *   accept                        a value as a write of the variable, or why it cannot be
 *   given, changesOf              what the board sent, as JSON has it; what of it is new
 *   WriteQueue                    the writes on their way: the newest of each variable, one batch at a time
 */

export interface RemoteVariable {
  readonly name: string
  readonly id: string
  readonly type: ValueType
  /** Elements; of a text, its bytes. */
  readonly count: number
  /** The element the name asks for; undefined: the whole variable. */
  readonly element?: number
  /** False for a constant and for one that is read only for the app: the board refuses a write. */
  readonly writable: boolean
}

export type RemoteValue = number | boolean | string | readonly (number | boolean)[]

/** Whether the app may write a variable at run time. */
export const isWritable = (v: ValueVariable): boolean => v.writable !== false && v.protected !== true

const remoteOf = (program: Project, v: ValueVariable, element?: number): RemoteVariable => {
  const name = pathOf(program.variables, v.id)!
  return { name: element === undefined ? name : `${name}[${element}]`, id: v.id, type: v.type, count: element === undefined ? v.count : 1, ...(element === undefined ? {} : { element }), writable: isWritable(v) }
}

/** Every value of the program, whole. */
export const remoteVariables = (program: Project): RemoteVariable[] =>
  flattenVariables(program.variables).flatMap((v) => (v.kind === 'value' ? [remoteOf(program, v)] : []))

/** The variable, or an array's element, of this name. */
export const findRemote = (program: Project, name: string): RemoteVariable | undefined => {
  const whole = remoteVariables(program).find((v) => v.name === name)
  if (whole) return whole
  const [, array, at] = /^(.+)\[(\d+)\]$/.exec(name) ?? []
  const of = array === undefined ? undefined : remoteVariables(program).find((v) => v.name === array)
  return of && of.type !== 'str' && Number(at) < of.count ? { ...of, name, element: Number(at), count: 1 } : undefined
}

/** The variable a widget is bound to, by its id; undefined when the program has it no more. */
export const remoteById = (program: Project, id: string, element?: number): RemoteVariable | undefined => {
  const v = findVariable(program.variables, id)
  return v?.kind === 'value' && (element ?? 0) < v.count ? remoteOf(program, v, element) : undefined
}

export type Accepted = { readonly ok: true; readonly write: VariableWrite } | { readonly ok: false; readonly error: string }

/** `value` as a write of `variable`: held to its type, never bent into it (a caller's mistake is said, not guessed). */
export const accept = (variable: RemoteVariable, value: unknown): Accepted => {
  const { name, type, count, element } = variable
  const no = (error: string): Accepted => ({ ok: false, error: `${name} ${error}` })
  const yes = (v: Value): Accepted => ({ ok: true, write: { variable: variable.id, value: v, ...(element === undefined ? {} : { element }) } })
  if (!variable.writable) return no('is read only.')
  if (type === 'str') {
    if (typeof value !== 'string') return no('takes a text.')
    const bytes = new TextEncoder().encode(value)
    if (bytes.length > count) return no(`holds ${count} bytes, the text has ${bytes.length}.`)
    // The whole text is written, the rest of it zero: nothing of a longer one before it stays.
    const all = new Uint8Array(count)
    all.set(bytes)
    return yes(all)
  }
  const list = Array.isArray(value) ? (value as unknown[]) : [value]
  if (list.length === 0 || list.length > count) return no(count === 1 ? 'takes one value.' : `takes 1 to ${count} values.`)
  const range = INTEGER_RANGE[type]
  for (const item of list) {
    if (type === 'bool') { if (typeof item !== 'boolean') return no('takes true or false.') }
    else if (typeof item !== 'number' || !Number.isFinite(item)) return no('takes a number.')
    else if (range && (!Number.isInteger(item) || item < range[0] || item > range[1])) return no(`takes a whole number from ${range[0]} to ${range[1]}.`)
  }
  return yes((list.length === 1 ? list[0] : list) as Value)
}

/** What a user typed as the value they mean, for `accept`: a number with a comma or a point, a bool by its words. */
export const typed = (type: ValueType, text: string): unknown => {
  if (type === 'str') return text
  const word = text.trim().toLowerCase()
  if (type === 'bool') return ['true', 'on', '1'].includes(word) ? true : ['false', 'off', '0'].includes(word) ? false : text
  return word === '' ? text : Number(word.replace(',', '.'))
}

/** The board's value of a variable (or its element) as JSON has it; undefined while there is none. */
export const given = (variable: Pick<RemoteVariable, 'element'>, value: LiveValue | undefined): RemoteValue | undefined => {
  if (value === undefined) return undefined
  if (value instanceof Uint8Array) {
    const end = value.indexOf(0)
    return new TextDecoder().decode(end < 0 ? value : value.subarray(0, end))
  }
  if (variable.element === undefined) return value as RemoteValue
  return Array.isArray(value) ? (value as readonly (number | boolean)[])[variable.element] : variable.element === 0 ? (value as number | boolean) : undefined
}

/** The values that are not those `told` last, by name, and `told` with them; undefined when none is. */
export const changesOf = (told: Map<string, RemoteValue>, variables: readonly RemoteVariable[], read: (variable: RemoteVariable) => RemoteValue | undefined): Record<string, RemoteValue> | undefined => {
  const news: Record<string, RemoteValue> = {}
  for (const v of variables) {
    const value = read(v)
    if (value === undefined || JSON.stringify(value) === JSON.stringify(told.get(v.name))) continue
    told.set(v.name, value)
    news[v.name] = value
  }
  return Object.keys(news).length > 0 ? news : undefined
}

/* ---- a control's place and its value ---- */

/** The value at `place` (0 to 1) between `from` and `to`, as the variable's type takes it. */
export const valueAt = (type: ValueType, place: number, { from, to }: { readonly from: number; readonly to: number }): number | boolean => {
  if (type === 'bool') return place >= 0.5
  const n = from + (to - from) * place
  const range = INTEGER_RANGE[type]
  return range ? Math.min(range[1], Math.max(range[0], Math.round(n))) : n
}

/** The place of a value between `from` and `to`, 0 to 1; undefined when it is no number. */
export const placeOf = (value: RemoteValue | undefined, { from, to }: { readonly from: number; readonly to: number }): number | undefined => {
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value !== 'number' || !Number.isFinite(value) || from === to) return undefined
  return Math.min(1, Math.max(0, (value - from) / (to - from)))
}

/** How far apart the values of a control are: its own step, else 1 for a whole number and 100 to 1000 steps from end to end for a float; undefined for a bool. */
export const stepOf = (type: ValueType, { from, to, step }: { readonly from: number; readonly to: number; readonly step?: number }): number | undefined => {
  if (type === 'bool' || from === to) return undefined
  return step ?? (INTEGER_RANGE[type] ? 1 : 10 ** Math.floor(Math.log10(Math.abs(to - from) / 100) + 1e-9))
}

/** The place of the step's multiple nearest to `place`. The ends and the place at `rest` stay reachable, whatever the step. */
export const snapped = (place: number, { from, to }: { readonly from: number; readonly to: number }, step: number, rest: number): number => {
  if (place <= 0 || place >= 1 || place === rest) return place
  const value = Math.round((from + (to - from) * place) / step) * step
  return Math.min(1, Math.max(0, (value - from) / (to - from)))
}

/* ---- the writes on their way ---- */

/** Two batches are this far apart at least, ms: a pass of the program takes the last value of what came before it. */
export const WRITE_EVERY_MS = 20
/** A batch the board did not take is tried this often, then given up. */
export const WRITE_TRIES = 3

/**
 * Writes to the board, the newest value of each variable: while one batch is under way, what comes in waits, and a value that a
 * newer one replaced is never sent. A batch that fails is sent again (a stick's way back to rest must arrive), but for what was
 * replaced meanwhile. `write` resolves when its value, or a newer one, is on the board.
 */
export class WriteQueue {
  private waiting = new Map<string, VariableWrite>()
  private round: { promise: Promise<void>; resolve: () => void; reject: (why: unknown) => void } | undefined
  private running = false

  constructor(
    private readonly send: (writes: readonly VariableWrite[]) => Promise<void>,
    private readonly pause: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) }),
  ) {}

  write(writes: readonly VariableWrite[]): Promise<void> {
    if (writes.length === 0) return Promise.resolve()
    for (const w of writes) this.waiting.set(`${w.variable}[${w.element ?? ''}]`, w)
    if (!this.round) {
      let resolve = () => {}
      let reject: (why: unknown) => void = () => {}
      const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no })
      this.round = { promise, resolve, reject }
    }
    const { promise } = this.round
    if (!this.running) void this.run()
    return promise
  }

  private async run(): Promise<void> {
    this.running = true
    while (this.round) {
      const { resolve, reject } = this.round
      this.round = undefined
      let batch = this.waiting
      this.waiting = new Map()
      for (let tries = 1; ; tries++) {
        try {
          await this.send([...batch.values()])
          resolve()
          break
        } catch (failure) {
          if (tries === WRITE_TRIES) { reject(failure); break }
          await this.pause(WRITE_EVERY_MS)
          batch = new Map([...batch].filter(([key]) => !this.waiting.has(key)))
          if (batch.size === 0) { resolve(); break }
        }
      }
      await this.pause(WRITE_EVERY_MS)
    }
    this.running = false
  }
}
