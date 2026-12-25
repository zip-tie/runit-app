import type { BlockType } from '../../catalog/types'
import type { Diagnostic } from '../../model/program/diagnostics'
import type { ConcretePins } from '../../model/program/pins'
import type { SourceReads } from '../../model/program/pointers'
import type { BlockInstance } from '../../model/program/program'
import { switchCasesCodec } from './switchCodec'
import { textCodec } from './textCodec'

/*
 * Codecs: what turns the part of a block that is not a plain field into the bytes of its state. A core block names its
 * editor in its descriptor (`editor`: `expression`, `switch-cases`, `text-template`); the codec of that name encodes what the editor
 * produced (`BlockInstance.editor`). The registry is how the engine is extended: a new editor is a new codec, registered
 * with the engine, nothing else changes.
 */

export interface CodecContext {
  readonly type: BlockType
  readonly instance: BlockInstance
  readonly pins: ConcretePins
  /** Report a problem with the block; `error` stops the program from being built. */
  readonly report: (severity: Diagnostic['severity'], code: string, message: string, extra?: Partial<Diagnostic['where']>) => void
  /** What the input at this position reads. */
  readonly reads: (input: number) => SourceReads
}

export interface BlockCodec {
  /** The editor id this codec serves (`BlockType.editor`). */
  readonly editor: string
  /** The block's state bytes, or null when it cannot be made (the codec has reported why). */
  encode(context: CodecContext): Uint8Array | null
}

export type CodecRegistry = ReadonlyMap<string, BlockCodec>

/** The registry of codecs the engine ships with, plus any given: a later one replaces an earlier one of the same editor. */
export const codecRegistry = (...more: readonly BlockCodec[]): CodecRegistry => new Map([switchCasesCodec, textCodec, ...more].map((c) => [c.editor, c]))
