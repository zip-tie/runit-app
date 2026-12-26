import { useEffect, useMemo, useRef, useState } from 'react'
import type { SimHardware } from '@backend'
import { doneKey } from '@engine'
import { Button, MenuOption, OptionMenu } from '@ui/components'
import type { Point } from '@ui/canvas/geometry'
import { CLICK_SLOP, gridStyle, usePanZoom, worldStyle } from '@ui/canvas/usePanZoom'
import { ZoomBar } from '@ui/canvas/ZoomBar'
import { useErrors } from '../console/useConsole'
import type { DevicesState } from '../devices/useDevices'
import { useLive } from '../run/live'
import { PinControls } from '../sim/SimulatedHardware'
import { PartView } from './PartView'
import { partRect, pinPoint, PX, wirePath } from './placement'
import { SupplyPanel } from './SupplyPanel'
import { useWiringLive } from './useWiringLive'
import type { WiringState } from './useWiring'
import { choicesOn, fitting, partAt, pinNear, pinTitle } from './view'
import { BOARD_PART } from './wiring'
import type { CanvasPart, CanvasPin } from './wiring'
import '@ui/canvas/canvas.css'
import './Wiring.css'

/*
 * The device canvas: the board and the devices of the project as they are wired (useWiring.ts). A drag on the background or the board
 * moves the view, a drag on a device moves it. A wire is made from pin to pin, by a drag or by tapping both: the pins it may end on
 * light up, and let go on a part rather than a pin it asks which of its pins. A press is the pin's nearest to the finger, so a pin
 * needs no aim.
 */

/** How far from a pin a finger may be, px on the screen; to start a wire no farther than 2 mm of the part, so a small one can be held between its pins. */
const REACH = 14
const START_REACH = 2 * PX
const MENU = { width: 220, row: 34, margin: 8 }

interface LinkMenu {
  readonly from: CanvasPin
  readonly at: Point
  readonly choices: readonly CanvasPin[]
}

