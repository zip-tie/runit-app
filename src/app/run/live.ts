import { createContext, useContext } from 'react'
import { ID_NONE } from '@engine'
import type { ObjType, ObjectDef, PathStep, TelemetryUpdate, TelemetryValue, WatchPlan } from '@engine'
import type { TwinValues } from '../screens/twin'

/*
 * What the board says of the running program, kept for the screens. The board sends a value when it changes (vm_core.md
 * "Telemetry is the same command"), a block's When done as a flag that is true on the passes it acted. A pass lasts milliseconds,
 * so a pulse that is shown only while it is true cannot be seen: every cell remembers when it was last true and when it last
 * changed, and `active` / `changed` stay true for `holdMs` after that.
 *
 * A cell is named by what it stands for (`variableKey`, `outputKey`, `doneKey` of the engine's `watchPlan`).
 */

/** How the program is started: on its own (Play), with a live view of the flow and the variables (the eye), or with everything the board can say (the bug). */
export type RunMode = 'run' | 'live' | 'debug'

export type LiveValue = TelemetryValue['value']

/** A value and when it came (the app's clock, ms). */
export interface TimedValue {
  readonly at: number
  readonly value: LiveValue
}

/** One node in a live dynamic/pointer object tree reconstructed from VM telemetry (`ADD_OBJECTS` + `DATA`). */
export interface LiveTreeNode {
  readonly id: number
  readonly name: string
  readonly type: ObjType | undefined
  /** Formatted value for leaf nodes (numbers, booleans, strings, scalar arrays). */
  readonly valueText?: string
  /** Children for pointer containers (`ptr`). */
  readonly children?: readonly LiveTreeNode[]
  /** True when this node (or its pointer slot) changed within `holdMs`. */
  readonly changed: boolean
}

/** Short inline summary of a live dynamic object tree for badges (`{3 keys}`, `[4]`, `"hi"`, `42`). */
export const liveTreeSummary = (node: LiveTreeNode): string => {
  if (node.valueText !== undefined) return node.valueText
  const kids = node.children ?? []
  if (kids.length === 0) return '{}'
  const named = kids.some((k) => k.name.length > 0 && !k.name.startsWith('['))
  return named ? `{${kids.length}}` : `[${kids.length}]`
}

/** The step from an object to its child: by name, or by the position an unnamed child (`[2]`) is called by. */
export const childStep = (child: LiveTreeNode): PathStep => {
  const position = /^\[(\d+)\]$/.exec(child.name)
  return position ? { kind: 'index', index: Number(position[1]) } : { kind: 'name', name: child.name }
}

/** The path to every single value an object holds now (`temp`, `motor.speed`), in the board's order. */
export const liveFields = (node: LiveTreeNode, at: readonly PathStep[] = []): (readonly PathStep[])[] =>
  (node.children ?? []).flatMap((child) => {
    const steps = [...at, childStep(child)]
    return child.children ? liveFields(child, steps) : [steps]
  })

const ptrIds = (value: LiveValue): number[] => {
  if (typeof value === 'number') return [value]
  if (Array.isArray(value)) return (value as number[]).filter((n) => typeof n === 'number')
  return []
}

interface Cell {
  value: LiveValue
  /** When the value last changed (the app's clock, ms). */
  changedAt: number
  /** When a boolean was last true. */
  trueAt: number | undefined
}

/** A value as a short text: `true`, `12.5`, `[1, 2, 3, …]`, `"text"`. */
export const liveText = (value: LiveValue): string => {
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(5)))
  if (value instanceof Uint8Array) {
    const end = value.indexOf(0)
    return `"${new TextDecoder().decode(end < 0 ? value : value.subarray(0, end))}"`
  }
  const shown = (value as readonly (number | boolean)[]).slice(0, 4).map((v) => liveText(v)).join(', ')
  return `[${shown}${value.length > 4 ? ', …' : ''}]`
}

/** A partial value (a long value is sent in parts: `start` is the first element) put into what the cell held. */
const merged = (old: LiveValue | undefined, update: TelemetryValue): LiveValue => {
  if (update.start === 0 || old === undefined) return update.value
  const piece = update.value
  if (old instanceof Uint8Array && piece instanceof Uint8Array) {
    const next = new Uint8Array(Math.max(old.length, update.start + piece.length))
    next.set(old)
    next.set(piece, update.start)
    return next
  }
  const before = Array.isArray(old) ? [...old] : [old as number | boolean]
  const part = Array.isArray(piece) ? piece : [piece as number | boolean]
  const pad = typeof part[0] === 'boolean' ? false : 0
  while (before.length < update.start) before.push(pad)
  for (let i = 0; i < part.length; i++) before[update.start + i] = part[i]!
  return before as LiveValue
}

const sameValue = (a: LiveValue, b: LiveValue): boolean => {
  if (a === b) return true
  if (typeof a === 'object' && typeof b === 'object' && a.length === b.length) return Array.from(a as ArrayLike<unknown>).every((v, i) => v === (b as ArrayLike<unknown>)[i])
  return false
}

