import { useEffect, useState } from 'react'
import { decodeEvent, DEVICE_AWAY } from '@backend'
import { Badge, Card, Sparkline } from '@ui/components'
import type { SparkMark, SparkPoint } from '@ui/components'
import { LIVE_WINDOW_MS, LivePins, NO_HISTORY, trimSamples } from './livePins'
import type { LiveKind, PinHistory } from './livePins'
import { defaultsDeviceId, isDisabledIntrMode, livePinRead, pinStartOf, pinStateOf, PIN_START_COMMANDS, answers } from './devices'
import { EVENT_FOLLOW, pinEventFilter, pinEventMark } from './pinEvents'
import type { PinEventMark } from './pinEvents'
import type { DeviceInfo, DeviceOps } from './devices'
import type { DevicesState } from './useDevices'

/*
 * A pin's value live (livePins.ts): in its row of the device's pins, and larger, with its past, at the top of its panel.
 * Shown for a pin whose state lets it be read (`livePinRead`), while the board has the device.
 */

/** The drawing moves on by itself this often: a value that does not change still holds until now. */
const REDRAW_MS = 250
/** The least span of a voltage drawing: noise of a few millivolts stays flat. */
const MIN_SPAN_V = 0.1

/** How a pin can be read now, by what `ops` says its device answers (undefined: all its descriptor has); undefined: it cannot. */
const readOf = (device: DeviceInfo, pin: number, state: DevicesState, ops: DeviceOps | undefined): LiveKind | undefined => {
  if (!state.connected || state.live.get(device.id)?.state !== 'present') return undefined
  const io = state.catalog.contracts.get('IO')
  const modeDef = io?.commands.get(PIN_START_COMMANDS.mode)
  const hasSetMode = !device.type?.pins?.fixedModes && (!modeDef || answers(state.catalog, ops, io!, modeDef, 'write'))
  return livePinRead(state.catalog, ops, device, pinStateOf(device, state.board, pin, hasSetMode, state.pinKinds))
}

/** A pin's last value and how it is read. */
export interface PinValue {
  readonly kind: LiveKind
  readonly value: number | undefined
}

export const pinValueKey = (device: number, pin: number): string => `${device}/${pin}`

/** The values of many pins now (`pinValueKey`), of those that can be read, followed while `on`. */
export const usePinValues = (pins: readonly { readonly device: number; readonly pin: number }[], state: DevicesState, on: boolean): ReadonlyMap<string, PinValue> => {
  const [values, setValues] = useState<ReadonlyMap<string, PinValue>>(new Map())
  const { services, catalog } = state
  // As text, so the watches stay while the same pins are read the same way.
  const wanted = on
    ? [...new Set(pins.flatMap(({ device, pin }) => {
      const info = state.devices.find((d) => d.id === device)
      const read = info && readOf(info, pin, state, undefined)
      return read ? [`${device}/${pin}/${read}`] : []
    }))].sort().join(' ')
    : ''
  useEffect(() => {
    setValues((v) => (v.size === 0 ? v : new Map()))
    if (wanted === '') return
    const stops = wanted.split(' ').map((text) => {
      const [device, pin, kind] = text.split('/') as [string, string, LiveKind]
      const at = services.at(Number(device))
      return at && LivePins.of(at.services.link).follow(catalog, at.device, kind, Number(pin), ({ samples }) => {
        const value = samples[samples.length - 1]?.value
        const key = pinValueKey(Number(device), Number(pin))
        setValues((all) => (all.get(key)?.value === value && all.has(key) ? all : new Map(all).set(key, { kind, value })))
      })
    })
    return () => { for (const stop of stops) stop?.() }
  }, [services, catalog, wanted])
  return values
}

const useLivePin = (device: DeviceInfo, pin: number, state: DevicesState): { readonly read?: LiveKind; readonly history: PinHistory; readonly now: number } => {
  // Only once the board said what the device answers: until then it may not have it.
  const read = state.ops === undefined ? undefined : readOf(device, pin, state, state.ops)
  const [history, setHistory] = useState<PinHistory>(NO_HISTORY)
  const [now, setNow] = useState(() => Date.now())
  const { services, catalog } = state
  useEffect(() => {
    setHistory(NO_HISTORY)
    if (!read) return
    const at = services.at(device.id)
    if (!at) return setHistory({ samples: [], failed: DEVICE_AWAY })
    const stop = LivePins.of(at.services.link).follow(catalog, at.device, read, pin, (next) => { setHistory(next); setNow(Date.now()) })
    const timer = setInterval(() => setNow(Date.now()), REDRAW_MS)
    return () => {
      clearInterval(timer)
      stop()
    }
  }, [services, catalog, device.id, read, pin])
  return { ...(read ? { read } : {}), history, now }
}

