import { bundledEnumValue, bundledLimit, requestFrame, serviceCall } from '@backend'
import widgetsSpec from '../ui-specs/widgets.json'
import type { FieldValues, ServiceCatalog } from '@backend'
import { doneKey, isSlotFormat, locate, outputKey, SLOT_FORMAT_WIRE, TEMPLATE_DECIMALS_MAX, templateBytes, templateRuns, variableKey } from '@engine'
import type { Catalog, CompileResult, Project, SlotFormat, SlotOf, TemplateOf, ValueKind, ValueType, Variable } from '@engine'
import { blockName, blockPinName, pinsOf } from '../code/blocks'
import { VARIABLE_DRAG_TYPE } from '../code/VariablesExplorer'
import { pathOf } from '../code/variables'
import type { BoardView } from '../project/projectFile'
import { boardKey } from './boardTwins'
import { valuePropOf } from './screens'
import type { ProjectScreens, ScreenKind, ScreenObject } from './screens'

/*
 * VM-to-screen bindings & text templates, pure:
 *   - ScreenSource: a VM variable (scalar, string, or static element idx of an array), a block output pin, or a block's
 *     When done, of the program of the screens' own board or (`board`) of another linked board's: that one sets the
 *     widget, by a binding with the id of the screens' board (`BoundScreens`).
 *   - PropertyBinding: direct binding of one ScreenSource to any single-value widget property (X, Y, WIDTH, HEIGHT,
 *     VALUE, POINTS, colours, FONT, TEXT) in `latest` or `every` mode.
 *   - TextTemplate: formatted label text (`{0}`, `{1}` slots in project JSON -> compiled on wire to 0xFF markers +
 *     packed `vm_screen_slot_t` array + UTF-8 bytes for `VM_SCREEN` `BIND_TEMPLATE`; `{}` never reaches the board).
 */

/** DataTransfer MIME type for dragging any VM source (variable, array element, or block output) onto a widget property or template. */
export const SCREEN_SOURCE_DRAG_TYPE = 'application/x-runit-screen-source'

/** How changes of a bound value are sent by the board (`vm_screen_mode_e`). */
export type BindMode = 'latest' | 'every'

/** Every single-value screen property that can be bound to a VM source (`sys_screen_prop_e`, all except RANGE). */
export type BindProp =
  | 'x' | 'y' | 'w' | 'h'
  | 'value' | 'value2' | 'points' | 'text'
  | 'textColor' | 'bgColor' | 'borderColor' | 'indicatorColor' | 'indicatorColor2' | 'font'

/** Maps an app property key to its firmware `SYS_SCREEN_PROP_<NAME>` suffix (loaded from `ui-specs/widgets.json`). */
export const BIND_PROP_ENUM: Readonly<Record<BindProp, string>> =
  widgetsSpec.bindProps as Readonly<Record<BindProp, string>>

/**
 * What a widget property or template slot reads from a running VM program: of the screens' own board, or of `board`
 * (its id).
 */
export type ScreenSource = (
  | { readonly kind: 'variable'; readonly id: string; readonly idx?: number }
  | { readonly kind: 'output'; readonly block: string; readonly pin: number }
  | { readonly kind: 'done'; readonly block: string }
) & { readonly board?: number }

/** Another board's program as a screen reads it: the board's id, the program and the board's name. */
export interface OtherProgram {
  readonly board: number
  readonly program: Project
  readonly name: string
}

/** The program `source` reads and, for another board's, that board's name; undefined when that one is not known. */
const programOf = (own: Project, source: ScreenSource, others: readonly OtherProgram[]): { readonly program: Project; readonly name?: string } | undefined =>
  source.board === undefined ? { program: own } : others.find((o) => o.board === source.board)

/** Direct binding of one VM source to a single-value widget property. */
export interface PropertyBinding {
  readonly source: ScreenSource
  /** Absent: `defaultBindMode(o, prop)` (`every` for the values of a chart without a time, `latest` for everything else). */
  readonly mode?: BindMode
}

/** One formatted slot inside a label's text template. */
export type TemplateSlot = SlotOf<ScreenSource>

const pad2 = (n: number): string => String(n).padStart(2, '0')

/** The seconds since 1970 where the board's dates begin and end: the years 1 to 9999 (`vm_text.c`). */
const DATE_SECONDS = [-62135596800, 253402300800] as const

