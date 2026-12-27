import { blockTitle, compactTemplate, resizeText, templateRuns, TEXT_EDITOR, textEditorOf } from '@engine/model'
import type { SlotOf, TemplateOf } from '@engine/model'
import { HOLE } from './formulaNames'
import type { FormulaSource } from './formulaNames'
import { CASES_EDITOR, casesOf, childrenOf, concretePins, draftForVariable, flattenVariables, formatPath, formatSteps, pointerTarget, resizeCases, resolvePath, resolvePointer, standInOf, sourceTarget, toPath, variantOf } from '@engine'
import type { BlockInstance, BlockType, Catalog, ConcretePin, ConfigWhen, ConcretePins, Diagnostic, ExpressionLanguage, Field, FieldValue, PathStep, Pin, Project, Resolution, Source, ValueKind, ValueType, Variable, Variant } from '@engine'

/*
 * The Code view's blocks, pure: new ids, what a block is called and what its pins read, the words of its header, the wires
 * between blocks, connecting a source to a pin and taking it off, which sources fit which pins, removing and copying blocks.
 * The blocks themselves are the engine's (`BlockInstance`, `model/program`); the canvas draws them (canvas/), the details edit
 * them (BlockDetails.tsx).
 */

/** A pin a source can go on: an input, the block's "Run when" (its enables; `index`: one of them), or an output (a variable it writes). */
export type PinTarget =
  | { readonly block: string; readonly side: 'in'; readonly index: number }
  | { readonly block: string; readonly side: 'en'; readonly index?: number }
  | { readonly block: string; readonly side: 'out'; readonly index: number }

/** A source that is another block's output. */
export type OutputSource = Extract<Source, { kind: 'output' }>

/** What a block sends on: an output pin by position, or its enable-out ("When done"). */
export type BlockPin = number | 'eno'

/** A wire between two blocks: a block's output or enable-out read by another block's input or enable. */
export interface Wire {
  readonly from: { readonly block: string; readonly pin: BlockPin }
  readonly to: PinTarget
}

/** What the names and words of a block are made of: the project, the catalog, and how the app names devices, pins, events, actions and screens. */
export interface BlockContext {
  readonly catalog: Catalog
  readonly project: Project
  readonly deviceName: (id: number) => string | undefined
  /** Whether an input only for some configs of a device (`configWhen`) is for this one. */
  readonly forDevice?: (when: ConfigWhen, id: number) => boolean
  readonly pinName: (device: number, pin: number) => string
  readonly channelName: (device: number, channel: number) => string
  /** An event of a device (`code`, `contract_*.json` events) by its label; device undefined: of any device. */
  readonly eventName: (device: number | undefined, code: number) => string | undefined
  readonly actionName: (id: number) => string | undefined
  /** The project's screens (Screens view), by their names. */
  readonly screens: readonly { readonly id: number; readonly name: string }[]
  /** The elements of those screens, each with the name of its screen. */
  readonly elements: readonly { readonly id: number; readonly name: string; readonly screen: string }[]
  /** The project's Bluetooth channels the message blocks can use (Project -> Bluetooth), by provider id. */
  readonly bleChannels?: readonly { readonly id: number; readonly name: string }[]
  /** The project's custom MQTT channels (Project -> Wi-Fi & MQTT), by provider id. */
  readonly mqttChannels?: readonly { readonly id: number; readonly name: string; readonly pubTopic: string; readonly subTopic: string }[]
  readonly language: (type: string) => ExpressionLanguage | undefined
  /** The board has the device suspended now (safe state, a fault, a SUSPEND): its blocks say so. Unknown (no board): false. */
  readonly deviceSuspended?: (id: number) => boolean
}

/* ---- ids and names ---- */

/**
 * `<type><n>`, the lowest n no block has and nothing still names (`named`: `mentions`, project/references.ts): `periodic1`,
 * `expr3`. Ids are the project's and never shown.
 */
export const newBlockId = (blocks: readonly BlockInstance[], type: string, named: (id: string) => boolean = () => false): string => {
  const taken = new Set(blocks.map((b) => b.id))
  for (let n = 1; ; n++) if (!taken.has(`${type}${n}`) && !named(`${type}${n}`)) return `${type}${n}`
}

/** What the user calls a block (`blockTitle`), by its id. */
export const blockName = (catalog: Catalog, blocks: readonly BlockInstance[], id: string): string => {
  const block = blocks.find((b) => b.id === id)
  return block ? blockTitle(blocks, block, (b) => catalog.get(b.type)?.alias) : 'a removed block'
}

/** The block's pins with its groups expanded, or undefined for a type the catalog does not know. */
export const pinsOf = (catalog: Catalog, block: BlockInstance): ConcretePins | undefined => {
  const type = catalog.get(block.type)
  return type ? concretePins(type, block) : undefined
}