/** The pin's events of the last 30 s while `on` (the panel shows the pin live): followed on the board, then marked as they come. */
const usePinEvents = (device: DeviceInfo, pin: number, state: DevicesState, on: boolean): readonly PinEventMark[] => {
  const [marks, setMarks] = useState<readonly PinEventMark[]>([])
  const services = state.services
  const catalog = state.catalog
  useEffect(() => {
    setMarks([])
    const at = on ? services.at(device.id) : undefined
    const filter = at && pinEventFilter(catalog, at.device, pin)
    if (!at || !filter) return
    const { link } = at.services
    const off = link.on('events', (data, frame) => {
      if (link.session && frame.src !== link.session.boardId) return
      const event = decodeEvent(catalog, data)
      const now = Date.now()
      const mark = event && pinEventMark(event, at.device, pin, now)
      if (mark) setMarks((kept) => [...kept.filter((m) => m.at >= now - LIVE_WINDOW_MS), mark])
    })
    // The marks are extra: a board that does not follow (it refused) still shows the pin.
    void at.services.call(EVENT_FOLLOW.service, EVENT_FOLLOW.follow, filter, { side: 'write' }).catch(() => undefined)
    return () => {
      off()
      void at.services.call(EVENT_FOLLOW.service, EVENT_FOLLOW.unfollow, filter, { side: 'write' }).catch(() => undefined)
    }
  }, [on, services, catalog, device.id, pin])
  return marks
}

const volts = (v: number): string => `${v.toFixed(3)} V`

/** The history as the drawing's points and range, and the least and the most of it. */
const drawn = (read: LiveKind, history: PinHistory, now: number) => {
  const samples = trimSamples(history.samples, now)
  const points: SparkPoint[] = samples.map((s) => ({ x: (s.at - (now - LIVE_WINDOW_MS)) / LIVE_WINDOW_MS, y: s.value }))
  const values = samples.flatMap((s) => (s.value === undefined ? [] : [s.value]))
  const low = values.length ? Math.min(...values) : 0
  const high = values.length ? Math.max(...values) : 0
  const bottom = Math.min(0, low)
  const range = read === 'level' ? { min: 0, max: 1 } : { min: bottom, max: Math.max(high * 1.1, bottom + MIN_SPAN_V) }
  return { points, range, low, high, any: values.length > 0, value: samples[samples.length - 1]?.value }
}

const UNREAD = 'The board could not read the pin: it may not be set up this way on the board yet (Write, or send Set mode).'

function LiveValue({ read, value, failed }: { read: LiveKind; value: number | undefined; failed?: string }) {
  if (value === undefined) return <Badge tone="neutral" size="compact" title={failed ?? UNREAD}>—</Badge>
  if (read === 'level') return <Badge tone={value ? 'success' : 'neutral'} size="compact" filled={value !== 0}>{value ? 'HIGH' : 'LOW'}</Badge>
  return <span className="devices-live-value">{volts(value)}</span>
}

/** A pin's live value in its row of the pins. */
export function PinLiveCell({ device, pin, state }: { device: DeviceInfo; pin: number; state: DevicesState }) {
  const { read, history, now } = useLivePin(device, pin, state)
  if (!read) return null
  const { points, range, value } = drawn(read, history, now)
  return (
    <span className="devices-live">
      <LiveValue read={read} value={value} {...(history.failed ? { failed: history.failed } : {})} />
      <Sparkline points={points} {...range} label="The pin in the last 30 s" />
    </span>
  )
}

/** A pin's live value at the top of its panel, beside its name, over its drawing of the last 30 s (the time on its axis). */
export function PinLiveCard({ device, pin, state }: { device: DeviceInfo; pin: number; state: DevicesState }) {
  const { read, history, now } = useLivePin(device, pin, state)
  // Its events are followed and marked while it has an interrupt (its start settings, which the panel also sets on the board).
  const interrupt = pinStartOf(device.defaults, defaultsDeviceId(device), pin).interrupt
  const armed = interrupt !== undefined && !isDisabledIntrMode(interrupt.mode)
  const events = usePinEvents(device, pin, state, read !== undefined && armed)
  if (!read) return null
  const { points, range, low, high, any, value } = drawn(read, history, now)
  const marks: SparkMark[] | undefined = armed ? events.map((e) => ({ x: (e.at - (now - LIVE_WINDOW_MS)) / LIVE_WINDOW_MS, label: e.label })) : undefined
  return (
    <Card className="devices-live-card" title={read === 'level' ? 'Level' : 'Voltage'} actions={<LiveValue read={read} value={value} {...(history.failed ? { failed: history.failed } : {})} />}>
      <Sparkline points={points} {...range} size="panel" label="The pin in the last 30 s" axis={{ start: `−${LIVE_WINDOW_MS / 1000} s`, end: 'now' }} {...(marks ? { marks } : {})} />
      {read === 'voltage' && <p className="devices-hint">{any ? `Lowest ${volts(low)} · highest ${volts(high)}` : 'No reading yet.'}</p>}
      {value === undefined && history.samples.length > 0 && <p className="devices-hint">{UNREAD}</p>}
      {history.failed && <p className="devices-hint">{history.failed}</p>}
    </Card>
  )
}
