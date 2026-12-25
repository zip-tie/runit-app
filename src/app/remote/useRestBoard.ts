import { useEffect, useMemo, useRef } from 'react'
import { flattenVariables } from '@engine'
import type { Project, VariableWrite } from '@engine'
import { sourceLiveKey } from '../screens/screenBindings'
import type { TwinValues } from '../screens/twin'
import type { TwinRequest } from '../useVm'
import { changesOf, given, remoteVariables, WriteQueue } from './remoteApi'
import type { RemoteValue, RemoteVariable } from './remoteApi'
import { useRestApi } from './RestApi'
import type { RestBoard } from './restAnswers'

/** What the REST API needs of the workspace of the board the app is connected to. */
export interface RestSource extends Omit<RestBoard, 'read' | 'write' | 'run'> {
  readonly values: TwinValues | undefined
  readonly write: (writes: readonly VariableWrite[]) => Promise<void>
  /** The project's program, which `run` runs. */
  readonly wanted: Project
  /** Runs it, `fresh`: loaded again whatever is there. */
  readonly start: (fresh: boolean) => Promise<void> | undefined
}

/** A started program is known to run when the board says so: this long at most, ms, asked this often. */
const RUNS_WITHIN_MS = 3000
const ASK_EVERY_MS = 50

const NO_TRAILS: ReadonlyMap<string, number> = new Map()

/** What the REST API asks of the running program: every value of it, while it is on. */
export function useRestRequest(program: Project, direct: boolean): TwinRequest | undefined {
  const { on } = useRestApi()
  return useMemo(() => (on && direct ? { sources: flattenVariables(program.variables).flatMap((v) => (v.kind === 'value' ? [{ kind: 'variable' as const, id: v.id }] : [])), trails: NO_TRAILS } : undefined), [on, direct, program.variables])
}

/** Answers the REST API's requests for the board, while the app is connected to it (`direct`), and tells it what changes. */
export function useRestBoard(source: RestSource, direct: boolean): void {
  const { on, serve, changed } = useRestApi()
  const latest = useRef(source)
  latest.current = source
  const queue = useMemo(() => new WriteQueue((writes) => latest.current.write(writes)), [])

  useEffect(() => {
    if (!direct) return
    const read = (variable: RemoteVariable) => given(variable, latest.current.values?.value(sourceLiveKey({ kind: 'variable', id: variable.id })))
    const ready = () => latest.current.running && latest.current.program === latest.current.wanted
    const run = async () => {
      if (ready()) return
      await latest.current.start(latest.current.program !== latest.current.wanted)
      for (let waited = 0; !ready(); waited += ASK_EVERY_MS) {
        if (waited >= RUNS_WITHIN_MS) throw new Error('The program did not start: the app says why.')
        await new Promise((resolve) => { setTimeout(resolve, ASK_EVERY_MS) })
      }
    }
    return serve(() => ({ ...latest.current, read, run, write: (writes) => queue.write(writes) }))
  }, [direct, serve, queue])

  const told = useRef<{ readonly program: Project; readonly values: Map<string, RemoteValue> } | undefined>(undefined)
  const { program, values } = source
  useEffect(() => {
    if (!on || !direct || !program || !values) { told.current = undefined; return }
    if (told.current?.program !== program) told.current = { program, values: new Map() }
    const news = changesOf(told.current.values, remoteVariables(program), (v) => given(v, values.value(sourceLiveKey({ kind: 'variable', id: v.id }))))
    if (news) changed(news)
  }, [on, direct, program, values, changed])
}