/** What an output of a block is called (`Result`), or what its enable-out means (`Tick`, `When done`). */
export const blockPinName = (catalog: Catalog, block: BlockInstance | undefined, pin: BlockPin): string => {
  if (!block) return pin === 'eno' ? 'When done' : 'Output'
  const type = catalog.get(block.type)
  if (pin === 'eno') return type?.eno?.alias ?? 'When done'
  return pinsOf(catalog, block)?.outputs[pin]?.pin.alias ?? `Output ${pin + 1}`
}

/** A source as the user reads it: a variable by its path, another block's output as `Every.Tick`. */
export const sourceLabel = (ctx: Pick<BlockContext, 'catalog' | 'project'>, source: Source): string => {
  if (source.kind === 'variable') return formatPath(ctx.project.variables, source.path)
  const block = ctx.project.blocks.find((b) => b.id === source.block)
  // An output that writes a variable is that variable: the board reads the same object.
  const written = source.kind === 'output' ? block?.outputs[source.pin] : undefined
  const steps = (source.kind === 'output' && source.steps) || []
  if (written) return formatPath(ctx.project.variables, steps.length ? { ...written.path, steps: [...written.path.steps, { kind: 'index', index: 0 }, ...steps] } : written.path)
  const into = formatSteps(ctx.project.variables, steps)
  return `${blockName(ctx.catalog, ctx.project.blocks, source.block)}.${blockPinName(ctx.catalog, block, source.kind === 'eno' ? 'eno' : source.pin)}${into}`
}

/** One place inside the element a pointer output points at (iterate's Item): the path into it and its text (`.x`, `.pos.y`). */
export interface PointerOption {
  readonly steps: readonly PathStep[]
  readonly label: string
}

/**
 * Where a pin reading a pointer output (iterate's Item) can read inside the element: the element itself, then every named
 * entry the elements have, nested (`.pos.y`); entries of every element, since which one it points at is known only at run time.
 * Undefined for any other source.
 */
export const pointerOptions = (ctx: Pick<BlockContext, 'catalog' | 'project'>, source: Source): readonly PointerOption[] | undefined => {
  if (source.kind !== 'output') return undefined
  const tree = ctx.project.variables
  const pointed = pointerTarget({ tree, blocks: ctx.project.blocks, typeOf: (b) => ctx.catalog.get(b.type) }, source)
  // Only an element of objects has anything inside it to choose.
  if (pointed === undefined || 'ok' in pointed || pointed.kind !== 'objects') return undefined
  const options: PointerOption[] = [{ steps: [], label: 'the element itself' }]
  const visit = (at: readonly Variable[], steps: readonly PathStep[], depth: number) => {
    if (depth > 4) return
    const names = [...new Set(at.flatMap((v) => childrenOf(tree, v).map((c) => c.name)))]
    for (const name of names) {
      const next = [...steps, { kind: 'name' as const, name }]
      options.push({ steps: next, label: formatSteps(tree, next) })
      visit(at.flatMap((v) => childrenOf(tree, v).filter((c) => c.name === name)), next, depth + 1)
    }
  }
  visit(pointed.candidates, [], 0)
  return options
}

/** A source that reads an object made at run time (a message), else undefined: the user types the field it reads, no list of them is known. */
export const messageSource = (ctx: Pick<BlockContext, 'catalog' | 'project'>, source: Source | null | undefined): OutputSource | undefined => {
  if (source?.kind !== 'output') return undefined
  const pointed = pointerTarget({ tree: ctx.project.variables, blocks: ctx.project.blocks, typeOf: (b) => ctx.catalog.get(b.type) }, source)
  return pointed && !('ok' in pointed) && pointed.kind === 'open' ? source : undefined
}

/** A label short enough for a chip: whole when it fits, else the end that names it (`…temperature`, `…gains[2]`). */
export const chipLabel = (label: string, max = 16): string => {
  if (label.length <= max) return label
  const last = label.slice(label.lastIndexOf('.') + 1)
  return last.length + 1 <= max ? `…${last}` : `…${label.slice(-(max - 1))}`
}

/* ---- sources and pins ---- */

export const sameSource = (a: Source | null | undefined, b: Source | null | undefined): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

export const sameTarget = (a: PinTarget | undefined, b: PinTarget | undefined): boolean =>
  !!a && !!b && a.block === b.block && a.side === b.side && (a.index ?? -1) === (b.index ?? -1)

/** The source a block pin stands for, read by another block. */
export const blockSource = (block: string, pin: BlockPin): Source => (pin === 'eno' ? { kind: 'eno', block } : { kind: 'output', block, pin })

/** An output's source reading a field of the object it points at (none: the whole object); any other source as it is. */
export const withField = (source: Source, field: readonly PathStep[] | undefined): Source =>
  source.kind === 'output' && field ? { kind: 'output', block: source.block, pin: source.pin, ...(field.length ? { steps: field } : {}) } : source

/**
 * A source onto a pin: an input takes it in place of what it had, the enables get one more (once), an output writes the variable
 * (only a variable goes on an output). Returns the block unchanged when the source does not go there.
 */
