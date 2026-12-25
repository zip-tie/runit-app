import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { errorText } from '@backend'
import type { Project, VariableWrite } from '@engine'
import { desktop } from '../desktop'
import type { BoardProject } from '../project/useProject'
import { isTyping } from '../project/undoOrder'
import { liveText } from '../run/live'
import type { LiveView, TimedValue } from '../run/live'
import { sourceLiveKey } from '../screens/screenBindings'
import type { ScreenSource } from '../screens/screenBindings'
import { STEP_MS_BOARD } from '../useVm'
import type { TwinRequest } from '../useVm'
import { Drive } from './drive'
import { padName, readPad } from './inputs'
import { LinkGuard } from './linkGuard'
import type { GuardedLink } from './linkGuard'
import { addWidget, channelKey, EMPTY_PANEL, propOf, removeWidget, restOf, springs, updateWidget, usualRange } from './panel'
import type { RemotePanel, RemoteWidget } from './panel'
import { accept, given, placeOf, remoteById, snapped, stepOf, typed, valueAt, WriteQueue } from './remoteApi'
import { RemoteWriter } from './remoteWriter'
import { bundledWidgetFiles, widgetLibrary } from './widgetLibrary'
import type { WidgetDef, WidgetLibrary } from './widgetLibrary'

/** The time a chart shows that says none, s, and the most values the board sends of one in a second: one a pass. */
const CHART_SECONDS = 10
const PASSES_A_SECOND = Math.ceil(1000 / STEP_MS_BOARD)
/** The drive's channel that stops the board: no widget has this key (`channelKey`). */
const STOP_KEY = 'stop'
/** The gamepad is looked at this often, ms: about once a frame, with a timer, which a window behind others keeps too. */
const LOOK_MS = 16
/** The panel shows a control where the user left it this long, ms: the board's answer is on its way. */
const ANSWER_MS = 500

/** The widgets the app has: its own and, in the desktop app, those of the user's folder. */
export function useWidgetLibrary(): WidgetLibrary {
  const [own, setOwn] = useState<readonly { readonly source: string; readonly json: unknown }[]>([])
  useEffect(() => { void desktop?.remoteWidgets?.load().then(setOwn, () => undefined) }, [])
  return useMemo(() => widgetLibrary([...bundledWidgetFiles, ...own]), [own])
}

/** The element of an array a source reads; undefined: its whole value. */
const elementOf = (source: ScreenSource): number | undefined => (source.kind === 'variable' ? source.idx : undefined)

/**
 * The Remote view's panel: the project's widgets, the selected one, the edits (each an undo step), whether the user drives, and what
 * the panel asks of the program on the board while the view is `visible` (`request`, joined to the display twin's).
 */
export function useRemotePanel(project: BoardProject, library: WidgetLibrary, visible: boolean, written: Project | undefined) {
  const panel = project.project.remote ?? EMPTY_PANEL
  const [selectedId, select] = useState<number | undefined>()
  const [driving, setDriving] = useState(false)
  const selected = panel.widgets.find((w) => w.id === selectedId)
  const { edit: editPart } = project
  const edit = useCallback((change: (panel: RemotePanel) => RemotePanel, key?: string) => editPart((part) => {
    const before = part.remote ?? EMPTY_PANEL
    const after = change(before)
    return after === before ? part : { ...part, remote: after }
  }, key), [editPart])
  const add = (def: WidgetDef, at?: { readonly x: number; readonly y: number }) => {
    const { id } = addWidget(panel, def, at)
    edit((p) => addWidget(p, def, at).panel)
    select(id)
  }
  const remove = (id: number) => { edit((p) => removeWidget(p, id)); if (selectedId === id) select(undefined) }
  const update = (id: number, change: (widget: RemoteWidget) => RemoteWidget, key?: string) => edit((p) => updateWidget(p, id, change), key)

  const request = useMemo<TwinRequest | undefined>(() => {
    if (!visible) return undefined
    const trails = new Map<string, number>()
    for (const w of panel.widgets) {
      const def = library.widgets.get(w.type)
      for (const c of def?.channels ?? []) {
        const bound = c.kind === 'line' ? w.bind[c.id] : undefined
        if (!bound) continue
        const key = sourceLiveKey(bound.source)
        trails.set(key, Math.max(trails.get(key) ?? 0, Number(propOf(w, def!, 'seconds') ?? CHART_SECONDS) * PASSES_A_SECOND))
      }
    }
    return { sources: panel.widgets.flatMap((w) => Object.values(w.bind).map((b) => b.source)), trails, ...(written ? { written } : {}) }
  }, [visible, panel, library, written])

  return { panel, library, selected, selectedId: selected?.id, select, visible, driving: driving && visible, setDriving, edit, add, remove, update, request }
}

