import type { Project, VariableWrite } from '@engine'
import { errorText } from '@backend'
import { accept, findRemote, remoteVariables } from './remoteApi'
import type { RemoteValue, RemoteVariable } from './remoteApi'

/** What a request to the REST API (electron/restApi.mjs) is answered with, from the board the app is connected to. */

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
  readonly write: (writes: readonly VariableWrite[]) => Promise<void>
  /** Resolves when the project's program runs. */
  readonly run: () => Promise<void>
  readonly stop: () => Promise<void>
}

const no = (status: number, error: string): RestAnswer => ({ ok: false, status, error })
const names = (args: unknown): readonly string[] | undefined => (args as { readonly names?: readonly string[] }).names

export const answerRest = async (board: RestBoard | undefined, op: string, args: unknown): Promise<RestAnswer> => {
  if (op === 'status') return { ok: true, value: board ? { connected: board.connected, project: board.project, board: board.board, running: board.running, safe: board.safe, ready: board.running && board.program !== undefined } : { connected: false } }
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
  const { values } = args as { readonly values: Readonly<Record<string, unknown>> }
  const gone = missing(Object.keys(values))
  if (gone !== undefined) return no(404, `There is no variable ${gone}.`)
  // All of them or none: a caller that has one value wrong has not half of its command done.
  const taken = Object.entries(values).map(([name, value]) => accept(found(name)!, value))
  const refused = taken.find((t) => !t.ok)
  if (refused && !refused.ok) return no(422, refused.error)
  try {
    await board.write(taken.flatMap((t) => (t.ok ? [t.write] : [])))
  } catch (failure) {
    return no(502, errorText(failure))
  }
  return { ok: true, value: {} }
}