export const connect = (block: BlockInstance, target: PinTarget, source: Source): BlockInstance => {
  if (target.side === 'en') return block.enables.some((s) => sameSource(s, source)) ? block : { ...block, enables: [...block.enables, source] }
  if (target.side === 'out') {
    if (source.kind !== 'variable') return block
    const outputs = Array.from({ length: Math.max(block.outputs.length, target.index + 1) }, (_, i) => block.outputs[i] ?? null)
    outputs[target.index] = { path: source.path }
    return { ...block, outputs }
  }
  const inputs = Array.from({ length: Math.max(block.inputs.length, target.index + 1) }, (_, i) => block.inputs[i] ?? null)
  inputs[target.index] = source
  return { ...block, inputs }
}

/**
 * `connect`, keeping the flow: an output of another block wired onto an input of a block with no Run when also gives it that block's
 * When done, so it runs on the passes the value is made, as the blocks before it do. Not when the source block reads this one (that
 * would close a loop), and not for a block that sends something when its enable falls (When disabled: Brake, Coast): it would send
 * it after every pass of the source.
 */
export const connectWithFlow = (catalog: Catalog, blocks: readonly BlockInstance[], block: BlockInstance, target: PinTarget, source: Source): BlockInstance => {
  const next = connect(block, target, source)
  if (target.side !== 'in' || source.kind !== 'output' || source.block === block.id || block.enables.length > 0 || next === block) return next
  const producer = blocks.find((b) => b.id === source.block)
  const readsThis = (s: Source | null) => !!s && s.kind !== 'variable' && s.block === block.id
  if (!producer || [...producer.inputs, ...producer.enables].some(readsThis)) return next
  const idle = block.values?.idle ?? catalog.get(block.type)?.fields.find((f) => f.id === 'idle')?.default
  if (typeof idle === 'number' && idle !== 0) return next
  return { ...next, enables: [{ kind: 'eno', block: source.block }] }
}

/** Takes off what a pin holds: an input or an output back to nothing, one enable (by position) or all of them. */
export const disconnect = (block: BlockInstance, target: PinTarget): BlockInstance => {
  if (target.side === 'en') return { ...block, enables: target.index === undefined ? [] : block.enables.filter((_, i) => i !== target.index) }
  if (target.side === 'out') return { ...block, outputs: block.outputs.map((t, i) => (i === target.index ? null : t)) }
  return { ...block, inputs: block.inputs.map((s, i) => (i === target.index ? null : s)) }
}

/** What is selected on the canvas besides blocks: a wire, a chip on a pin, or a free chip. */
export type Mark = { readonly kind: 'wire'; readonly wire: Wire } | { readonly kind: 'chip'; readonly target: PinTarget } | { readonly kind: 'free'; readonly id: string }

/** Whether what was selected is still there: an undo or a removed block takes it away. */
export const markStands = (mark: Mark, blocks: readonly BlockInstance[], chips: readonly { readonly id: string }[]): boolean => {
  if (mark.kind === 'free') return chips.some((c) => c.id === mark.id)
  if (mark.kind === 'wire') return wiresOf(blocks).some((w) => JSON.stringify(w) === JSON.stringify(mark.wire))
  const { block: id, side, index } = mark.target
  const block = blocks.find((b) => b.id === id)
  return !!block && (side === 'en' ? block.enables.length > (index ?? 0) : !!(side === 'in' ? block.inputs : block.outputs)[index])
}

/** Every wire between two blocks of the project: inputs and enables that read another block's output or enable-out. */
export const wiresOf = (blocks: readonly BlockInstance[]): Wire[] => {
  const ids = new Set(blocks.map((b) => b.id))
  const from = (s: Source | null | undefined) => (s && s.kind !== 'variable' && ids.has(s.block) ? { block: s.block, pin: s.kind === 'eno' ? ('eno' as const) : s.pin } : undefined)
  return blocks.flatMap((block) => [
    ...block.inputs.flatMap((s, index): Wire[] => {
      const f = from(s)
      return f ? [{ from: f, to: { block: block.id, side: 'in', index } }] : []
    }),
    ...block.enables.flatMap((s, index): Wire[] => {
      const f = from(s)
      return f ? [{ from: f, to: { block: block.id, side: 'en', index } }] : []
    }),
  ])
}

/* ---- what fits where ---- */

/**
 * What travels: numbers and booleans cast to each other; a whole object does not, and a text goes only where one is taken. A pointer (iterate's Item, a message, no path
 * into it yet) is an object a path can still narrow to a value (`Item.x`, `Message.temp`), so it goes on a value pin too.
 */
export type Sent = 'number' | 'bool' | 'text' | 'object' | 'pointer'

const sentOfKind = (value: ValueKind): Sent => (value === 'object' || value === 'cell' || value === 'array' ? 'object' : value === 'text' ? 'text' : value === 'bool' || value === 'flow' ? 'bool' : 'number')

