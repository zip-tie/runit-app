import type { BlockType } from '../../catalog/types'
import { childrenOf, isOpen, resolveInside, resolvePath } from '../paths/paths'
import type { Resolution, Target } from '../paths/paths'
import type { FolderVariable, ValueVariable, Variable } from '../variables/variables'
import { concretePins } from './pins'
import type { BlockInstance, Source } from './program'

/*
 * A pointer output: an output of value `object`. It is a reference, not a copy: a pin that reads it reads and writes the object
 * itself on the board. One whose descriptor names `element_of` points at an element of what that input reads, one a turn
 * (iterate: Item, an element of Array); any other points at an object the block makes at run time (MQTT receive: Message).
 *
 * - An object made at run time, or an element of one, is `open`: its fields are known only on the board. A path into it
 *   (`Message.temp`) is not checked here; the board finds each field by its name. With no path it may be a plain number.
 *   An output that writes a value variable is that variable, and no pointer.
 * - Over an array of objects the block links the output to the element: a path into it (`Item.x`, the output source's
 *   `steps`) is read through it. What the element can be is known only at run time, so it is every entry of what that input
 *   reads; a path into it is checked against all of them, as a path past a run-time position is (`resolveInside`).
 * - Over an array of numbers there is no object to link: the pointer reads as the array at the output the descriptor names
 *   in `position` (Array[Index]), one number, with no path into it.
 * - While its `flat` field is on (iterate: Every base item) the block walks the array and every array inside it: the pointer is
 *   linked to the innermost array and reads the number at the `flat` position output; a text is an item itself.
 */

export interface PointerContext {
  readonly tree: readonly Variable[]
  readonly blocks: readonly BlockInstance[]
  readonly typeOf: (block: BlockInstance) => BlockType | undefined
}

/**
 * What a pointer output points at: an entry of a folder (each it can be), a number of an array at a position output, a base
 * item of nested arrays (`leaves`: the arrays, or the texts, it can be in, at a position output), or an object known only at run time (`root` stands for it: a folder named as the output is, with nothing in it).
 */
export type Pointed =
  | { readonly kind: 'open'; readonly root: FolderVariable }
  | { readonly kind: 'objects'; readonly candidates: readonly Variable[] }
  | { readonly kind: 'leaves'; readonly leaves: readonly ValueVariable[]; readonly texts: boolean; readonly position: number }
  | { readonly kind: 'numbers'; readonly array: Target; readonly input: Source; readonly position: number }

/** The input a pointer output points into (its id from `element_of`, as a position), or undefined for any other output. */
export const pointerInput = (type: BlockType, block: BlockInstance, pin: number): number | undefined => {
  const pins = concretePins(type, block)
  const of = pins.outputs[pin]?.pin.elementOf
  if (of === undefined) return undefined
  const input = pins.inputs.find((p) => p.pin.id === of)
  return input?.index
}

const MAX_DEPTH = 8

type Failure = Extract<Resolution, { ok: false }>
const failure = (code: string, message: string): Failure => ({ ok: false, code, message, at: -1 })

/** Every number, list of numbers and text inside `at`, as the board walks it; undefined when what is there is known only at run time, or lies too deep. */
const leavesOf = (tree: readonly Variable[], at: Variable, depth = 0): readonly ValueVariable[] | undefined => {
  if (at.kind === 'value') return [at]
  if (isOpen(at) || depth >= MAX_DEPTH) return undefined
  const inside = childrenOf(tree, at).map((v) => leavesOf(tree, v, depth + 1))
  return inside.every((l) => l !== undefined) ? inside.flat() : undefined
}

/** What the pointer reads while its block walks every base item of `array`. */
const flatTarget = (tree: readonly Variable[], array: Target, position: number | undefined): Pointed | Failure => {
  const leaves = array.unchecked || array.element !== null ? undefined : leavesOf(tree, array.variable)
  if (!leaves || position === undefined) return failure('pointer-flat-open', 'Every base item walks the arrays of the project only: what is in this one is known only at run time.')
  if (leaves.length === 0) return failure('ERR_VM_ACCESSOR_OOB', `There is nothing in '${array.variable.name}' to walk.`)
  const texts = leaves.filter((v) => v.type === 'str').length
  if (texts > 0 && texts < leaves.length) return failure('pointer-flat-mixed', `'${array.variable.name}' holds both numbers and texts: Item can be only one of them.`)
  return { kind: 'leaves', leaves, texts: texts > 0, position }
}