/** Seconds as the board shows a slot of any format but `number` (`vm_text.c`). */
export const formatSlotSeconds = (seconds: number, format: Exclude<SlotFormat, 'number'>): string => {
  if (!Number.isFinite(seconds) || Math.abs(seconds) > 1e15) return '--'
  if (format === 'duration') {
    const t = Math.floor(Math.abs(seconds))
    return `${seconds < 0 ? '-' : ''}${Math.floor(t / 3600)}:${pad2(Math.floor(t / 60) % 60)}:${pad2(t % 60)}`
  }
  const day = ((Math.floor(seconds) % 86400) + 86400) % 86400
  const short = `${pad2(Math.floor(day / 3600))}:${pad2(Math.floor(day / 60) % 60)}`
  if (format === 'time') return `${short}:${pad2(day % 60)}`
  if (format === 'time_short') return short
  if (seconds < DATE_SECONDS[0] || seconds >= DATE_SECONDS[1]) return '--'
  const at = new Date(Math.floor(seconds) * 1000)
  const date = `${pad2(at.getUTCDate())}.${pad2(at.getUTCMonth() + 1)}.${String(at.getUTCFullYear()).padStart(4, '0')}`
  return format === 'date' ? date : `${date} ${short}`
}

/** Formatted label text with `{0}`, `{1}`, ... tokens referencing `slots[i]`. */
export interface TextTemplate extends TemplateOf<ScreenSource> {
  readonly mode?: BindMode
}

/** A selectable VM source in the Screens view: its identity, readable names, type and live telemetry key. */
export interface ScreenSourceInfo {
  readonly source: ScreenSource
  readonly key: string
  /** Short leaf name (e.g. `temp`, `gains[1]`, `Result`). */
  readonly name: string
  /** Full path/qualified name (e.g. `sensor.temp`, `PID.Result`). */
  readonly label: string
  /** The block's name, for a block's output or its When done. */
  readonly block?: string
  readonly type?: ValueType
  /** Key into `LiveView` (`variableKey`, `outputKey`, `doneKey`). */
  readonly liveKey: string
}

/** One `VM_SCREEN` wire call (`BIND` or `BIND_TEMPLATE`). */
export interface ScreenBindingCall {
  readonly service: 'VM_SCREEN'
  readonly command: 'BIND' | 'BIND_TEMPLATE'
  readonly args: FieldValues
}

const VM_SCREEN = 'VM_SCREEN'

/** The board's binding & template limits from `vm_screen_adapter/Kconfig.runit`. */
export const bindingLimits = () => ({
  binds: bundledLimit('VM_SCREEN_BINDS_MAX'),
  templates: bundledLimit('VM_SCREEN_TEMPLATES_MAX'),
  slots: bundledLimit('VM_SCREEN_TEMPLATE_SLOTS_MAX'),
  templateText: bundledLimit('VM_SCREEN_TEMPLATE_TEXT_MAX'),
})

/** Default update mode for a widget property: `every` for a chart with a point for each value (one over a time looks at the value itself), `latest` for everything else. */
export const defaultBindMode = ({ kind, span }: Pick<ScreenObject, 'kind' | 'span'>, prop: BindProp): BindMode =>
  kind === 'chart' && (prop === 'value' || prop === 'value2') && !span ? 'every' : 'latest'

/** Stable string key for a `ScreenSource`. */
export const sourceKey = (s: ScreenSource): string =>
  `${s.board !== undefined ? `b${s.board}:` : ''}${s.kind === 'variable' ? `v:${s.id}:${s.idx ?? 0}` : s.kind === 'output' ? `o:${s.block}:${s.pin}` : `d:${s.block}`}`

export const sameSource = (a: ScreenSource | undefined, b: ScreenSource | undefined): boolean =>
  a !== undefined && b !== undefined && sourceKey(a) === sourceKey(b)

/**
 * Telemetry key for a `ScreenSource` (`LiveView`): one of another board's program is its key there under `boardKey`
 * (boardTwins.ts).
 */
export const sourceLiveKey = (s: ScreenSource): string =>
  `${s.board !== undefined ? boardKey(s.board) : ''}${s.kind === 'variable' ? variableKey(s.id) : s.kind === 'output' ? outputKey(s.block, s.pin) : doneKey(s.block)}`