const NO_HISTORY: readonly TimedValue[] = []

export class LiveValues {
  private cells = new Map<string, Cell>()
  /** Object metadata by wire ID (program arena objects + dynamic heap objects announced via `ADD_OBJECTS`). */
  private objects = new Map<number, { type?: ObjType; name: string }>()
  /** Latest decoded value by wire object ID, including `ptr` child ID lists. */
  private byId = new Map<number, { type?: ObjType; value: LiveValue; changedAt: number }>()
  /** Target key -> wire object ID (from `WatchPlan.targets`), used to walk pointer/dynamic subtrees. */
  private keyToId = new Map<string, number>()
  /** The keys whose every value is kept (`keepTrails`), each the most it keeps, and what they keep. */
  private trailMax: ReadonlyMap<string, number> = new Map()
  private trails = new Map<string, TimedValue[]>()

  constructor(public holdMs: number) {}

  /** Seeds static arena object names/types from the compiled program so static pointer targets show names too. */
  seed(objs: readonly ObjectDef[]): void {
    for (const o of objs) this.objects.set(o.id, { type: o.type, name: o.name ?? '' })
  }

  /** Takes a telemetry update; true when a cell or dynamic object tree changed (so a screen has something to redraw). */
  apply(update: TelemetryUpdate, plan: WatchPlan, now: number): boolean {
    let changed = false
    for (const [id, keys] of plan.targets) {
      for (const k of keys) this.keyToId.set(k, id)
    }
    for (const obj of update.objects) {
      const prev = this.objects.get(obj.id)
      if (!prev || prev.type !== obj.type || prev.name !== obj.name) {
        this.objects.set(obj.id, { type: obj.type, name: obj.name })
        // Slot may have been recycled by a new dynamic object with a different type: drop stale raw bytes.
        this.byId.delete(obj.id)
        changed = true
      }
    }
    for (const incoming of update.values) {
      const prevRaw = this.byId.get(incoming.id)
      const nextRaw = merged(prevRaw?.value, incoming)
      const rawTouched = prevRaw === undefined || !sameValue(prevRaw.value, nextRaw)
      if (rawTouched) {
        this.byId.set(incoming.id, { type: incoming.type ?? prevRaw?.type ?? this.objects.get(incoming.id)?.type, value: nextRaw, changedAt: now })
        changed = true
      }
      if (incoming.type === 'ptr') continue
      for (const key of plan.targets.get(incoming.id) ?? []) {
        const cell = this.cells.get(key)
        const value = merged(cell?.value, incoming)
        // A trail takes every value the board sends, a repeat too: the board sends one only on a pass that wrote it.
        const most = this.trailMax.get(key)
        if (most !== undefined) {
          const trail = this.trails.get(key) ?? []
          trail.push({ at: now, value })
          if (trail.length > most) trail.splice(0, trail.length - most)
          this.trails.set(key, trail)
          changed = true
        }
        const touched = cell === undefined || !sameValue(cell.value, value)
        // The board sends a value again only when it changed, but a repeat of a true flag is still a pulse.
        const pulse = value === true
        if (!touched && !pulse) continue
        this.cells.set(key, { value, changedAt: touched ? now : cell!.changedAt, trueAt: pulse ? now : cell?.trueAt })
        changed = true
      }
    }
    return changed
  }

  /** Reconstructs the live dynamic/pointer object tree hanging off `key` (e.g. an MQTT_RECV output or Reference variable). */
  tree(key: string, now: number): LiveTreeNode | undefined {
    const rootId = this.keyToId.get(key)
    if (rootId === undefined) return undefined
    const rootRaw = this.byId.get(rootId)
    if (!rootRaw) return undefined
    const rootType = rootRaw.type ?? this.objects.get(rootId)?.type
    if (rootType !== 'ptr') return undefined

    const kids = ptrIds(rootRaw.value)
    // Unwrap a 1-slot pointer cell (e.g. MQTT_RECV output or Reference variable) directly to the pointed dynamic root.
    let startId = rootId
    if (kids.length === 1) {
      const target = kids[0]!
      if (target === ID_NONE) return undefined
      startId = target
    } else if (kids.length === 0 || kids.every((id) => id === ID_NONE)) {
      return undefined
    }

    const walk = (id: number, fallbackName: string, depth: number, seen: Set<number>): LiveTreeNode => {
      const meta = this.objects.get(id)
      const raw = this.byId.get(id)
      const type = raw?.type ?? meta?.type
      const name = meta?.name || fallbackName
      const nodeChanged = raw !== undefined && now - raw.changedAt < this.holdMs
      if (type === 'ptr' && raw !== undefined && depth < 8 && !seen.has(id)) {
        seen.add(id)
        const childIds = ptrIds(raw.value)
        const children: LiveTreeNode[] = []
        childIds.forEach((cid, i) => {
          if (cid === ID_NONE) return
          children.push(walk(cid, `[${i}]`, depth + 1, seen))
        })
        seen.delete(id)
        return { id, name, type, children, changed: nodeChanged || children.some((c) => c.changed) }
      }
      return { id, name, type, valueText: raw !== undefined ? liveText(raw.value) : '…', changed: nodeChanged }
    }

    return walk(startId, '', 0, new Set())
  }

