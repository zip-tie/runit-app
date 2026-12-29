import type { Catalog } from '../catalog/catalog'
import type { FieldType } from '../catalog/types'
import type { BlockInstance, Project } from '../model/program/program'
import { frameCapacity, patchFrame } from '../wire'
import type { BlockDef, LoadFrame, StatePatch, VmLimits, WireDefinitions } from '../wire'
import type { CompileResult } from './compile'

/*
 * Live parameters: the changes that turn the program on the board into an edited one without loading it again (PATCH_BLOCK).
 * Only a block's parameters can change so: the bytes of its state, and never their number. A program that differs in anything
 * else (a variable, a wire, a block, a longer text or formula) has to be loaded.
 */

/** A project and what it compiles to. */
export interface Compiled {
  readonly project: Project
  readonly result: CompileResult
}

/**
 * The fields whose value is all there is to it. The others name what the block works on (a pin, a channel, a screen, an event): the
 * block has told the old one things, or heard of them, that hold for the new one only from a start.
 */
const VALUES: ReadonlySet<FieldType> = new Set(['number', 'enum', 'boolean', 'string'])

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, i) => byte === b[i])
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** Whether everything but the state of the blocks is the same on the board, and stands for the same things of the project. */
const sameProgram = (from: CompileResult, to: CompileResult, addBlock: number): boolean =>
  same(from.order, to.order) &&
  same([...from.ids.variables], [...to.ids.variables]) &&
  same([...from.ids.outputs], [...to.ids.outputs]) &&
  from.frames.length === to.frames.length &&
  from.frames.every((frame, i) => {
    const other = to.frames[i]!
    return frame.op === other.op && (frame.op === addBlock || sameBytes(frame.payload, other.payload))
  })

/** Whether the two blocks do the same operation on the same things: they differ in values alone. */
const sameWork = (catalog: Catalog, from: BlockInstance, to: BlockInstance): boolean => {
  const type = catalog.get(to.type)
  if (!type || from.type !== to.type || from.variant !== to.variant || from.device !== to.device) return false
  const variant = type.variants.find((v) => v.id === to.variant) ?? type.variants[0]
  return [...type.fields, ...(variant?.fields ?? [])].every((f) => VALUES.has(f.type) || same(from.values?.[f.id], to.values?.[f.id]))
}

/** The bytes from the first to the last that differ, and which of their bits do: the others may be the block's own at run time. */
const statePatch = (block: number, from: Uint8Array, to: Uint8Array): StatePatch => {
  const first = from.findIndex((byte, i) => byte !== to[i])
  const last = from.findLastIndex((byte, i) => byte !== to[i])
  const data = to.slice(first, last + 1)
  return { block, offset: first, data, mask: data.map((byte, i) => byte ^ from[first + i]!) }
}

/**
 * The frames that make the program on the board (`from`) the edited one (`to`), a block each; none when the board has nothing to
 * be told. Undefined: it has to be loaded again.
 */
export const tuneFrames = (defs: WireDefinitions, catalog: Catalog, limits: VmLimits, from: Compiled, to: Compiled): LoadFrame[] | undefined => {
  const [before, after] = [from.result.ir, to.result.ir]
  if (!before || !after || !sameProgram(from.result, to.result, defs.ops.addBlock)) return undefined
  const instances = new Map(from.project.blocks.map((b) => [b.id, b]))
  const edited = new Map(to.project.blocks.map((b) => [b.id, b]))
  const shape = ({ state, ...rest }: BlockDef) => ({ ...rest, size: state.length })
  const frames: LoadFrame[] = []
  for (const [i, block] of after.blocks.entries()) {
    const old = before.blocks[i]!
    if (!same(shape(old), shape(block))) return undefined
    if (sameBytes(old.state, block.state)) continue
    const id = to.result.order[block.id]!
    if (!sameWork(catalog, instances.get(id)!, edited.get(id)!)) return undefined
    const frame = patchFrame(defs, statePatch(block.id, old.state, block.state))
    if (frame.payload.length > frameCapacity(limits)) return undefined
    frames.push(frame)
  }
  return frames
}