/** Maps a block pin's `ValueKind` to the `ValueType` the board creates for its owned output object. */
const pinValueType = (kind: ValueKind): ValueType =>
  kind === 'float' || kind === 'any' ? 'f32' : kind === 'int' ? 'i32' : kind === 'text' ? 'str' : 'bool'

/**
 * Every bindable VM source in `program`: scalar/string variables (and array elements) + block outputs and When done;
 * then those of the `others`' programs, each marked with its `board` and its label under the board's name.
 */
export const listScreenSources = (program: Project, catalog: Catalog, others: readonly OtherProgram[] = []): ScreenSourceInfo[] => [
  ...programSources(program, catalog),
  ...others.flatMap((o) => programSources(o.program, catalog, o.board).map((i) => ({ ...i, label: `${o.name}: ${i.label}`, liveKey: sourceLiveKey(i.source) }))),
]

const programSources = (program: Project, catalog: Catalog, board?: number): ScreenSourceInfo[] => {
  const mark = board === undefined ? {} : { board }
  const out: ScreenSourceInfo[] = []
  const walk = (list: readonly Variable[], prefix: string) => {
    for (const v of list) {
      const full = prefix ? `${prefix}.${v.name}` : v.name
      if (v.kind === 'folder') {
        walk(v.children, full)
      } else if (v.kind === 'value') {
        if (v.type === 'str' || v.count <= 1) {
          const source: ScreenSource = { kind: 'variable', id: v.id, ...mark }
          out.push({ source, key: sourceKey(source), name: v.name, label: full, type: v.type, liveKey: variableKey(v.id) })
        } else {
          for (let i = 0; i < v.count; i++) {
            const source: ScreenSource = { kind: 'variable', id: v.id, idx: i, ...mark }
            out.push({ source, key: sourceKey(source), name: `${v.name}[${i}]`, label: `${full}[${i}]`, type: v.type, liveKey: variableKey(v.id) })
          }
        }
      }
    }
  }
  walk(program.variables, '')
  for (const block of program.blocks) {
    const bName = blockName(catalog, program.blocks, block.id)
    const pins = pinsOf(catalog, block)
    for (const p of pins?.outputs ?? []) {
      const pinLabel = blockPinName(catalog, block, p.index)
      const source: ScreenSource = { kind: 'output', block: block.id, pin: p.index, ...mark }
      out.push({
        source,
        key: sourceKey(source),
        name: pinLabel,
        label: `${bName}.${pinLabel}`,
        block: bName,
        type: pinValueType(p.pin.value),
        liveKey: outputKey(block.id, p.index),
      })
    }
    const doneLabel = blockPinName(catalog, block, 'eno')
    const doneSource: ScreenSource = { kind: 'done', block: block.id, ...mark }
    out.push({
      source: doneSource,
      key: sourceKey(doneSource),
      name: doneLabel,
      label: `${bName}.${doneLabel}`,
      block: bName,
      type: 'bool',
      liveKey: doneKey(block.id),
    })
  }
  return out
}

/**
 * Human-readable name for a `ScreenSource` (`sensor.temp`, `gains[2]`, `PID.Out`; another board's under its name:
 * `Pump: sensor.temp`).
 */
export const screenSourceLabel = (own: Project, catalog: Catalog, source: ScreenSource, others: readonly OtherProgram[] = []): string => {
  const of = programOf(own, source, others)
  if (!of) return 'a value of a board that is not linked'
  const label = sourceLabelIn(of.program, catalog, source)
  return of.name !== undefined ? `${of.name}: ${label}` : label
}

const sourceLabelIn = (program: Project, catalog: Catalog, source: ScreenSource): string => {
  if (source.kind === 'variable') {
    const base = pathOf(program.variables, source.id) ?? 'missing variable'
    const found = locate(program.variables, source.id)?.variable
    if (found?.kind === 'value' && found.type !== 'str' && found.count > 1 && source.idx !== undefined) {
      return `${base}[${source.idx}]`
    }
    return base
  }
  const block = program.blocks.find((b) => b.id === source.block)
  if (!block) return 'removed block'
  const bName = blockName(catalog, program.blocks, block.id)
  const pName = blockPinName(catalog, block, source.kind === 'done' ? 'eno' : source.pin)
  return `${bName}.${pName}`
}

/**
 * The `ValueType` of a `ScreenSource`, or undefined when the target no longer exists (or the other board's program is
 * not known).
 */