export function WiringCanvas({ state, devices, hardware, onOpenDetails }: { state: WiringState; devices: DevicesState; hardware?: SimHardware; onOpenDetails: () => void }) {
  const { parts, wires, loose, supply, selectedWire } = state
  const errors = useErrors()
  const program = useLive()
  const live = useWiringLive(state, devices, true)
  /** A part held: where it is now. */
  const [held, setHeld] = useState<{ readonly key: string; readonly at: Point } | undefined>()
  const places = useMemo(() => (held ? new Map(state.places).set(held.key, held.at) : state.places), [state.places, held])
  /** The pin a wire starts from, and where the pointer has it while it is dragged. */
  const [picked, setPicked] = useState<CanvasPin | undefined>()
  const [draft, setDraft] = useState<Point | undefined>()
  const [menu, setMenu] = useState<LinkMenu | undefined>()
  const [over, setOver] = useState<string | undefined>()
  /** What became of the last wire. */
  const [note, setNote] = useState<string | undefined>()
  const press = useRef<{ readonly pin: CanvasPin; readonly id: number; readonly x: number; readonly y: number; moved: boolean } | undefined>(undefined)

  const partOf = (key: string): CanvasPart | undefined => parts.find((p) => p.key === key)
  const pinOf = (key: string | undefined): CanvasPin | undefined => (key === undefined ? undefined : parts.flatMap((p) => p.pins).find((p) => p.key === key))
  const titleOf = (pin: CanvasPin): string => pinTitle(partOf(pin.part)!, pin)
  const selected = devices.selectedDevice && parts.find((p) => p.device?.id === devices.selectedDevice!.id)

  const view = usePanZoom({
    kept: state.view,
    content: () => parts.map((p) => partRect(p, places.get(p.key)!)),
    keep: () => selected && partRect(selected, places.get(selected.key)!),
  })
  const { zoom } = view.viewport
  // The pin of a wire being made may go with its device (an undo, a device removed).
  const from = picked && pinOf(picked.key)
  const fits = useMemo(() => (from ? fitting(parts, from, state.fit) : new Set<string>()), [parts, from, state.fit])
  const corner = (pin: CanvasPin): Point => pinPoint(pin, places.get(pin.part)!)
  const under = (event: { readonly clientX: number; readonly clientY: number }): CanvasPin | undefined => {
    const at = view.toCanvas(event.clientX, event.clientY)
    return (from && pinNear(parts, places, at, REACH / zoom, (p) => fits.has(p.key))) ?? pinNear(parts, places, at, Math.min(REACH / zoom, START_REACH))
  }

  const drop = () => { setPicked(undefined); setDraft(undefined); setMenu(undefined) }
  const link = (a: CanvasPin, b: CanvasPin) => {
    drop()
    const fit = state.fit(a, b)
    if (!fit.ok) return setNote(fit.why)
    const changed = state.connect(a, b)
    const made = `${titleOf(fit.from)} is on ${titleOf(fit.to)}.`
    setNote(made)
    if (changed && state.trying) void state.tryOn(changed).then((said) => setNote(`${made} ${said}`))
  }
  /** A wire let go on a part, not on a pin: the one pin of it that fits, or the user's choice of them. */
  const offer = (a: CanvasPin, part: CanvasPart, event: { readonly clientX: number; readonly clientY: number }) => {
    const choices = choicesOn(part, places.get(part.key)!, view.toCanvas(event.clientX, event.clientY), fits)
    if (choices.length === 1) return link(a, choices[0]!)
    setDraft(undefined)
    if (choices.length === 0) { setNote(`${part.label} has no free pin for ${a.label}.`); return }
    const at = view.local(event.clientX, event.clientY)
    const { width, height } = state.view.surfaceSize.current
    const tall = Math.min(choices.length * MENU.row, height / 2)
    setMenu({ from: a, choices, at: { x: Math.max(MENU.margin, Math.min(at.x, width - MENU.width - MENU.margin)), y: Math.max(MENU.margin, Math.min(at.y, height - tall - MENU.margin)) } })
  }
  const tap = (pin: CanvasPin) => {
    setNote(undefined)
    setMenu(undefined)
    if (from?.key === pin.key) return drop()
    if (!from || from.part === pin.part) { state.selectWire(undefined); return setPicked(pin) }
    if (fits.has(pin.key)) return link(from, pin)
    const fit = state.fit(from, pin)
    if (!fit.ok) setNote(fit.why)
  }
  const clickPart = (part: CanvasPart, event: { readonly clientX: number; readonly clientY: number }) => {
    if (from && from.part !== part.key) return offer(from, part, event)
    drop()
    setNote(undefined)
    state.selectWire(undefined)
    devices.select(part.device && { kind: 'device', id: part.device.id })
  }

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    setMenu(undefined)
    const pin = press.current ? undefined : under(event)
    if (!pin) { view.press(event); return }
    event.currentTarget.setPointerCapture(event.pointerId)
    press.current = { pin, id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
  }
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const now = press.current
    if (now?.id !== event.pointerId) {
      view.move(event)
      setOver(view.fingers(event) > 0 ? undefined : under(event)?.key)
      return
    }
    if (!now.moved && Math.hypot(event.clientX - now.x, event.clientY - now.y) < CLICK_SLOP) return
    if (!now.moved) { now.moved = true; setNote(undefined); state.selectWire(undefined); setPicked(now.pin) }
    setDraft(view.toCanvas(event.clientX, event.clientY))
    setOver(under(event)?.key)
  }
  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const now = press.current
    if (now?.id !== event.pointerId) {
      if (!view.release(event)?.click) return
      const part = partAt(parts, places, view.toCanvas(event.clientX, event.clientY))
      if (part) return clickPart(part, event)
      drop()
      setNote(undefined)
      state.selectWire(undefined)
      devices.select(undefined)
      return
    }
    press.current = undefined
    if (!now.moved) return tap(now.pin)
    const pin = under(event)
    const part = partAt(parts, places, view.toCanvas(event.clientX, event.clientY))
    if (pin && pin.key !== now.pin.key && (fits.has(pin.key) || !part || part.key === now.pin.part)) return link(now.pin, pin)
    if (part && part.key !== now.pin.part) return offer(now.pin, part, event)
    drop()
  }
  const removeWire = () => { if (selectedWire && !selectedWire.implied) { state.disconnect(selectedWire); setNote(undefined) } }
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key.toLowerCase() === 'r' && !event.ctrlKey && !event.metaKey && selected) state.turn(selected)
    if (event.key === 'Escape') { drop(); setNote(undefined); state.selectWire(undefined) }
    if (event.key === 'Delete' || event.key === 'Backspace') { if (selectedWire) event.preventDefault(); removeWire() }
  }
  // A wire taken off by an undo is no longer one to speak of.
  useEffect(() => setNote(undefined), [state.part.program.blocks.length, parts.length])

  /** What a part is drawn as: wrong, warned of, driven by a block now. */
  const stateOf = (part: CanvasPart): { readonly className: string; readonly about?: string } => {
    const id = part.device?.id
    const classes = [part.key === selected?.key ? 'is-selected' : '']
    if (id === undefined) return { className: classes.join(' ') }
    const wrong = [
      ...(state.mistakes.get(id) ?? []),
      ...((errors?.console.about(`device:${id}`) ?? []).filter((e) => !e.read).map((e) => e.report.message)),
      ...supply.hints.filter((h) => h.severity === 'error' && h.parts.includes(part.key)).map((h) => h.text),
    ]
    const warned = supply.hints.filter((h) => h.severity === 'warning' && h.parts.includes(part.key)).map((h) => h.text)
    const driven = state.part.program.blocks.some((b) => b.device === id && program.active(doneKey(b.id)))
    classes.push(wrong.length > 0 ? 'has-errors' : warned.length > 0 ? 'has-warnings' : '', driven ? 'is-driven' : '')
    return { className: classes.join(' '), ...(wrong.length + warned.length > 0 ? { about: [...wrong, ...warned].join('\n') } : {}) }
  }

  const wired = new Map(wires.flatMap((w) => [[w.from.key, w.kind], [w.to.key, w.kind]] as const))
  const adrift = new Map(loose.map((l) => [l.pin.key, devices.pinName(l.at.device, l.at.pin)]))
  const pinClass = (pin: CanvasPin): string => {
    const value = live.pin(pin)
    return [
      `wiring-pin is-${pin.shape}`, wired.has(pin.key) ? `is-${wired.get(pin.key)}` : '', pin.role.kind === 'none' ? 'is-none' : '', adrift.has(pin.key) ? 'is-adrift' : '',
      value?.kind === 'level' && value.value !== undefined ? (value.value ? 'is-high' : 'is-low') : '',
      from ? (pin.key === from.key ? 'is-picked' : fits.has(pin.key) ? 'is-fit' : 'is-off') : '', pin.key === over ? 'is-over' : '',
    ].filter(Boolean).join(' ')
  }
  /** The pin the bar is about: the one a wire starts from, else the one under the pointer. */
  const shown = from ?? pinOf(over)
  const value = shown && live.pin(shown)
  const at = shown?.role.kind === 'pin' ? shown.role.at : undefined

  return (
    <div className="wiring-screen"><div className="wiring-columns">
      <div className="wiring-stage">
      <div ref={view.surface} className={`canvas-surface wiring-surface ${view.panning ? 'is-panning' : ''} ${from ? 'is-linking' : ''}`} style={gridStyle(view.viewport)} tabIndex={0} role="application" aria-label="Device canvas"
        data-help="The project as it is wired. Drag from a pin to another, or tap both, to make a wire: it is the device's own setting, so the settings change with it."
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={() => setOver(undefined)}
        onPointerCancel={(event) => { if (press.current?.id === event.pointerId) { press.current = undefined; drop() } else view.release(event) }} onKeyDown={onKeyDown}>
        <div className="canvas-world" style={worldStyle(view.viewport)}>
          <svg className="wiring-world" style={{ '--far': Math.max(1, 1 / zoom) } as React.CSSProperties}>
            {parts.map((part) => (
              <PartView key={part.key} part={part} at={places.get(part.key)!} zoom={zoom} {...stateOf(part)} reads={live.part(part.key)} hardware={hardware} isOver={(event) => under(event) !== undefined}
                onDragging={(to) => setHeld(to && { key: part.key, at: to })}
                onMoved={(to) => state.move(part, to)}
                onClick={(event) => clickPart(part, event)} onOpen={onOpenDetails} />
            ))}
            {wires.map((wire) => {
              const d = wirePath(corner(wire.from), wire.from.side, corner(wire.to), wire.to.side)
              const level = live.pin(wire.to)
              return (
                <g key={wire.key} className={`wiring-wire is-${wire.kind} ${wire.implied ? 'is-implied' : ''} ${selectedWire?.key === wire.key ? 'is-selected' : ''} ${level?.kind === 'level' && level.value ? 'is-high' : ''}`}>
                  <path className="wiring-wire-hit" d={d} onPointerDown={(event) => { if (event.button !== 0 || from || under(event)) return; event.stopPropagation(); setNote(undefined); state.selectWire(wire.key) }}>
                    <title>{`${titleOf(wire.from)} to ${titleOf(wire.to)}`}</title>
                  </path>
                  <path className="wiring-wire-edge" d={d} />
                  <path className="wiring-wire-line" d={d} />
                </g>
              )
            })}
            {parts.map((part) => part.pins.map((pin) => {
              const p = corner(pin)
              return <circle key={pin.key} className={pinClass(pin)} data-pin={pin.key} cx={p.x} cy={p.y} r={5} />
            }))}
            {from && draft && <path className="wiring-draft" d={wirePath(corner(from), from.side, draft)} />}
          </svg>
        </div>
      </div>
      {menu && (
        <OptionMenu className="wiring-menu" aria-label={`Where ${menu.from.label} goes`} style={{ left: menu.at.x, top: menu.at.y, width: MENU.width }} onCancel={drop}>
          {menu.choices.map((pin, i) => <MenuOption key={pin.key} className="wiring-menu-pin" autoFocus={i === 0} onChoose={() => link(menu.from, pin)}>{titleOf(pin).slice(titleOf(pin).indexOf(': ') + 2)}</MenuOption>)}
        </OptionMenu>
      )}
      <div className="wiring-bar" role="status">
        <span className={`wiring-bar-text ${note ? 'is-note' : ''}`}>
          {note ?? (selectedWire
            ? `${titleOf(selectedWire.from)} to ${titleOf(selectedWire.to)}${selectedWire.implied ? ' (comes with the connector)' : ''}`
            : shown
            ? `${titleOf(shown)}${adrift.has(shown.key) ? `, set to ${adrift.get(shown.key)}, which is on no connector` : ''}${from ? ': pick a lit pin' : ''}`
            : parts.length === 1 ? 'No devices yet: add one on the left' : 'Drag from pin to pin to wire')}
        </span>
        {!note && value?.value !== undefined && <b>{value.kind === 'level' ? (value.value ? 'High' : 'Low') : `${(value.value).toFixed(2)} V`}</b>}
        {!note && from && at && hardware && <PinControls hardware={hardware} device={at.device} pin={at.pin} />}
        {selectedWire && <Button size="sm" variant="danger" disabled={selectedWire.implied === true} onClick={removeWire}>Remove the wire</Button>}
        {from && at && <Button size="sm" title="What the pin is set up as, and its value now" onClick={() => { drop(); devices.selectPin(at.device, at.pin); onOpenDetails() }}>Pin settings</Button>}
        {from && <Button size="sm" onClick={drop}>Cancel</Button>}
      </div>
      <ZoomBar view={view} showAll="Show all the parts" />
      </div>
      <SupplyPanel state={state} onShow={(keys) => {
        const part = partOf(keys.find((k) => k !== BOARD_PART) ?? BOARD_PART)
        if (!part) return
        if (part.device) devices.select({ kind: 'device', id: part.device.id })
        view.show(partRect(part, places.get(part.key)!))
      }} />
    </div></div>
  )
}
