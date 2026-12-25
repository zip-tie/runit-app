import type { ServiceCatalog } from '../catalog/services'
import type { ErrorInfo, LinkDefinitions, StreamName } from '../definitions'

/*
 * Public types and policies for `RunitLink` (`session/link.ts`).
 */

export type LinkState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'closed'

export interface LinkStatus {
  readonly state: LinkState
  /** Why the link left `connected` or failed to open. */
  readonly reason?: string
  /** While reconnecting: the attempt (0 is the first). */
  readonly attempt?: number
}

export interface ReconnectPolicy {
  /** Wait before attempt n (the last repeats). The first is 0: a board that dropped is usually advertising again already. */
  readonly delaysMs: readonly number[]
  /** Give up after this many failed attempts in a row (default: never). */
  readonly maxAttempts: number
  /** One attempt that neither works nor fails is dropped after this long. */
  readonly openTimeoutMs: number
}

export interface LinkOptions {
  readonly defs?: LinkDefinitions
  readonly errors?: ReadonlyMap<number, ErrorInfo>
  /** The catalog SESSION PEERS is read with (default the bundled one). */
  readonly catalog?: ServiceCatalog
  /** Default wait for an answer (ms). */
  readonly timeoutMs?: number
  readonly maxInFlight?: number
  /** Timeouts in a row after which the link is recycled (default 3). */
  readonly stallAfter?: number
  /** `false`: a lost link stays lost. */
  readonly reconnect?: Partial<ReconnectPolicy> | false
  /** How long a request waits for a link that is coming back (default 5000 ms). */
  readonly waitForLinkMs?: number
  /** The id this client says (default the first client id, the app's; another client takes one of `defs.src.clientFirst..clientLast`). */
  readonly clientId?: number
}

/** The session as the board's HELLO and PEERS gave it. */
export interface SessionInfo {
  /** This client's id, the source of its frames. */
  readonly clientId: number
  /** The board's id (its place in the project). */
  readonly boardId: number
  /** Random per boot of the board: another one is a restart. */
  readonly bootId: number
  /** The board's build: the first 4 bytes of its firmware's ELF SHA-256. */
  readonly buildId: number
  /** The board ends this session after this much silence; 0: never. */
  readonly deadmanMs: number
  /** That end puts the board into its safe state. */
  readonly safety: boolean
}

export interface StreamFrame {
  /** The stream's key: a module's number. */
  readonly key: number
  /** Undefined for a key that is no stream the definitions name. */
  readonly name?: StreamName
  /** Who made it: the board, or another board whose frame it passed on. */
  readonly src: number
  /** The session's count of its pushes of that class (`urgent`): a gap is frames lost; undefined on a characteristic with no session. */
  readonly seq?: number
  readonly urgent: boolean
  readonly data: Uint8Array
  /** When it arrived (ms since the epoch). */
  readonly at: number
}

export type LinkDiagnostic =
  /** A frame that did not arrive whole (BLE packets out of order): it is lost. */
  | { readonly kind: 'dropped'; readonly characteristic: number; readonly reason: string }
  /** A PUSH whose key is no stream the definitions name. */
  | { readonly kind: 'unknown-stream'; readonly key: number }
  /** Bytes that are no frame this client takes. */
  | { readonly kind: 'not-a-frame'; readonly characteristic: number; readonly length: number }