const sentOfTarget = (resolved: Resolution): Sent => {
  if (!resolved.ok) return 'number'
  // Below a run-time folder the board decides what it is: it fits a value pin.
  if (resolved.target.unchecked) return 'number'
  const { variable, element } = resolved.target
  if (variable.kind !== 'value') return 'object'
  if (element === null && variable.type === 'str') return 'text'
  if (element === null && variable.count > 1) return 'object'
  return variable.type === 'bool' ? 'bool' : 'number'
}

/** What a source sends: an output by its pin's kind (a pointer by what its path names), an enable-out a boolean, a variable by what its path names. */
export const sentBy = (ctx: Pick<BlockContext, 'catalog' | 'project'>, source: Source): Sent => {
  if (source.kind === 'eno') return 'bool'
  if (source.kind === 'output') {
    const pointer = resolvePointer(pointersOf(ctx), source)
    if (pointer) return pointer.ok && (source.steps?.length || pointer.target.element !== null || pointer.target.type === 'str') ? sentOfTarget(pointer) : 'pointer'
    const block = ctx.project.blocks.find((b) => b.id === source.block)
    const pin = block && pinsOf(ctx.catalog, block)?.outputs[source.pin]
    return pin ? sentOfKind(pin.pin.value) : 'number'
  }
  return sentOfTarget(resolvePath(ctx.project.variables, source.path))
}

/** Whether a pin takes what is sent: the enables a boolean or a number, an input by its kind, an output only a variable. */
export const fits = (pin: ConcretePin | undefined, side: PinTarget['side'], sent: Sent, source: Source): boolean => {
  if (side === 'en') return sent === 'number' || sent === 'bool'
  if (side === 'out' && pin?.pin.value === 'text') return source.kind === 'variable' && sent === 'text'
  if (side === 'out') return source.kind === 'variable' && ((sent !== 'object' && sent !== 'text') || pin?.pin.value === 'any' || pin?.pin.value === 'object')
  if (!pin) return false
  if (pin.pin.value === 'object') return true
  // An array of numbers: which object is one is the compiler's to say.
  if (pin.pin.value === 'array') return sent === 'object' || sent === 'pointer'
  // A cell names an element of a folder: only a variable path can.
  if (pin.pin.value === 'cell') return source.kind === 'variable'
  return sent === 'text' ? !!pin.pin.text : sent !== 'object'
}

/**
 * What the formula of `block` can read by a typed name: every variable but the folders, and the outputs of the other blocks that
 * give a value or point at an object. A path behind the name goes into a list, a reference or a message.
 */
export const formulaSources = (ctx: Pick<BlockContext, 'catalog' | 'project'>, block: string): FormulaSource[] => {
  const { variables: tree, blocks } = ctx.project
  const variables = flattenVariables(tree).flatMap((v): FormulaSource[] => {
    const draft = v.kind === 'folder' ? undefined : draftForVariable(tree, v.id)
    const path = draft && toPath(draft)
    if (!path) return []
    const at = (steps: readonly PathStep[]) => {
      const source: Source = { kind: 'variable', path: { root: path.root, steps: [...path.steps, ...steps] } }
      return resolvePath(tree, source.path).ok ? { source, label: sourceLabel(ctx, source) } : undefined
    }
    return [{ name: v.name, label: formatPath(tree, path), source: { kind: 'variable', path }, at }]
  })
  const outputs = blocks.filter((b) => b.id !== block).flatMap((b) => (pinsOf(ctx.catalog, b)?.outputs ?? []).flatMap((p): FormulaSource[] => {
    const source = blockSource(b.id, p.index)
    // An output that writes a variable is read by that variable's name.
    const sent = sentBy(ctx, source)
    if (b.outputs[p.index] || sent === 'object' || sent === 'text') return []
    const label = sourceLabel(ctx, source)
    const at = (steps: readonly PathStep[]) => {
      const inside = withField(source, steps)
      return resolvePointer({ tree, blocks, typeOf: (x) => ctx.catalog.get(x.type) }, inside)?.ok ? { source: inside, label: sourceLabel(ctx, inside) } : undefined
    }
    return [{ name: label, label, source, ...(sent === 'pointer' ? { at } : {}) }]
  }))
  return [...variables, ...outputs]
}

/* ---- the header ---- */

/** One piece of a header: the descriptor's own words, or a value filled in (shown in italics). */
export interface HeadPart {
  readonly text: string
  readonly value?: boolean
}

const numberText = (value: number, unit?: string): string => `${Number.isInteger(value) ? value : Number(value.toFixed(3))}${unit ? ` ${unit}` : ''}`

/** What the engine's pointers and stand-ins are read in: the program and its block types. */
export const pointersOf = (ctx: Pick<BlockContext, 'catalog' | 'project'>) => ({ tree: ctx.project.variables, blocks: ctx.project.blocks, typeOf: (b: BlockInstance) => ctx.catalog.get(b.type) })