  /** Whether an object of the plan has no value here: the board sends one again only when it changes, or is asked for all of them. */
  lacks(plan: Pick<WatchPlan, 'ids'>): boolean {
    return plan.ids.some((id) => !this.byId.has(id))
  }

  value(key: string): LiveValue | undefined {
    return this.cells.get(key)?.value
  }

  /** Keeps every value of each key of `lengths`, at most its number, newest last (a chart's points); the others' trails go. */
  keepTrails(lengths: ReadonlyMap<string, number>): void {
    this.trailMax = new Map(lengths)
    for (const key of [...this.trails.keys()]) if (!lengths.has(key)) this.trails.delete(key)
  }

  /** The values `key` took since its trail was kept, newest last. */
  trail(key: string): readonly LiveValue[] {
    return this.history(key).map((v) => v.value)
  }

  /** The same with when each came. */
  history(key: string): readonly TimedValue[] {
    return this.trails.get(key) ?? NO_HISTORY
  }

  /** A flag that is true now, or was within the hold time: a block that acted. */
  active(key: string, now: number): boolean {
    const cell = this.cells.get(key)
    return cell !== undefined && (cell.value === true || (cell.trueAt !== undefined && now - cell.trueAt < this.holdMs))
  }

  /**
   * A boolean as it is shown: true while it is true and for the hold time after (a router drives one branch true for a single pass
   * and clears it on the next, which a pass of milliseconds would never show), false otherwise; undefined for a cell that is not a
   * boolean or has no value yet.
   */
  flag(key: string, now: number): boolean | undefined {
    const cell = this.cells.get(key)
    return cell === undefined || typeof cell.value !== 'boolean' ? undefined : this.active(key, now)
  }

  /** A value that changed within the hold time. */
  changed(key: string, now: number): boolean {
    const cell = this.cells.get(key)
    return cell !== undefined && now - cell.changedAt < this.holdMs
  }

  /** Milliseconds until the next pulse or change stops showing; undefined when none is showing. */
  nextExpiry(now: number): number | undefined {
    let soonest: number | undefined
    const consider = (at: number | undefined) => {
      if (at === undefined) return
      const left = at + this.holdMs - now
      if (left > 0 && (soonest === undefined || left < soonest)) soonest = left
    }
    for (const cell of this.cells.values()) {
      consider(cell.changedAt)
      if (cell.value !== true) consider(cell.trueAt)
    }
    for (const raw of this.byId.values()) consider(raw.changedAt)
    return soonest
  }

  clear(): void {
    this.cells.clear()
    this.objects.clear()
    this.byId.clear()
    this.keyToId.clear()
    this.trails.clear()
  }
}

/** What a screen reads: the mode being watched and the cells, as of the render. */
export interface LiveView {
  /** The mode of the program on the board while it is watched (`live` or `debug`); undefined otherwise. */
  readonly mode: RunMode | undefined
  /** Objects the board would not follow (too many for its subscription limits). */
  readonly dropped: number
  /** The block the board is parked before, while it is stepped by block (its id in the project). */
  readonly next: string | undefined
  readonly active: (key: string) => boolean
  readonly changed: (key: string) => boolean
  /** A boolean held lit for the hold time after it was true (`LiveValues.flag`); undefined for anything else. */
  readonly flag: (key: string) => boolean | undefined
  /** The value as text, undefined while the board has sent none. */
  readonly text: (key: string) => string | undefined
  /** Live dynamic/pointer object tree hanging off a Reference variable or pointer block output (`MQTT_RECV`). */
  readonly tree: (key: string) => LiveTreeNode | undefined
  /** The watched program's values, as the Screens view's design draws them; undefined while none is watched. */
  readonly design: TwinValues | undefined
  /**
   * The display's twin while the Screens view follows it and the app knows the program on the board (`useVm`'s `twin`): the
   * values bound on the screen the board shows and a chart's points; undefined otherwise.
   */
  readonly screen: TwinValues | undefined
  /** The values a source kept for a chart took (`TwinRequest` `trails`), with when each came. */
  readonly history: (key: string) => readonly TimedValue[]
}

const NO_LIVE: LiveView = { mode: undefined, dropped: 0, next: undefined, active: () => false, changed: () => false, flag: () => undefined, text: () => undefined, tree: () => undefined, design: undefined, screen: undefined, history: () => NO_HISTORY }

export const LiveContext = createContext<LiveView>(NO_LIVE)

/** The live view of the running program (`NO_LIVE` outside a watched run). */
export const useLive = (): LiveView => useContext(LiveContext)
