import type { Project, VariableWrite } from '@engine'
import { errorText } from '@backend'
import { accept, findRemote, remoteVariables } from './remoteApi'
import type { Accepted, RemoteValue, RemoteVariable } from './remoteApi'
import { HOLD_MS } from './remoteWriter'
import type { Hold } from './remoteWriter'

/** What a request to the remote API (electron/restApi.mjs), over HTTP or its WebSocket, is answered with, from the board the app is connected to. */

export type RestAnswer = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly status: number; readonly error: string }

export interface RestBoard {
  readonly project: string
  readonly board: string
  readonly connected: boolean
  readonly running: boolean
  readonly safe: boolean
  /** The app has a command under way. */
  readonly busy: boolean
  /** The program on the board, when it is certain (`useVm` `program`). */
  readonly program: Project | undefined
  readonly read: (variable: RemoteVariable) => RemoteValue | undefined
  readonly write: (writes: readonly VariableWrite[], hold?: Hold) => Promise<void>
  /** Who held writes is gone (`Hold.owner`). */
  readonly letGo: (owner: string) => void
  /** Resolves when the project's program runs. */
  readonly run: () => Promise<void>
  readonly stop: () => Promise<void>
}

const no = (status: number, error: string): RestAnswer => ({ ok: false, status, error })
/** What a variable goes to when a held write is not renewed and says nothing else: 0, false, an empty text. */
const zeroOf = ({ type, count }: RemoteVariable): unknown => {
  const zero = type === 'bool' ? false : type === 'str' ? '' : 0
  return type === 'str' || count === 1 ? zero : Array.from({ length: count }, () => zero)
}
const isHold = (ms: unknown): ms is number => typeof ms === 'number' && ms >= HOLD_MS.min && ms <= HOLD_MS.max
const names = (args: unknown): readonly string[] | undefined => (args as { readonly names?: readonly string[] }).names

export const answerRest = async (board: RestBoard | undefined, op: string, args: unknown): Promise<RestAnswer> => {
  if (op === 'status') return { ok: true, value: board ? { connected: board.connected, project: board.project, board: board.board, running: board.running, safe: board.safe, ready: board.running && board.program !== undefined } : { connected: false } }
  if (op === 'gone') {
    board?.letGo((args as { readonly owner: string }).owner)
    return { ok: true, value: {} }
  }
  if (!board?.connected) return no(503, 'The app is not connected to a board.')
  if (op === 'stop') {
    await board.stop()
    return { ok: true, value: {} }
  }
  if (op === 'run') {
    if (board.busy) return no(409, 'The app has another command under way.')
    try {
      await board.run()
    } catch (failure) {
      return no(502, errorText(failure))
    }
    return { ok: true, value: {} }
  }
  const { program } = board
  if (!program) return no(409, 'The app did not load the program on the board: POST run first, or press Run in the app.')
  const found = (name: string) => findRemote(program, name)
  const missing = (list: readonly string[]) => list.find((name) => !found(name))
  if (op === 'read') {
    const asked = names(args)
    const gone = asked && missing(asked)
    if (gone !== undefined) return no(404, `There is no variable ${gone}.`)
    const list = (asked ? asked.map((name) => found(name)!) : remoteVariables(program))
      .map((v) => ({ name: v.name, type: v.type, count: v.count, writable: v.writable, value: board.read(v) ?? null }))
    return { ok: true, value: (args as { readonly one?: boolean }).one ? list[0] : list }
  }
  if (op !== 'write') return no(404, 'There is nothing here.')
  if (!board.running) return no(409, 'The program does not run: POST run first, or press Run in the app.')
  const { values, hold, rest = {}, owner } = args as { readonly values: Readonly<Record<string, unknown>>; readonly hold?: unknown; readonly rest?: Readonly<Record<string, unknown>>; readonly owner?: string }
  if (hold !== undefined && !isHold(hold)) return no(400, `hold is ${HOLD_MS.min} to ${HOLD_MS.max} ms.`)
  const stray = Object.keys(rest).find((name) => hold === undefined || !Object.hasOwn(values, name))
  if (stray !== undefined) return no(400, `rest has ${stray}, which is not held: send its value too, and hold.`)
  const gone = missing(Object.keys(values))
  if (gone !== undefined) return no(404, `There is no variable ${gone}.`)
  // All of them or none: a caller that has one value wrong has not half of its command done.
  const taken = Object.entries(values).map(([name, value]) => accept(found(name)!, value))
  const rests = hold === undefined ? [] : Object.keys(values).map((name) => accept(found(name)!, Object.hasOwn(rest, name) ? rest[name] : zeroOf(found(name)!)))
  const refused = [...taken, ...rests].find((t) => !t.ok)
  if (refused && !refused.ok) return no(422, refused.error)
  try {
    const writesOf = (list: readonly Accepted[]) => list.flatMap((t) => (t.ok ? [t.write] : []))
    await board.write(writesOf(taken), hold === undefined ? undefined : { ms: hold, rest: writesOf(rests), owner })
  } catch (failure) {
    return no(502, errorText(failure))
  }
  return { ok: true, value: {} }
}