/** Whether an input is there for the user: one only for some configs of the block's device is not on others, unless it is wired. */
export const showsInput = (ctx: Pick<BlockContext, 'forDevice'>, block: BlockInstance, { pin, index }: ConcretePin): boolean =>
  !pin.configWhen || !!block.inputs[index] || typeof block.device !== 'number' || !ctx.forDevice || ctx.forDevice(pin.configWhen, block.device)

/** The setting that stands for an input while it is not wired (Set's source: its Value, or its Text into a text variable). */
export const standIn = (ctx: Pick<BlockContext, 'catalog' | 'project'>, block: BlockInstance, pin: Pin): Field | undefined => {
  const type = ctx.catalog.get(block.type)
  return type && standInOf(pointersOf(ctx), type, block, pin)?.field
}

/** A field's value as the header words it: an option's alias, a device or pin by its name, a number with its unit. */
export const fieldText = (ctx: BlockContext, block: BlockInstance, field: Field): string => {
  const raw: FieldValue | undefined = field.fixed ?? block.values?.[field.id] ?? field.default
  if (field.type === 'string') return `"${raw ?? ''}"`
  if (raw === undefined) return field.type === 'device' ? 'no device' : '…'
  if (raw === 'any' || (field.any !== undefined && raw === field.any)) return field.anyLabel ?? 'any'
  if (field.type === 'enum') {
    const option = field.options?.find((o) => o.value === raw || String(o.value) === String(raw) || o.alias === raw)
    return option?.short ?? option?.alias ?? String(raw)
  }
  if (typeof raw === 'boolean') return raw ? 'on' : 'off'
  if (typeof raw !== 'number') return String(raw)
  const deviceOf = (): number | undefined => {
    if (field.deviceField) {
      const value = block.values?.[field.deviceField]
      return typeof value === 'number' ? value : undefined
    }
    return block.device ?? undefined
  }
  if (field.type === 'device') return ctx.deviceName(raw) ?? `device ${raw}`
  if (field.type === 'pin') {
    const device = deviceOf()
    return device === undefined ? `#${raw}` : ctx.pinName(device, raw)
  }
  if (field.type === 'event') return ctx.eventName(deviceOf(), raw) ?? String(raw)
  if (field.type === 'action') return ctx.actionName(raw) ?? 'a removed action'
  if (field.type === 'screen') return ctx.screens.find((s) => s.id === raw)?.name ?? 'a removed screen'
  if (field.type === 'screen_element') return ctx.elements.find((e) => e.id === raw)?.name ?? 'a removed element'
  if (field.type === 'mqtt_channel') return ctx.mqttChannels?.find((c) => c.id === raw)?.name ?? 'a removed MQTT channel'
  if (field.type === 'ble_channel') return ctx.bleChannels?.find((c) => c.id === raw)?.name ?? 'a removed Bluetooth channel'
  if (field.channel) {
    const device = deviceOf()
    if (device !== undefined) return ctx.channelName(device, raw)
  }
  return numberText(raw, field.unit)
}

/** The block's variant, when its type has them. */
const variantFor = (type: BlockType, block: BlockInstance): Variant | undefined => variantOf(type, block.variant)

/** The formula of an expression block as text with each input written as what it reads, one with no wire as `?` (`speed * 2 + ?`). */
export const formulaText = (ctx: BlockContext, block: BlockInstance): string | undefined => {
  const language = ctx.language(block.type)
  if (!language) return undefined
  const text = (block.editor as { text?: unknown } | undefined)?.text
  if (typeof text !== 'string' || !text.trim()) return ''
  let out = ''
  let at = 0
  for (const token of language.tokenize(text).tokens) {
    out += text.slice(at, token.from)
    const source = token.kind === 'input' ? block.inputs[Number(token.text.slice(2))] : undefined
    out += token.kind !== 'input' ? token.text : source ? sourceLabel(ctx, source) : HOLE
    at = token.to
  }
  return out + text.slice(at)
}

const TEMPLATE_SHOWN = 36

/** The text of a Text block with each value written as what it reads (`Temp: {temperature} °C`), cut to what a header holds. */
export const templateText = (ctx: Pick<BlockContext, 'catalog' | 'project'>, block: BlockInstance): string => {
  const text = templateRuns(textEditorOf(block.editor).text).map((run) => {
    const source = run.kind === 'slot' ? block.inputs[run.slot] : undefined
    return run.kind === 'text' ? run.text : `{${source ? sourceLabel(ctx, source) : HOLE}}`
  }).join('')
  return text.length > TEMPLATE_SHOWN ? `${text.slice(0, TEMPLATE_SHOWN - 1)}…` : text
}

/** The subtitle a header reads: a device block's is its operation's (`operation`), else the variant's own, else the type's. */
const subtitleOf = (type: BlockType, block: BlockInstance, operation: boolean): string | undefined => {
  const variant = variantFor(type, block)
  return operation && type.integration !== 'core' ? type.header.subtitle ?? variant?.header?.subtitle : variant?.header?.subtitle ?? type.header.subtitle
}