export const screenSourceType = (own: Project, catalog: Catalog, source: ScreenSource, others: readonly OtherProgram[] = []): ValueType | undefined => {
  const program = programOf(own, source, others)?.program
  if (!program) return undefined
  if (source.kind === 'variable') {
    const found = locate(program.variables, source.id)?.variable
    return found?.kind === 'value' ? found.type : undefined
  }
  const block = program.blocks.find((b) => b.id === source.block)
  if (!block) return undefined
  if (source.kind === 'done') return 'bool'
  const pin = pinsOf(catalog, block)?.outputs[source.pin]?.pin
  return pin ? pinValueType(pin.value) : undefined
}

/** Default decimal places for a slot based on its VM type: 1 for floats, 0 for integers/bools/strings. */
export const defaultSlotDecimals = (type: ValueType | undefined): number => (type === 'f32' ? 1 : 0)

/* ---- drag & drop ---- */

export const setDragSource = (dt: DataTransfer, source: ScreenSource, label: string) => {
  dt.setData(SCREEN_SOURCE_DRAG_TYPE, JSON.stringify(source))
  dt.setData('text/plain', label)
  if (source.kind === 'variable' && source.board === undefined) dt.setData(VARIABLE_DRAG_TYPE, source.id)
}

export const hasDragSource = (dt: DataTransfer): boolean =>
  dt.types.includes(SCREEN_SOURCE_DRAG_TYPE) || dt.types.includes(VARIABLE_DRAG_TYPE)

export const readDragSource = (dt: DataTransfer): ScreenSource | undefined => {
  const raw = dt.getData(SCREEN_SOURCE_DRAG_TYPE)
  if (raw) {
    try {
      return readSource(JSON.parse(raw))
    } catch {
      return undefined
    }
  }
  const varId = dt.getData(VARIABLE_DRAG_TYPE)
  return varId ? { kind: 'variable', id: varId } : undefined
}

/* ---- template helpers & preview ---- */

/** Whether `o` has any VM binding or text template. */
export const hasBindings = (o: ScreenObject): boolean =>
  (o.bindings !== undefined && Object.keys(o.bindings).length > 0) ||
  (o.textTemplate !== undefined && o.textTemplate.slots.length > 0)

/* ---- compilation to VM_SCREEN wire frames ---- */

/**
 * Screens a program sets: its own board's (`board` absent: `CMD_SRC_SELF`, the sources with no board) or another
 * board's (`board` its id, `name` its name, `by` the id of the program's board: only the sources marked with that one; the
 * rest are other programs').
 */
export interface BoundScreens {
  readonly screens: ProjectScreens | undefined
  readonly board?: number
  readonly name?: string
  readonly by?: number
}

/** The screens the program of `view`'s board sets: its own, and each other board's (their sources of this board). */
export const programScreens = (view: Pick<BoardView, 'id' | 'screens' | 'boards'>): BoundScreens[] => [
  { screens: view.screens },
  ...view.boards.map((b) => ({ screens: b.part.screens, board: b.id, name: b.name, by: view.id })),
]

/** `source` as its own program names it: without the mark of its board. */
export const unmarked = (source: ScreenSource): ScreenSource => {
  if (source.board === undefined) return source
  const { board: _board, ...rest } = source
  return rest
}

/** Every source bound on object `o`: its properties' and its template's. */
export const sourcesOf = (o: ScreenObject): ScreenSource[] => [
  ...Object.values(o.bindings ?? {}).flatMap((b) => (b ? [b.source] : [])),
  ...(o.textTemplate?.slots.map((s) => s.source) ?? []),
]

/** The screens with every source of board `from` marked `to`; the same object when there is none. */
export const renumberSources = (screens: ProjectScreens, from: number, to: number): ProjectScreens => {
  const move = (source: ScreenSource): ScreenSource => (source.board === from ? { ...source, board: to } : source)
  if (!screens.objects.some((o) => sourcesOf(o).some((s) => s.board === from))) return screens
  return {
    ...screens,
    objects: screens.objects.map((o) => ({
      ...o,
      ...(o.bindings ? { bindings: Object.fromEntries(Object.entries(o.bindings).map(([prop, b]) => [prop, b && { ...b, source: move(b.source) }])) } : {}),
      ...(o.textTemplate ? { textTemplate: { ...o.textTemplate, slots: o.textTemplate.slots.map((s) => ({ ...s, source: move(s.source) })) } } : {}),
    })),
  }
}