export type RemotePanelState = ReturnType<typeof useRemotePanel>

/** What a channel shows. */
export interface ChannelState {
  /** 0 to 1; undefined: no value yet. */
  readonly place: number | undefined
  readonly on: boolean
  /** The user has hold of it. */
  readonly held: boolean
  readonly text: string
  /** The values at its ends. */
  readonly from: string
  readonly to: string
  /** Of a line: what it is bound to, and its values with when each came, as they are when it is drawn. */
  readonly line?: { readonly name: string; readonly history: () => readonly TimedValue[] }
}

/** What the page does with a widget's control. */
export interface ControlHands {
  readonly touch: (key: string, place: number) => void
  readonly letGo: (key: string) => void
  readonly flip: (key: string) => void
  /** The user typed or picked a value. */
  readonly enter: (key: string, text: string) => void
}

/** Stands for a value that is not there yet. */
export const NO_VALUE = '—'

const textOf = (value: ReturnType<typeof given>): string =>
  value === undefined ? NO_VALUE : typeof value === 'string' ? value : liveText(value as number | boolean | number[] | boolean[])

/** The writes of the panel and of the remote API to the program that runs (`program`: the one they are for; undefined: none): `write` of `useVm`. */
export function useRemoteWriter(write: (writes: readonly VariableWrite[]) => Promise<void>, program: Project | undefined): RemoteWriter {
  const latest = useRef(write)
  latest.current = write
  const writer = useMemo(() => new RemoteWriter(new WriteQueue((writes) => latest.current(writes))), [])
  useEffect(() => () => writer.clear(), [writer, program])
  return writer
}

/** What the drive needs of the VM (`useVm`). */
export interface RemoteVm {
  readonly running: boolean
  readonly busy: boolean
  /** The program on the board that the writer writes to; undefined when it is not certain. */
  readonly program: Project | undefined
  /** Runs the project's program, `fresh`: loaded again whatever is there. */
  readonly start: (fresh: boolean) => Promise<void> | undefined
  readonly safeStop: () => Promise<void>
}

/**
 * The drive: while it is on, the pointer, the keys and the gamepad move the panel's controls and each goes to the variable it is
 * bound to. `toggle` starts it, with the project's `program` loaded and run first when it is not the one that runs (`why`: what is
 * missing for it); a control with a default goes there first. It ends when the program does, or the view is left; what is sprung goes to its rest then. A window that loses the
 * focus lets go of the pointer and the keys only: the gamepad drives on. While it is on, the board the app is connected to (`link`)
 * stops when the app falls silent, unless the panel says not to.
 */