/**
 * The header of a block: the descriptor's subtitle (`Every {period} {time_base}`, the variant's own when it has one) with each
 * `{…}` filled in: a field's value (or what its wire reads), a pin's source or target, the variant, the device, the formula.
 * `operation`: a device block is headed by its type's subtitle (`{variant} {pin}`: the operation and what it acts on), not the
 * variant's (`{pin} = {level}`), whose values the canvas shows on the pins already.
 */
export const headline = (ctx: BlockContext, block: BlockInstance, operation = false): HeadPart[] => {
  const type = ctx.catalog.get(block.type)
  if (!type) return [{ text: `Unknown ${block.type}` }]
  const variant = variantFor(type, block)
  const template = subtitleOf(type, block, operation)
  if (!template) return [{ text: variant ? `${variant.alias}` : type.alias }]
  const pins = concretePins(type, block)
  const fields = [...type.fields, ...(variant?.fields ?? [])]
  const fill = (name: string): string => {
    if (name === 'variant') return variant?.alias ?? type.alias
    if (name === 'device') return block.device === undefined || block.device === null ? 'no device' : ctx.deviceName(block.device) ?? `device ${block.device}`
    if (name === 'template') return templateText(ctx, block) || type.alias
    if (name === 'expression') {
      const formula = formulaText(ctx, block)
      return formula ? formula : '…'
    }
    const input = pins.inputs.find((p) => p.pin.id === name)
    const source = input ? block.inputs[input.index] : undefined
    if (source) return sourceLabel(ctx, source)
    // An unwired pin that stands for a setting (Set's source: its Value, or its Text) reads as that setting's value.
    const stands = input && standIn(ctx, block, input.pin)
    if (stands) return fieldText(ctx, block, stands)
    const field = fields.find((f) => f.id === name)
    if (field) return fieldText(ctx, block, field)
    if (input) return input.pin.alias
    const output = pins.outputs.find((p) => p.pin.id === name)
    if (output) {
      const target = block.outputs[output.index]
      return target ? formatPath(ctx.project.variables, target.path) : output.pin.alias
    }
    return name
  }
  const parts: HeadPart[] = []
  let at = 0
  for (const match of template.matchAll(/\{([^}]+)\}/g)) {
    if (match.index > at) parts.push({ text: template.slice(at, match.index) })
    parts.push({ text: fill(match[1]!), value: true })
    at = match.index + match[0].length
  }
  if (at < template.length) parts.push({ text: template.slice(at) })
  return parts
}

export const headlineText = (parts: readonly HeadPart[]): string => parts.map((p) => p.text).join('')

/**
 * Whether the header shows a pin's setting: the block has no name of its own (the canvas shows only the name then) and its subtitle
 * has the pin's `{…}`, as Every's does. `pinViews` takes such a pin off a block that has no other input: the header carries its value.
 */
export const headerShows = (ctx: BlockContext, block: BlockInstance, pin: string): boolean => {
  const type = ctx.catalog.get(block.type)
  return !!type && !block.name?.trim() && (subtitleOf(type, block, true)?.includes(`{${pin}}`) ?? false)
}

/** The device line under a device block's pins on the canvas (its device's name), unless its header names the device already. */
export const deviceLine = (ctx: BlockContext, block: BlockInstance): string | undefined => {
  const type = ctx.catalog.get(block.type)
  if (!type || type.integration === 'core' || type.header.subtitle?.includes('{device}')) return undefined
  return block.device === undefined || block.device === null ? 'No device' : ctx.deviceName(block.device) ?? `Device ${block.device}`
}

/* ---- the formula line ---- */

/** One piece of the formula line under an expression block's pins: an input, or the formula's own text. */
export type FormulaPart = { readonly kind: 'in'; readonly pin: number; readonly text: string } | { readonly kind: 'text'; readonly text: string }

/** The formula as pieces: `state` says when there is none yet. Undefined for a block that has no formula. */
export const formulaParts = (ctx: BlockContext, block: BlockInstance): { readonly state: 'ok' | 'empty'; readonly parts: readonly FormulaPart[] } | undefined => {
  const language = ctx.language(block.type)
  if (!language) return undefined
  const text = (block.editor as { text?: unknown } | undefined)?.text
  if (typeof text !== 'string' || !text.trim()) return { state: 'empty', parts: [] }
  const parts: FormulaPart[] = []
  let at = 0
  for (const token of language.tokenize(text).tokens) {
    if (token.from > at) parts.push({ kind: 'text', text: text.slice(at, token.from) })
    parts.push(token.kind === 'input' ? { kind: 'in', pin: Number(token.text.slice(2)), text: token.text } : { kind: 'text', text: token.text })
    at = token.to
  }
  if (at < text.length) parts.push({ kind: 'text', text: text.slice(at) })
  return { state: 'ok', parts }
}

/* ---- removing and copying ---- */

