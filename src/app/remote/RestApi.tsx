import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { errorText } from '@backend'
import { readStored, usePersistedFlag, writeStored } from '@ui/hooks/useStorage'
import { desktop } from '../desktop'
import { answerRest } from './restAnswers'
import type { RestBoard } from './restAnswers'
import type { RemoteValue } from './remoteApi'

/*
 * The REST API (docs/remote-api.md) as the page has it: whether the user turned it on, and where it listens. The desktop app serves
 * the HTTP (electron/restApi.mjs) and asks here; the board the app is connected to answers (`serve`, useRestBoard.ts).
 */

export const REST_PORT = { fallback: 2138, min: 1024, max: 65535 }
const PORT_KEY = 'runit.rest.port'

export interface RestApi {
  /** False in a browser: a page cannot serve HTTP. */
  readonly available: boolean
  readonly on: boolean
  setOn(on: boolean): void
  readonly port: number
  setPort(port: number): void
  /** The port it listens on; undefined while it does not. */
  readonly listening: number | undefined
  /** Why it does not listen. */
  readonly problem: string | undefined
  /** `board` answers from here on; the returned function ends it. */
  serve(board: () => RestBoard): () => void
  /** Values that changed on the board, by name: for those who listen to `events`. */
  changed(values: Readonly<Record<string, RemoteValue>>): void
}

const NO_REST: RestApi = { available: false, on: false, setOn: () => undefined, port: REST_PORT.fallback, setPort: () => undefined, listening: undefined, problem: undefined, serve: () => () => undefined, changed: () => undefined }
const Rest = createContext<RestApi>(NO_REST)

export const useRestApi = (): RestApi => useContext(Rest)

const isPort = (port: number): boolean => Number.isInteger(port) && port >= REST_PORT.min && port <= REST_PORT.max

export function RestApiProvider({ children }: { children: ReactNode }) {
  const bridge = desktop?.rest
  const [on, setOn] = usePersistedFlag('runit.rest.on', false)
  const [port, storePort] = useState(() => readStored(PORT_KEY, (raw) => (isPort(Number(raw)) ? Number(raw) : undefined), REST_PORT.fallback))
  const [listening, setListening] = useState<number | undefined>()
  const [problem, setProblem] = useState<string | undefined>()
  const board = useRef<(() => RestBoard) | undefined>(undefined)

  useEffect(() => bridge?.onAsk((op, args) => answerRest(board.current?.(), op, args)), [bridge])
  useEffect(() => {
    if (!bridge || !on) return
    let ended = false
    setProblem(undefined)
    bridge.start(port).then((at) => { if (!ended) setListening(at) }, (failure) => { if (!ended) setProblem(errorText(failure)) })
    return () => {
      ended = true
      setListening(undefined)
      setProblem(undefined)
      bridge.stop()
    }
  }, [bridge, on, port])

  const serve = useCallback((next: () => RestBoard) => {
    board.current = next
    return () => { if (board.current === next) board.current = undefined }
  }, [])
  const changed = useCallback((values: Readonly<Record<string, RemoteValue>>) => bridge?.changed(values), [bridge])
  const setPort = useCallback((next: number) => {
    if (!isPort(next)) return
    storePort(next)
    writeStored(PORT_KEY, String(next))
  }, [])

  const available = bridge !== undefined
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `setOn` is a new function each time, always the same one
  const api = useMemo<RestApi>(() => ({ available, on: available && on, setOn, port, setPort, listening, problem, serve, changed }), [available, on, port, setPort, listening, problem, serve, changed])
  return <Rest.Provider value={api}>{children}</Rest.Provider>
}