const boardValue = (board: number | undefined): number => board ?? bundledEnumValue('cmd_src', 'CMD_SRC_SELF')

/**
 * Whether the program that sets `target` has `source`: on its own screens one with no board, on another board's one
 * marked with its.
 */
const setBy = (target: BoundScreens, source: ScreenSource): boolean => source.board === target.by

const modeValue = (mode: BindMode): number =>
  bundledEnumValue('vm_screen_mode_e', mode === 'every' ? 'VM_SCREEN_MODE_EVERY' : 'VM_SCREEN_MODE_LATEST')

const propValue = (kind: ScreenKind, prop: BindProp): number =>
  bundledEnumValue('sys_screen_prop_e', `SYS_SCREEN_PROP_${prop === 'value' ? valuePropOf(kind) : BIND_PROP_ENUM[prop]}`)

/** Resolves a `ScreenSource` to the board's `{ obj_id, idx }` in a compiled program. */
export const resolveSourceRef = (result: CompileResult, source: ScreenSource): { readonly obj_id: number; readonly idx: number } | undefined => {
  if (source.kind === 'variable') {
    const objId = result.ids.variables.get(source.id)
    return objId === undefined ? undefined : { obj_id: objId, idx: source.idx ?? 0 }
  }
  const blockObjs = result.ids.outputs.get(source.block)
  if (!blockObjs) return undefined
  const objId = source.kind === 'done' ? blockObjs.eno : blockObjs.out[source.pin]
  return objId === undefined ? undefined : { obj_id: objId, idx: 0 }
}

/**
 * Compiles a `TextTemplate` into the binary tail for `VM_SCREEN` `BIND_TEMPLATE`:
 * `slot_n` packed `vm_screen_slot_t` (6 bytes each: u16 obj_id LE, u16 idx LE, u8 decimals, u8 format) followed by UTF-8 bytes
 * where every `{i}` token becomes a single `0xFF` (`TEMPLATE_SLOT_MARK`) byte. Returns `undefined` when empty, invalid,
 * or any slot cannot be resolved.
 */
export const compileTemplatePayload = (
  template: TextTemplate,
  result: CompileResult,
  program?: Project,
  catalog?: Catalog,
): { readonly slot_n: number; readonly data: number[] } | undefined => {
  const limits = bindingLimits()
  const slotBytes: number[] = []
  const shown = templateRuns(template.text).flatMap((run) => (run.kind === 'slot' ? [run.slot] : []))
  for (const n of shown) {
    const slot = template.slots[n]
    const ref = slot && resolveSourceRef(result, slot.source)
    if (!slot || !ref) return undefined
    const fallbackDec = program && catalog ? defaultSlotDecimals(screenSourceType(program, catalog, slot.source)) : 0
    const decimals = Math.max(0, Math.min(TEMPLATE_DECIMALS_MAX, slot.decimals ?? fallbackDec))
    slotBytes.push(ref.obj_id & 0xff, (ref.obj_id >> 8) & 0xff, ref.idx & 0xff, (ref.idx >> 8) & 0xff, decimals, SLOT_FORMAT_WIRE[slot.format ?? 'number'])
  }
  const text = templateBytes(template.text)
  if (shown.length < 1 || shown.length > limits.slots || text.length > limits.templateText) return undefined
  return { slot_n: shown.length, data: [...slotBytes, ...text] }
}

/** Whether the board has screens, as `SCREEN SHOWN` answers: one is always shown once they are made. An answer that says nothing counts as yes. */
export const hasScreens = (answer: unknown): boolean => (answer as { readonly id?: unknown } | null | undefined)?.id !== 0

/**
 * Those of `targets` whose board has no screens. `ask`: what `SCREEN SHOWN` answers on a target's board; a board that is not
 * reached counts as one that has them, as its values are sent once it is.
 */
export const withoutScreens = async (targets: readonly BoundScreens[], ask: (target: BoundScreens) => Promise<unknown>): Promise<BoundScreens[]> => {
  const have = await Promise.all(targets.map((target) => ask(target).then(hasScreens, () => true)))
  return targets.filter((_, i) => !have[i])
}