/** Removes blocks; what the others read from them goes too (a wire from a removed block leads nowhere). */
export const removeBlocks = (blocks: readonly BlockInstance[], ids: readonly string[]): BlockInstance[] => {
  const gone = new Set(ids)
  const keeps = (s: Source | null) => !s || s.kind === 'variable' || !gone.has(s.block)
  return blocks.filter((b) => !gone.has(b.id)).map((b) => {
    if (b.inputs.every(keeps) && b.enables.every(keeps)) return b
    return { ...b, inputs: b.inputs.map((s) => (keeps(s) ? s : null)), enables: b.enables.filter(keeps) }
  })
}

/**
 * Copies of blocks under new ids. A copy that read what another copied block sends reads that block's copy, so a group keeps its
 * own wiring; everything else is read as the originals did. The variables the originals write are dropped (a variable has one
 * writer). Returns the copies and the id of each original's copy.
 */
export const copyBlocks = (blocks: readonly BlockInstance[], copies: readonly BlockInstance[], named?: (id: string) => boolean): { readonly added: BlockInstance[]; readonly ids: ReadonlyMap<string, string> } => {
  const ids = new Map<string, string>()
  let all = [...blocks]
  for (const copy of copies) {
    const id = newBlockId(all, copy.type, named)
    ids.set(copy.id, id)
    all = [...all, { ...copy, id }]
  }
  const remap = (s: Source | null): Source | null => (s && s.kind !== 'variable' && ids.has(s.block) ? { ...s, block: ids.get(s.block)! } : s)
  const added = copies.map((copy) => ({
    ...copy,
    id: ids.get(copy.id)!,
    inputs: copy.inputs.map(remap),
    enables: copy.enables.map((s) => remap(s)!),
    outputs: copy.outputs.map(() => null),
  }))
  return { added, ids }
}

/* ---- groups ---- */

/** How many pins a block's input (or output) group has now, and its range; undefined when the block has no such group. */
export const groupCount = (type: BlockType, block: BlockInstance, side: 'inputs' | 'outputs'): { readonly count: number; readonly min: number; readonly max: number; readonly alias: string } | undefined => {
  const variant = variantFor(type, block)
  const specs = [...type[side], ...(variant?.[side] ?? [])]
  const group = specs.find((s) => s.kind === 'group')
  if (!group || group.kind !== 'group') return undefined
  const count = Math.max(group.min, Math.min(group.max, block.groups?.[side] ?? group.min))
  return { count, min: group.min, max: group.max, alias: group.alias }
}

/** A new block of a formula or a text with its type's starting text (`editor_default`), its input group as many as that text reads. */
export const withStartFormula = (type: BlockType, block: BlockInstance, language: ExpressionLanguage | undefined): BlockInstance => {
  if (type.editor === TEXT_EDITOR) return withTemplate(block, { text: type.editorDefault ?? '', slots: [{ source: null }] })
  if (!type.editor || !type.opcodes) return block
  const text = type.editorDefault ?? ''
  const compiled = text && language ? language.compile(text, groupCount(type, block, 'inputs')?.max ?? 0) : undefined
  const needed = compiled?.ok ? Math.max(-1, ...compiled.formula.inputs) + 1 : 0
  return withGroupCount(type, { ...block, editor: { text } }, 'inputs', needed)
}

/**
 * The block set to another kind of itself. A core block's pins and values are the same in every kind, so its wires stay; a device
 * block's are those of the operation, so they go.
 */
export const withKind = (type: BlockType, block: BlockInstance, variant: string): BlockInstance =>
  type.integration === 'core' ? { ...block, variant } : { ...block, variant, inputs: [], outputs: [], values: {} }

/** The block with its group grown or shrunk to `count`; what was wired past the new end goes. */
export const withGroupCount = (type: BlockType, block: BlockInstance, side: 'inputs' | 'outputs', count: number): BlockInstance => {
  const now = groupCount(type, block, side)
  if (!now) return block
  const next = Math.max(now.min, Math.min(now.max, count))
  const grouped = { ...block, groups: { ...block.groups, [side]: next } }
  const length = concretePins(type, grouped)[side].length
  if (side === 'inputs') return { ...grouped, ...(type.editor === TEXT_EDITOR ? { editor: resizeText(block.editor, next) } : {}), inputs: grouped.inputs.slice(0, length) }
  const cases = type.editor === CASES_EDITOR ? { editor: { cases: resizeCases(casesOf(block.editor, now.count), next) } } : {}
  return { ...grouped, ...cases, outputs: grouped.outputs.slice(0, length) }
}

/* ---- the text of a Text block ---- */

/** The text of a Text block with its values: slot n reads input n. */
export const templateOf = (block: BlockInstance): TemplateOf<Source | null> => {
  const { text, slots } = textEditorOf(block.editor)
  const count = Math.max(slots.length, block.groups?.inputs ?? 0)
  return { text, slots: Array.from({ length: count }, (_, n): SlotOf<Source | null> => ({ ...slots[n], source: block.inputs[n] ?? null })) }
}