/** What the pointer output `source` points at. Undefined for any other source. */
export const pointerTarget = (ctx: PointerContext, source: Source, depth = 0): Pointed | Failure | undefined => {
  if (source.kind !== 'output') return undefined
  const block = ctx.blocks.find((b) => b.id === source.block)
  const type = block && ctx.typeOf(block)
  if (!block || !type) return undefined
  const pins = concretePins(type, block)
  const pin = pins.outputs[source.pin]?.pin
  if (pin?.value !== 'object') return undefined
  const open: Pointed = { kind: 'open', root: { id: '', kind: 'folder', name: pin.alias, children: [], dynamic: true } }
  const input = pointerInput(type, block, source.pin)
  if (input === undefined) {
    const written = block.outputs[source.pin]
    const target = written ? resolvePath(ctx.tree, written.path) : undefined
    return target?.ok && target.target.variable.kind === 'value' ? undefined : open
  }
  const into = block.inputs[input] ?? null
  if (into === null) return failure('pointer-unwired', 'Its array is not wired: there is no element to point at.')
  if (depth >= MAX_DEPTH) return failure('pointer-loop', 'The arrays point at each other in a loop.')

  // What the input reads: a variable, or (nested loops) an element another pointer points at.
  const array = into.kind === 'variable' ? resolvePath(ctx.tree, into.path) : resolvePointer(ctx, into, depth + 1)
  if (!array) return failure('pointer-unknown', 'Its array is not a variable or an element of one.')
  if (!array.ok) return array
  const t = array.target
  const outputAt = (id: string | undefined) => pins.outputs.find((p) => p.pin.id === id)?.index
  if (pin.flat && block.values?.[pin.flat.field] === true) return flatTarget(ctx.tree, t, outputAt(pin.flat.position))
  if (t.unchecked || (t.element === null && isOpen(t.variable) && childrenOf(ctx.tree, t.variable).length === 0)) return open
  if (t.type === 'ptr' && t.element === null) return { kind: 'objects', candidates: childrenOf(ctx.tree, t.variable) }
  const position = outputAt(pin.position)
  if (t.type === null || t.element !== null || position === undefined) {
    return failure('ERR_VM_OBJ_NOT_PTR', `'${t.variable.name}' is not an array: there is no element to point at.`)
  }
  return { kind: 'numbers', array: t, input: into, position }
}

/** What `source` names, when it reads a pointer output (with or without a path into the element); undefined for any other source. */
export const resolvePointer = (ctx: PointerContext, source: Source, depth = 0): Resolution | undefined => {
  const pointed = pointerTarget(ctx, source, depth)
  if (pointed === undefined || 'ok' in pointed) return pointed
  const steps = source.kind === 'output' ? source.steps ?? [] : []
  if (pointed.kind === 'open') return { ok: true, target: { variable: pointed.root, element: null, type: null, count: 1, dynamic: true, unchecked: true } }
  if (pointed.kind === 'objects') return resolveInside(ctx.tree, pointed.candidates, steps)
  if (pointed.kind === 'leaves') {
    const variable = pointed.leaves[0]!
    if (steps.length) return failure('pointer-into-number', `A base item of an array is a ${pointed.texts ? 'text' : 'number'}: there is nothing inside it.`)
    if (pointed.texts) return { ok: true, target: { variable, element: null, type: 'str', count: Math.min(...pointed.leaves.map((v) => v.count)), dynamic: true } }
    return { ok: true, target: { variable, element: 0, type: variable.type, count: 1, dynamic: true } }
  }
  if (steps.length) return failure('pointer-into-number', `An element of '${pointed.array.variable.name}' is a number: there is nothing inside it.`)
  return { ok: true, target: { ...pointed.array, element: 0, count: 1, dynamic: true } }
}

/** What `source` reads: the variable or the element it names. Undefined for a number another block sends, or its When done. */
export const sourceTarget = (ctx: PointerContext, source: Source): Resolution | undefined => {
  if (source.kind === 'variable') return resolvePath(ctx.tree, source.path)
  if (source.kind !== 'output') return undefined
  const pointed = resolvePointer(ctx, source)
  if (pointed) return pointed
  const written = ctx.blocks.find((b) => b.id === source.block)?.outputs[source.pin]
  return written ? resolvePath(ctx.tree, written.path) : undefined
}

/** Whether `source` is an output that makes a text (text: Text) and writes no variable. */
export const givesText = (ctx: PointerContext, source: Source): boolean => {
  if (source.kind !== 'output') return false
  const block = ctx.blocks.find((b) => b.id === source.block)
  const type = block && ctx.typeOf(block)
  return !!type && concretePins(type, block).outputs[source.pin]?.pin.value === 'text'
}

/** What a pin gets from its source: a text, a number, or either (what the source names is known only at run time, or it reads nothing). */
export type SourceReads = 'text' | 'number' | 'unknown'

export const sourceReads = (ctx: PointerContext, source: Source | null | undefined): SourceReads => {
  if (!source) return 'unknown'
  const found = sourceTarget(ctx, source)
  if (!found) return givesText(ctx, source) ? 'text' : 'number'
  if (!found.ok || found.target.unchecked) return 'unknown'
  return found.target.type === 'str' && found.target.element === null ? 'text' : 'number'
}
