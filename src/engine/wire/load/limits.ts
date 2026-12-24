import { getEngineBundle } from '../../generated/bundle'
import { firmwareStruct } from '../../generated/firmware'

/**
 * What the board refuses, as numbers. They are options of the firmware's Kconfig that `runit-esp/tools/descriptors/generate_limits.py`
 * publishes in generated/common/limits.json (`#@limit` in runit-esp/components/vm/vm_core/Kconfig.runit), and the frame size of
 * cmd.h (`CMD_FRAME_MAX` / `CMD_HEAD`, group `cmd_frame` of generated/common/enums.json). `createEngine` reads those files;
 * `DEFAULT_LIMITS` is the fallback for code that builds an `Engine` by hand. A board built with another configuration publishes its own file, or the app passes `limits`.
 */
export interface VmLimits {
  /** `CONFIG_VM_BLOCK_MAX_IN`, `_OUT`, `_EN`: pins per block. */
  readonly maxIn: number
  readonly maxOut: number
  readonly maxEn: number
  /** `CONFIG_VM_STORE_MAX_POOL`: the largest program arena, bytes. */
  readonly storeMaxPool: number
  /** `CONFIG_VM_ACCESSOR_MAX_DEPTH`: the longest chain of accessors reading accessors. */
  readonly accessorMaxDepth: number
  /** `CONFIG_VM_SUB_MAX_SUBSCRIBERS`: object ids one SUBSCRIBE may carry. */
  readonly subscribeMax: number
  /** `CONFIG_VM_SUB_MAX_TRACKED`: objects telemetry follows (the subscribed ones and what their PTR children reach). */
  readonly subscribeTracked: number
  /** `CONFIG_VM_EXEC_MAX_SPAN_DEPTH`: nested loops. */
  readonly spanDepthMax: number
  /** `CONFIG_VM_RETAIN_MAX_BYTES`: the stored record of retained values (`2 + 4 + name + value` per object). */
  readonly retainMaxBytes: number
  /**
   * `CMD_FRAME_MAX` (cmd.h): the largest frame, the one limit of every session's link. Not an option: `createEngine` always
   * takes it from the firmware.
   */
  readonly frameMax: number
  /** `CMD_HEAD` (cmd.h): frame header size in bytes (optional override; defaults to `firmware.structs.cmd_hdr_t.size`). */
  readonly frameHead?: number
  /**
   * Payload bytes the packer fills a load frame with. A policy of the app, not a limit of the board: 400 of the 512, the
   * packing the golden load frames were made with. The frames never go past what the board's frame holds (`frameCapacity`).
   */
  readonly frameBudget: number
  /** Bytes of one value record's data in a load frame; also a policy (a value is cut at 192, as in the golden frames). */
  readonly dataChunk: number
}

/** Root key + direction byte + op byte placed after `cmd_hdr_t` in a VM request frame (`cmd_service_frame_hdr`). */
const VM_REQUEST_PREFIX_BYTES = firmwareStruct('cmd_service_frame_hdr').size

/** The most payload one frame holds: what its header (`frameHead`), the root key, the direction byte and the op leave of it. */
export const frameCapacity = (limits: VmLimits): number =>
  limits.frameMax - ((limits.frameHead ?? firmwareStruct('cmd_hdr_t').size) + VM_REQUEST_PREFIX_BYTES)

/** Payload bytes a batch frame is filled to: the policy, never past what a frame holds. A batch frame starts with `u8 count`. */
export const frameFill = (limits: VmLimits): number => Math.min(limits.frameBudget, frameCapacity(limits) - 1)

/** Bytes of a value's data one record carries: the policy, never past what a frame holds (the record's own head and the count are in front), whole elements only. */
export const dataChunk = (limits: VmLimits, elementWidth: number): number => {
  const recordHead = firmwareStruct('vm_wire_data_t').size
  const fits = Math.min(limits.dataChunk, frameCapacity(limits) - 1 - recordHead)
  return Math.max(Math.floor(fits / elementWidth), 1) * elementWidth
}

/**
 * The Kconfig name (without `CONFIG_`) each field takes from generated/common/limits.json, which `generated/limits.ts`
 * reads. `frameMax` is cmd.h's `CMD_FRAME_MAX` (`FRAME_MAX_SYMBOL`, enums.json); `frameBudget` and `dataChunk` have none:
 * they are the app's own packing policy.
 */
export const LIMIT_SYMBOLS = {
  maxIn: 'VM_BLOCK_MAX_IN',
  maxOut: 'VM_BLOCK_MAX_OUT',
  maxEn: 'VM_BLOCK_MAX_EN',
  storeMaxPool: 'VM_STORE_MAX_POOL',
  accessorMaxDepth: 'VM_ACCESSOR_MAX_DEPTH',
  subscribeMax: 'VM_SUB_MAX_SUBSCRIBERS',
  subscribeTracked: 'VM_SUB_MAX_TRACKED',
  spanDepthMax: 'VM_EXEC_MAX_SPAN_DEPTH',
  retainMaxBytes: 'VM_RETAIN_MAX_BYTES',
} as const satisfies Partial<Record<keyof VmLimits, string>>

/** Where `frameMax` and `frameHead` come from: the define group and members of generated/common/enums.json (cmd.h). */
export const FRAME_MAX_SYMBOL = { group: 'cmd_frame', name: 'CMD_FRAME_MAX' } as const
export const FRAME_HEAD_SYMBOL = { group: 'cmd_frame', name: 'CMD_HEAD' } as const

const readBundleLimit = (symbol: string): number => {
  const entry = getEngineBundle().limits.limits[symbol]
  if (!entry) throw new Error(`generated/common/limits.json has no limit '${symbol}'.`)
  return entry.value
}

const readBundleFrameConst = (group: string, name: string): number => {
  const member = getEngineBundle().enums[group]?.members.find((m) => m.name === name)
  if (!member) throw new Error(`generated/common/enums.json has no '${name}' in group '${group}'.`)
  return member.value
}

/** Board limits read from the active descriptor bundle (`limits.json` + `enums.json`), plus app packing policy. */
export const DEFAULT_LIMITS: VmLimits = {
  maxIn: readBundleLimit(LIMIT_SYMBOLS.maxIn),
  maxOut: readBundleLimit(LIMIT_SYMBOLS.maxOut),
  maxEn: readBundleLimit(LIMIT_SYMBOLS.maxEn),
  storeMaxPool: readBundleLimit(LIMIT_SYMBOLS.storeMaxPool),
  accessorMaxDepth: readBundleLimit(LIMIT_SYMBOLS.accessorMaxDepth),
  subscribeMax: readBundleLimit(LIMIT_SYMBOLS.subscribeMax),
  subscribeTracked: readBundleLimit(LIMIT_SYMBOLS.subscribeTracked),
  spanDepthMax: readBundleLimit(LIMIT_SYMBOLS.spanDepthMax),
  retainMaxBytes: readBundleLimit(LIMIT_SYMBOLS.retainMaxBytes),
  frameMax: readBundleFrameConst(FRAME_MAX_SYMBOL.group, FRAME_MAX_SYMBOL.name),
  frameHead: readBundleFrameConst(FRAME_HEAD_SYMBOL.group, FRAME_HEAD_SYMBOL.name),
  frameBudget: 400,
  dataChunk: 192,
}