/** The block with this text: its inputs are the values the text shows, in their order. */
export const withTemplate = (block: BlockInstance, template: TemplateOf<Source | null>): BlockInstance => {
  const { text, slots } = compactTemplate(template.text, template.slots)
  return {
    ...block,
    editor: { text, slots: slots.map(({ source: _source, ...look }) => look) },
    groups: { ...block.groups, inputs: slots.length },
    inputs: slots.map((s) => s.source),
  }
}

/** `next`, `block` with values another block sends put in its text: it runs when that block has run, as after a wire (`connectWithFlow`). */
export const keepFlow = (catalog: Catalog, blocks: readonly BlockInstance[], block: BlockInstance, next: BlockInstance): BlockInstance => {
  const had = new Set(block.inputs.map((s) => JSON.stringify(s)))
  const index = next.inputs.findIndex((s) => s?.kind === 'output' && !had.has(JSON.stringify(s)))
  return index < 0 ? next : connectWithFlow(catalog, blocks, next, { block: block.id, side: 'in', index }, next.inputs[index]!)
}

/** The type of the value a source gives; undefined for an object, a list and a source that is gone. A field of a message may be any number. */
export const sourceType = (ctx: Pick<BlockContext, 'catalog' | 'project'>, source: Source): ValueType | undefined => {
  if (source.kind === 'eno') return 'bool'
  const found = sourceTarget(pointersOf(ctx), source)
  if (found) {
    if (!found.ok) return undefined
    const { type, element, unchecked, variable } = found.target
    if (unchecked) return source.kind === 'output' && !source.steps?.length ? undefined : 'f32'
    if (type === null || type === 'ptr') return undefined
    return type !== 'str' && element === null && variable.kind === 'value' && variable.count > 1 ? undefined : type
  }
  if (source.kind !== 'output') return undefined
  const block = ctx.project.blocks.find((b) => b.id === source.block)
  const kind = block && pinsOf(ctx.catalog, block)?.outputs[source.pin]?.pin.value
  if (kind === undefined || kind === 'object' || kind === 'cell') return undefined
  return kind === 'text' ? 'str' : kind === 'int' ? 'i32' : kind === 'float' || kind === 'any' ? 'f32' : 'bool'
}

/** A value the text editor offers: its short name, its whole one, its type. */
export interface TextSource {
  readonly source: Source
  readonly name: string
  readonly label: string
  readonly type?: ValueType
}

/** What the text of `block` can show: every variable with one value and each element of a list, the outputs of the other blocks and their When done. */
export const textSources = (ctx: Pick<BlockContext, 'catalog' | 'project'>, block: string): TextSource[] => {
  const { variables: tree, blocks } = ctx.project
  const offer = (source: Source): TextSource[] => {
    const type = sourceType(ctx, source)
    if (type === undefined) return []
    const label = sourceLabel(ctx, source)
    return [{ source, label, name: label.slice(label.lastIndexOf('.') + 1), type }]
  }
  const variables = flattenVariables(tree).flatMap((v): TextSource[] => {
    if (v.kind !== 'value') return []
    const draft = draftForVariable(tree, v.id)
    const path = draft && toPath(draft)
    if (!path) return []
    if (v.type === 'str' || v.count <= 1) return offer({ kind: 'variable', path })
    return Array.from({ length: Math.min(v.count, 32) }, (_, index) => offer({ kind: 'variable', path: { ...path, steps: [...path.steps, { kind: 'index', index }] } })).flat()
  })
  const outputs = blocks.filter((b) => b.id !== block).flatMap((b) => [
    ...(pinsOf(ctx.catalog, b)?.outputs ?? []).flatMap((p) => (b.outputs[p.index] ? [] : offer(blockSource(b.id, p.index)))),
    ...offer({ kind: 'eno', block: b.id }),
  ])
  return [...variables, ...outputs]
}

/* ---- diagnostics ---- */

/** What the compiler says of one block. */
export const blockDiagnostics = (diagnostics: readonly Diagnostic[], id: string): Diagnostic[] =>
  diagnostics.filter((d) => d.where.kind === 'block' && d.where.id === id)

/** The block an error's target is about (`programRefs`: `{ kind: 'block', block }`). */
export const isBlockTarget = (target: unknown, id: string): boolean =>
  typeof target === 'object' && target !== null && (target as { kind?: unknown }).kind === 'block' && (target as { block?: unknown }).block === id

/** What an unwired input that stands for a setting shows on it: the setting's value (`#1`, `Low`); undefined for any other input. */
export const settingOnPin = (ctx: BlockContext, block: BlockInstance, index: number): string | undefined => {
  const type = ctx.catalog.get(block.type)
  const pin = pinsOf(ctx.catalog, block)?.inputs[index]?.pin
  if (!type || !pin) return undefined
  const field = standIn(ctx, block, pin)
  return field && (field.type === 'string' || (field.fixed ?? block.values?.[field.id] ?? field.default) !== undefined) ? fieldText(ctx, block, field) : undefined
}