export function useRemoteDrive(state: RemotePanelState, vm: RemoteVm, writer: RemoteWriter, program: Project, live: LiveView, connected: boolean, link: GuardedLink) {
  const { panel, library, driving, setDriving, visible } = state
  const values = live.screen
  const [problem, setProblem] = useState<string | undefined>()
  const [pad, setPad] = useState<string | undefined>()
  const [, redraw] = useState(0)
  const why = !connected ? 'Connect the board first' : panel.widgets.length === 0 ? 'Put a widget on the panel first' : vm.busy && !driving ? 'Wait for the last command to end' : undefined
  const known = vm.program === program
  const ready = connected && vm.running && known && panel.widgets.length > 0
  /** Drive was pressed, the program is on its way to the board. */
  const [starting, setStarting] = useState(false)

  const latest = useRef({ panel, vm })
  latest.current = { panel, vm }
  /** When the user last moved a control. */
  const moved = useRef(new Map<string, number>())

  /** The variable a control writes, with its binding; undefined, with the problem said, when it cannot. */
  const boundTo = useCallback((key: string) => {
    const { panel: now, vm: board } = latest.current
    const [widget, channel] = [Number(key.slice(0, key.indexOf('.'))), key.slice(key.indexOf('.') + 1)]
    const binding = now.widgets.find((w) => w.id === widget)?.bind[channel]
    if (!binding || binding.source.kind !== 'variable' || !board.program) return undefined
    const variable = remoteById(board.program, binding.source.id, binding.source.idx)
    if (variable?.writable) return { variable, binding }
    setProblem(variable ? `${variable.name} is read only on the board.` : 'A variable of the panel is no longer in the program: choose another one.')
    return undefined
  }, [])
  const send = useCallback((write: VariableWrite) => {
    writer.write([write]).then(() => setProblem(undefined), (failure) => setProblem(errorText(failure)))
  }, [writer])

  const drive = useMemo(() => new Drive((key, place) => {
    if (key === STOP_KEY) {
      if (place === 1) void latest.current.vm.safeStop()
      return
    }
    moved.current.set(key, performance.now())
    redraw((n) => n + 1)
    const bound = boundTo(key)
    if (!bound) return
    const { variable, binding } = bound
    send({ variable: variable.id, value: valueAt(variable.type, place, binding), ...(variable.element === undefined ? {} : { element: variable.element }) })
  }), [boundTo, send])

  /** What the user entered last, by channel, shown until the board's value is there. */
  const entered = useRef(new Map<string, string>())
  const enter = (key: string, text: string) => {
    const bound = boundTo(key)
    if (!bound) return
    const taken = accept(bound.variable, typed(bound.variable.type, text))
    if (!taken.ok) return setProblem(taken.error)
    moved.current.set(key, performance.now())
    entered.current.set(key, text)
    send(taken.write)
  }

  const controls = useMemo(() => [...(panel.stop ? [{ key: STOP_KEY, kind: 'flag' as const, spring: true, input: panel.stop }] : []), ...panel.widgets.flatMap((w) => {
    const def = library.widgets.get(w.type)
    return (def?.channels ?? []).filter((c) => c.dir === 'control' && c.kind !== 'text').map((c) => {
      const binding = w.bind[c.id]
      const variable = binding?.source.kind === 'variable' ? remoteById(program, binding.source.id, binding.source.idx) : undefined
      const step = binding && variable && c.kind !== 'flag' ? stepOf(variable.type, binding) : undefined
      return { key: channelKey(w.id, c.id), kind: c.kind, spring: springs(w, def!, c), input: w.input[c.id] ?? {},
        ...(binding?.rest === undefined ? {} : { rest: restOf(c.kind, binding) }),
        ...(step === undefined ? {} : { step: step / Math.abs(binding!.to - binding!.from), snap: (place: number) => snapped(place, binding!, step, restOf(c.kind, binding)) }) }
    })
  })], [panel, library, program])
  useEffect(() => drive.configure(controls), [drive, controls])

  const toggle = () => {
    if (driving) return setDriving(false)
    if (ready) return setDriving(true)
    setStarting(true)
    // The program is loaded unless this session did and it only waits: what is written to must be what is there.
    void Promise.resolve(vm.start(!known)).finally(() => setStarting(false))
  }
  useEffect(() => {
    if (!starting || !ready || !visible) return
    setStarting(false)
    setDriving(true)
  }, [starting, ready, visible, setDriving])
  // The drive ends with what it needs.
  useEffect(() => { if (driving && !ready) setDriving(false) }, [driving, ready, setDriving])
  useEffect(() => {
    if (!driving) return
    setProblem(undefined)
    const down = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event)) return
      if (!drive.keyDown(event.code)) return
      event.preventDefault()
      event.stopPropagation()
    }
    const up = (event: KeyboardEvent) => drive.keyUp(event.code)
    const away = () => drive.releaseHands()
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', away)
    drive.begin()
    let last = performance.now()
    const looks = setInterval(() => {
      const now = performance.now()
      drive.tick(Math.min(100, now - last), readPad())
      last = now
    }, LOOK_MS)
    return () => {
      clearInterval(looks)
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', away)
      drive.release()
    }
  }, [driving, drive])

  const guard = useMemo(() => new LinkGuard(link), [link])
  const guarded = driving && panel.stopOnLoss !== false
  useEffect(() => {
    if (!guarded) return
    guard.on().catch((failure) => setProblem(`The board does not stop when the link is lost: ${errorText(failure)}`))
    // A link that is lost here took the dead-man with it.
    return () => { guard.off().catch(() => undefined) }
  }, [guarded, guard])

  useEffect(() => {
    const look = () => setPad(padName())
    look()
    window.addEventListener('gamepadconnected', look)
    window.addEventListener('gamepaddisconnected', look)
    return () => { window.removeEventListener('gamepadconnected', look); window.removeEventListener('gamepaddisconnected', look) }
  }, [])

  const boardPlace = (w: RemoteWidget, channel: string): number | undefined => {
    const b = w.bind[channel]
    return b && placeOf(given({ element: elementOf(b.source) ?? 0 }, values?.value(sourceLiveKey(b.source))), b)
  }
  // A control nobody holds goes on from what the board has.
  useEffect(() => {
    const now = performance.now()
    for (const w of panel.widgets) for (const c of library.widgets.get(w.type)?.channels ?? []) {
      const key = channelKey(w.id, c.id)
      const place = c.dir === 'control' && now - (moved.current.get(key) ?? -Infinity) > ANSWER_MS ? boardPlace(w, c.id) : undefined
      if (place !== undefined) drive.follow(key, place)
    }
  })

  /** What the channels of a widget show: the user's hand while it is on a control (and until the board answered), else the board's value. */
  const shown = (w: RemoteWidget, def: WidgetDef): Record<string, ChannelState> => Object.fromEntries(def.channels.map((c) => {
    const key = channelKey(w.id, c.id)
    const binding = w.bind[c.id]
    const mine = c.dir === 'control' && driving && (drive.held(key) || performance.now() - (moved.current.get(key) ?? -Infinity) < ANSWER_MS) ? drive.place(key) : undefined
    const element = binding && elementOf(binding.source)
    const raw = binding && values?.value(sourceLiveKey(binding.source))
    const value = raw === undefined ? undefined : given(element === undefined ? {} : { element }, raw)
    const place = mine ?? (binding && boardPlace(w, c.id)) ?? (c.dir === 'control' ? drive.place(key) ?? restOf(c.kind, binding) : undefined)
    const text = mine !== undefined && binding ? textOf(Number((binding.from + (binding.to - binding.from) * mine).toPrecision(5))) : textOf(value)
    const { from, to } = binding ?? usualRange(c.kind)
    const typedNow = c.dir === 'control' && c.kind === 'text' && performance.now() - (moved.current.get(key) ?? -Infinity) < ANSWER_MS ? entered.current.get(key) : undefined
    const now = { place, held: driving && drive.held(key), text: typedNow ?? text, from: String(from), to: String(to) }
    if (c.kind !== 'line' || !binding) return [c.id, { ...now, on: (place ?? 0) >= 0.5 }]
    const { source } = binding
    const name = (source.kind === 'variable' ? remoteById(program, source.id, source.idx)?.name : undefined) ?? c.label
    const history = () => {
      const all = live.history(sourceLiveKey(source))
      return element === undefined ? all : all.flatMap(({ at, value: whole }) => { const one = given({ element }, whole); return typeof one === 'number' || typeof one === 'boolean' ? [{ at, value: one }] : [] })
    }
    return [c.id, { ...now, on: false, line: { name, history } }]
  }))

  const hands: ControlHands = { touch: (key, place) => drive.touch(key, place), letGo: (key) => drive.letGo(key), flip: (key) => drive.flip(key), enter }
  return { why, starting, toggle, problem, pad, shown, hands }
}

export type RemoteDriveState = ReturnType<typeof useRemoteDrive>