/** What the toolbar says of the screens (`missing`) a running program sets nothing on, as their boards do not have them. */
export const missingScreensNote = (missing: readonly BoundScreens[]): { readonly text: string; readonly title: string } | undefined => {
  if (missing.length === 0) return undefined
  if (missing.some((target) => target.board === undefined)) {
    return { text: 'The screens are not on the board: Write sends them', title: 'The board does not have the screens of the project, so the program sets nothing on them: Write sends them' }
  }
  const names = missing.map((target) => target.name).join(', ')
  return { text: `No screens on ${names} yet: write them there, then run again`, title: `The screens of the project are not on ${names}, so this program sets nothing on them. Write them there, then run this program again.` }
}

/**
 * Builds all `VM_SCREEN` (`BIND` and `BIND_TEMPLATE`) service calls of a program compiled as `result` for the screens it sets
 * (`targets`, `BoundScreens`): a template only when all its slots are that program's (`screenProblems` says when they are not).
 */
export const screenBindingCalls = (
  targets: readonly BoundScreens[],
  result: CompileResult,
  program?: Project,
  catalog?: Catalog,
): ScreenBindingCall[] => {
  if (!result.ok) return []
  const calls: ScreenBindingCall[] = []
  for (const target of targets) {
    if (!target.screens) continue
    const board = boardValue(target.board)
    for (const o of target.screens.objects) {
      const template = o.kind === 'label' && o.textTemplate && o.textTemplate.slots.length > 0 ? o.textTemplate : undefined
      if (template && template.slots.every((slot) => setBy(target, slot.source))) {
        const compiled = compileTemplatePayload({ ...template, slots: template.slots.map((slot) => ({ ...slot, source: unmarked(slot.source) })) }, result, program, catalog)
        if (compiled) {
          calls.push({
            service: VM_SCREEN,
            command: 'BIND_TEMPLATE',
            args: {
              board,
              widget_id: o.id,
              mode: modeValue(template.mode ?? 'latest'),
              slot_n: compiled.slot_n,
              data: compiled.data,
            },
          })
        }
      }
      if (!o.bindings) continue
      for (const [rawProp, binding] of Object.entries(o.bindings)) {
        if (!binding || !setBy(target, binding.source)) continue
        const prop = rawProp as BindProp
        if (prop === 'text' && template) continue
        const ref = resolveSourceRef(result, unmarked(binding.source))
        if (!ref) continue
        calls.push({
          service: VM_SCREEN,
          command: 'BIND',
          args: {
            obj_id: ref.obj_id,
            idx: ref.idx,
            board,
            widget_id: o.id,
            prop: propValue(o.kind, prop),
            mode: modeValue(binding.mode ?? defaultBindMode(o, prop)),
          },
        })
      }
    }
  }
  return calls
}

/**
 * What is wrong with the values a program sets on the screens (`targets`, `BoundScreens`): one the program no longer has, a
 * label the board takes no template of, more of them than the board keeps (a template takes a binding's place too).
 */
export const bindingProblems = (targets: readonly BoundScreens[], program: Project, catalog: Catalog): string[] => {
  const limits = bindingLimits()
  const problems: string[] = []
  let binds = 0
  let templates = 0
  for (const target of targets) {
    for (const o of target.screens?.objects ?? []) {
      const name = target.name === undefined ? o.name : `${o.name} on ${target.name}`
      const template = o.kind === 'label' && o.textTemplate && o.textTemplate.slots.length > 0 ? o.textTemplate : undefined
      const own = template?.slots.every((slot) => setBy(target, slot.source)) ? template : undefined
      const bound = Object.entries(o.bindings ?? {}).flatMap(([prop, b]) => (b && setBy(target, b.source) && !(prop === 'text' && template) ? [b.source] : []))
      const sources = [...bound, ...(own?.slots.map((slot) => slot.source) ?? [])]
      if (sources.some((source) => !hasValue(program, catalog, unmarked(source)))) problems.push(`${name} shows a value the program does not have any more: choose another one, or take it off.`)
      if (own && own.slots.length > limits.slots) problems.push(`${name}: its text shows ${own.slots.length} values, the board takes ${limits.slots}.`)
      if (own && templateBytes(own.text).length > limits.templateText) problems.push(`${name}: its text is longer than ${limits.templateText} bytes.`)
      if (own) templates++
      binds += bound.length + (own ? 1 : 0)
    }
  }
  if (templates > limits.templates) problems.push(`${templates} labels show values in their text, the board keeps ${limits.templates}: take some off.`)
  if (binds > limits.binds) problems.push(`The screens show ${binds} values of the program, the board keeps ${limits.binds}: take some off.`)
  return problems
}

/** Whether `program` has the value `source` names: a variable's (that element of it), a block's output or its When done. */
const hasValue = (program: Project, catalog: Catalog, source: ScreenSource): boolean => {
  if (screenSourceType(program, catalog, source) === undefined) return false
  const found = source.kind === 'variable' ? locate(program.variables, source.id)?.variable : undefined
  return !(found?.kind === 'value' && found.type !== 'str' && source.kind === 'variable' && (source.idx ?? 0) >= found.count)
}

/** Encoded wire frames for all screen bindings (`VM_SCREEN` `BIND` / `BIND_TEMPLATE`), sent after `VM OPEN`. */
export const screenBindingFrames = (
  serviceCatalog: ServiceCatalog,
  screens: readonly BoundScreens[],
  result: CompileResult,
  program?: Project,
  blockCatalog?: Catalog,
): Uint8Array[] => {
  if (!serviceCatalog.services.get(VM_SCREEN)) return []
  return screenBindingCalls(screens, result, program, blockCatalog).map((c) =>
    requestFrame(serviceCall(serviceCatalog, c.service, c.command, c.args, 'write').request),
  )
}

/* ---- persistence (projectFile) ---- */

const isMode = (v: unknown): v is BindMode => v === 'latest' || v === 'every'

export const readSource = (data: unknown): ScreenSource | undefined => {
  if (typeof data !== 'object' || data === null) return undefined
  const r = data as Record<string, unknown>
  const source = readOwnSource(r)
  return source && Number.isInteger(r.board) ? { ...source, board: r.board as number } : source
}

const readOwnSource = (r: Record<string, unknown>): ScreenSource | undefined => {
  if (r.kind === 'variable' && typeof r.id === 'string' && r.id.length > 0) {
    const idx = Number.isInteger(r.idx) && (r.idx as number) >= 0 ? (r.idx as number) : undefined
    return idx !== undefined && idx > 0 ? { kind: 'variable', id: r.id, idx } : { kind: 'variable', id: r.id }
  }
  if (r.kind === 'output' && typeof r.block === 'string' && r.block.length > 0 && Number.isInteger(r.pin) && (r.pin as number) >= 0) {
    return { kind: 'output', block: r.block, pin: r.pin as number }
  }
  if (r.kind === 'done' && typeof r.block === 'string' && r.block.length > 0) {
    return { kind: 'done', block: r.block }
  }
  return undefined
}

export const readBindings = (data: unknown): Readonly<Partial<Record<BindProp, PropertyBinding>>> | undefined => {
  if (typeof data !== 'object' || data === null) return undefined
  const out: Partial<Record<BindProp, PropertyBinding>> = {}
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    if (!(k in BIND_PROP_ENUM) || typeof v !== 'object' || v === null) continue
    const r = v as Record<string, unknown>
    const source = readSource(r.source)
    if (!source) continue
    out[k as BindProp] = isMode(r.mode) ? { source, mode: r.mode } : { source }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export const readTextTemplate = (data: unknown): TextTemplate | undefined => {
  if (typeof data !== 'object' || data === null) return undefined
  const r = data as Record<string, unknown>
  if (typeof r.text !== 'string' || !Array.isArray(r.slots)) return undefined
  const slots: TemplateSlot[] = []
  for (const item of r.slots) {
    if (typeof item !== 'object' || item === null) return undefined
    const s = item as Record<string, unknown>
    const source = readSource(s.source)
    if (!source) return undefined
    const dec = Number.isInteger(s.decimals) && (s.decimals as number) >= 0 && (s.decimals as number) <= TEMPLATE_DECIMALS_MAX
      ? (s.decimals as number)
      : undefined
    const format = isSlotFormat(s.format) && s.format !== 'number' ? s.format : undefined
    slots.push({ source, ...(dec !== undefined ? { decimals: dec } : {}), ...(format ? { format } : {}) })
  }
  if (slots.length === 0) return undefined
  return { text: r.text, slots, ...(isMode(r.mode) ? { mode: r.mode } : {}) }
}

/** Signature string of all screen bindings (so `useVm` detects when bindings changed while a program is running). */
export const screenBindingsKey = (targets: readonly BoundScreens[]): string =>
  JSON.stringify(targets.map((t) => [t.board, (t.screens?.objects ?? []).map((o) => [o.id, o.bindings, o.textTemplate])]))
