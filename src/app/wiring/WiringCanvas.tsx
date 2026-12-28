import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { SimHardware } from '@backend'
import { doneKey } from '@engine'
import { Button, MenuOption, OptionMenu } from '@ui/components'
import { keepInside } from '@ui/canvas/geometry'
import type { Point } from '@ui/canvas/geometry'
import { CLICK_SLOP, gridStyle, usePanZoom, worldStyle } from '@ui/canvas/usePanZoom'
import { ZoomBar } from '@ui/canvas/ZoomBar'
import { useErrors } from '../console/useConsole'
import type { DevicesState } from '../devices/useDevices'
import { useLive } from '../run/live'
import { PinControls } from '../sim/SimulatedHardware'
import { CableView } from './CableView'
import { rectsOf } from './desk'
import { FEED_LABELS, feedName } from './feeds'
import { LinkEnds, LinkView, OtherBoard } from './OtherBoard'
import { PartView } from './PartView'
import { PinLens } from './PinLens'
import { cableRect, partRect, pinPoint, PX, wireEnd, wirePath } from './placement'
import type { WireEndAt } from './placement'
import { SupplyPanel } from './SupplyPanel'
import { openPins } from './supply'
import type { Desk } from './useDesk'
import type { SupplyHint } from './supply'
import { useWiringLive } from './useWiringLive'
import type { WiringState } from './useWiring'
import { choicesOn, lineOf, lineView, linkView, partAt, pinName, pinNear, pinTitle } from './view'
import { BOARD_PART, feedFits, intakeOf } from './wiring'
import type { Cable, CanvasPart, CanvasPin, Wire } from './wiring'
import { isOpen, isUpright, PinDots, WireEnd, WireLine } from './WireView'
import '@ui/canvas/canvas.css'
import './Wiring.css'

/*
 * The device canvas: the board and the devices of the project as they are wired (useWiring.ts). A drag on the background or the board
 * moves the view, a drag on a device moves it. A wire is made from pin to pin, by a drag or by tapping both: the pins it may end on
 * light up, a lens shows the one it would take, and let go on a part rather than a pin it asks which of its pins. A press is the pin's
 * nearest to the finger, so a pin needs no aim. The wires lie under the parts: only their ends show on the connectors, and the selected
 * one or those of the pin under the pointer are seen whole. What feeds the project comes in by cables from the edge (CableView.tsx).
 * With a `desk` the project's other boards stand round this one (desk.ts), drawn only: a click on one goes on with that board's own
 * canvas, the view where it was.
 */

/** How far from a pin a finger may be, px on the screen; to start a wire no farther than 2 mm of the part, so a small one can be held between its pins. */
const REACH = 14
const START_REACH = 2 * PX
/** To a pin a wire may go to, farther. */
const FIT_REACH = 26
const MENU = { width: 220, row: 34 }
/** A long strip drawn whole is larger than anything on the Code canvas. */
const LEAST_ZOOM = 0.1

/** A choice asked for on the canvas: which pin a wire goes to, or what is plugged into an inlet. */
interface AskMenu {
  readonly title: string
  readonly at: Point
  readonly choices: readonly { readonly key: string; readonly label: string; readonly choose: () => void }[]
}

export function WiringCanvas({ state, devices, desk, hardware, onOpenDetails, onRemove }: { state: WiringState; devices: DevicesState; /** The other boards; absent: this one alone. */ desk?: Desk | undefined; hardware?: SimHardware; onOpenDetails: () => void; /** Removes the selected device; absent: it may not be. */ onRemove?: () => void }) {
  const { parts, wires, cables, loose, supply, selectedWire, selectedCable, note, setNote } = state
  const errors = useErrors()
  const program = useLive()
  const live = useWiringLive(state, devices, true)
  /** A part held: where it is now. */
  const [held, setHeld] = useState<{ readonly key: string; readonly at: Point } | undefined>()
  const places = useMemo(() => (held ? new Map(state.places).set(held.key, held.at) : state.places), [state.places, held])
  /** Another board held: where it is now. */
  const [heldBoard, setHeldBoard] = useState<{ readonly id: number; readonly at: Point } | undefined>()
  const others = (desk?.others ?? []).map((b) => (b.id === heldBoard?.id ? { ...b, at: heldBoard.at } : b))
  /** The links between the boards; a board on the move leaves its own behind, so none is drawn until it is let go. */
  const joined = heldBoard ? [] : desk?.links ?? []
  const taken = () => others.flatMap((b) => rectsOf(b.scene, b.at))
  /** The pin a wire starts from, and where the pointer has it while it is dragged. */
  const [picked, setPicked] = useState<CanvasPin | undefined>()
  const [draft, setDraft] = useState<Point | undefined>()
  /** The pointer over the canvas while a wire is made, for the lens. */
  const [aim, setAim] = useState<Point | undefined>()
  /** The device whose open terminals are wired one after another: picked from a hint. */
  const [guided, setGuided] = useState<string | undefined>()
  const [menu, setMenu] = useState<AskMenu | undefined>()
  const [over, setOver] = useState<string | undefined>()
  /** The wire or the cable under the pointer: its ends on the parts light up with it. */
  const [near, setNear] = useState<string | undefined>()
  const hover = (key: string, on: boolean) => setNear((now) => (on ? key : now === key ? undefined : now))
  /** The supply whose line is lit, the rest greyed: until something else is picked. */
  const [traced, setTraced] = useState<string | undefined>()
  const selectLine = (key: string | undefined) => { setTraced(undefined); state.selectLine(key) }
  const press = useRef<{ readonly pin: CanvasPin; readonly id: number; readonly x: number; readonly y: number; moved: boolean } | undefined>(undefined)

  const partOf = (key: string): CanvasPart | undefined => parts.find((p) => p.key === key)
  const pinOf = (key: string | undefined): CanvasPin | undefined => (key === undefined ? undefined : parts.flatMap((p) => p.pins).find((p) => p.key === key))
  const titleOf = (pin: CanvasPin): string => pinTitle(partOf(pin.part)!, pin)
  const selected = devices.selectedDevice && parts.find((p) => p.device?.id === devices.selectedDevice!.id)

  const view = usePanZoom({
    kept: state.view, least: LEAST_ZOOM,
    content: () => [...parts.map((p) => partRect(p, places.get(p.key)!)), ...taken()],
    keep: () => selected && partRect(selected, places.get(selected.key)!),
  })
  const { zoom } = view.viewport
  const hasDesk = desk !== undefined
  const alone = useRef(!hasDesk)
  useLayoutEffect(() => {
    if (!desk) {
      if (!alone.current) view.fit()
      alone.current = true
      return
    }
    alone.current = false
    const { left, top } = view.surface.current!.getBoundingClientRect()
    const seen = desk.view.current
    if (seen) view.goOn({ zoom: seen.zoom, x: seen.x - left + desk.own.place.x * seen.zoom, y: seen.y - top + desk.own.place.y * seen.zoom })
    else view.fit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasDesk])
  useEffect(() => {
    const now = state.view.viewport.current
    if (!desk || !now) return
    const { left, top } = view.surface.current!.getBoundingClientRect()
    desk.view.current = { zoom: now.zoom, x: now.x + left - desk.own.place.x * now.zoom, y: now.y + top - desk.own.place.y * now.zoom }
  })
  const deviceId = selected?.device?.id
  useEffect(() => setTraced(undefined), [deviceId])
  // The pin of a wire being made may go with its device (an undo, a device removed).
  const from = picked && pinOf(picked.key)
  const fits = useMemo(() => (from ? state.offered(from) : new Set<string>()), [from, state.offered])
  const tracedNet = from ? undefined : supply.nets.find((n) => n.id === traced)
  const line = useMemo(() => tracedNet && lineOf(tracedNet, wires), [tracedNet, wires])
  /** Whether something is on the lit line, or beside it. */
  const lit = (on: boolean | undefined): string => (line ? (on ? 'is-lit' : 'is-dim') : '')
  const corner = (pin: CanvasPin): Point => pinPoint(pin, places.get(pin.part)!)
  const end = (pin: CanvasPin): WireEndAt => wireEnd(partOf(pin.part)!, pin, places.get(pin.part)!)
  const under = (event: { readonly clientX: number; readonly clientY: number }): CanvasPin | undefined => {
    const at = view.toCanvas(event.clientX, event.clientY)
    return (from && pinNear(parts, places, at, FIT_REACH / zoom, (p) => fits.has(p.key))) ?? pinNear(parts, places, at, Math.min(REACH / zoom, START_REACH))
  }

  const drop = () => { setPicked(undefined); setDraft(undefined); setAim(undefined); setMenu(undefined); setGuided(undefined) }
  /** Asks at a point of the surface. */
  const ask = (title: string, at: Point, choices: AskMenu['choices']) => {
    const room = state.view.surfaceSize.current
    setMenu({ title, choices, at: keepInside(at, { width: MENU.width, height: Math.min(choices.length * MENU.row, room.height / 2) }, room) })
  }
  const link = (a: CanvasPin, b: CanvasPin) => {
    const fit = state.fit(a, b)
    if (!fit.ok) return setNote(fit.why)
    drop()
    const next = guided === fit.from.part ? openPins(partOf(guided)!, wires, cables).find((p) => p.key !== fit.from.key) : undefined
    const changed = state.connect(a, b)
    const made = `${titleOf(fit.from)} is on ${titleOf(fit.to)}.${next ? ` Next: ${next.label}.` : ''}`
    setNote(made)
    if (next) pickOpen(next, false)
    if (changed && state.trying) void state.tryOn([changed]).then((said) => setNote(`${made} ${said}`))
  }
  /** Starts a wire at a device's open terminal, both ends of it in sight (`go`), else just moved into sight. */
  const pickOpen = (pin: CanvasPin, go: boolean) => {
    const rects = linkView(parts, places, pin, state.offered(pin))
    if (go) view.goTo(rects)
    else view.show(rects[0]!)
    selectLine(undefined)
    setPicked(pin)
    setGuided(pin.part)
    view.surface.current?.focus()
  }
  /** What may be plugged into an inlet. */
  const askFeed = (pin: CanvasPin) => ask(`What feeds ${pin.label}`, view.toSurface(corner(pin)), (['battery', 'supply', 'usb'] as const).filter((kind) => feedFits(pin, kind))
    .map((kind) => ({ key: kind, label: FEED_LABELS[kind], choose: () => { drop(); state.plugIn(pin, kind) } })))
  /** Lights the line of a supply, all of it in sight; the one that is lit goes out, as with none asked for. */
  const trace = (id: string | undefined) => {
    const net = supply.nets.find((n) => n.id === id)
    drop()
    setNote(undefined)
    if (!net || tracedNet?.id === id) return selectLine(undefined)
    selectLine(net.cable?.key)
    setTraced(id)
    const { cable } = net
    view.goTo([...lineView(parts, places, lineOf(net, wires)), ...(cable ? [cableRect(cable.pin, places.get(cable.pin.part)!)] : [])])
  }
  const showHint = (hint: SupplyHint) => {
    if (hint.net !== undefined) return trace(hint.net)
    drop()
    setNote(undefined)
    setTraced(undefined)
    const part = partOf(hint.parts.find((k) => k !== BOARD_PART) ?? BOARD_PART)
    const pin = pinOf(hint.pin)
    if (part?.device) devices.select({ kind: 'device', id: part.device.id })
    if (pin?.part === BOARD_PART) { view.goTo(linkView(parts, places, pin, new Set())); askFeed(pin) } else if (pin) pickOpen(pin, true)
    else if (part) view.show(partRect(part, places.get(part.key)!))
  }
  /** A wire let go on a part, not on a pin: the one pin of it that fits, or the user's choice of them. */
  const offer = (a: CanvasPin, part: CanvasPart, event: { readonly clientX: number; readonly clientY: number }) => {
    const choices = choicesOn(part, places.get(part.key)!, view.toCanvas(event.clientX, event.clientY), fits)
    if (choices.length === 1) return link(a, choices[0]!)
    setDraft(undefined)
    if (choices.length === 0) { setNote(`${part.label} has no free pin for ${a.label}.`); return }
    ask(`Where ${a.label} goes`, view.local(event.clientX, event.clientY), choices.map((pin) => ({ key: pin.key, label: pinName(part, pin), choose: () => link(a, pin) })))
  }
  const tap = (pin: CanvasPin) => {
    setNote(undefined)
    setMenu(undefined)
    if (from?.key === pin.key) return drop()
    if (!from && pin.role.kind === 'inlet') { const cable = cables.find((c) => c.pin.key === pin.key); selectLine(cable?.key); return cable ? undefined : askFeed(pin) }
    if (!from || from.part === pin.part) { selectLine(undefined); setGuided(undefined); return setPicked(pin) }
    link(from, pin)
  }
  const clickPart = (part: CanvasPart, event: { readonly clientX: number; readonly clientY: number }) => {
    if (from && from.part !== part.key) return offer(from, part, event)
    drop()
    setNote(undefined)
    selectLine(undefined)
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
      if (from) setAim(view.fingers(event) > 0 ? undefined : view.toCanvas(event.clientX, event.clientY))
      return
    }
    // Nothing goes on an inlet but a cable from outside.
    if (now.pin.role.kind === 'inlet') return
    if (!now.moved && Math.hypot(event.clientX - now.x, event.clientY - now.y) < CLICK_SLOP) return
    if (!now.moved) { now.moved = true; setNote(undefined); selectLine(undefined); setGuided(undefined); setPicked(now.pin) }
    setDraft(view.toCanvas(event.clientX, event.clientY))
    setAim(view.toCanvas(event.clientX, event.clientY))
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
      selectLine(undefined)
      devices.select(undefined)
      return
    }
    press.current = undefined
    if (!now.moved) return tap(now.pin)
    const pin = under(event)
    const part = partAt(parts, places, view.toCanvas(event.clientX, event.clientY))
    const wanted = pin && pin.key !== now.pin.key && (state.fit(now.pin, pin).ok || !part || part.key === now.pin.part) ? pin : undefined
    if (!wanted && part && part.key !== now.pin.part) return offer(now.pin, part, event)
    drop()
    if (!wanted && isOnOther(view.toCanvas(event.clientX, event.clientY))) setNote('Two boards are joined by a link: Project, UART, Board link')
    if (wanted) link(now.pin, wanted)
  }
  const isOnOther = ({ x, y }: Point) => taken().some((r) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height)
  const removeWire = () => { if (selectedWire && !selectedWire.implied) { state.disconnect(selectedWire); setNote(undefined) } }
  /** What is selected goes: the wire or the cable, else the device. */
  const remove = () => {
    if (selectedWire) return removeWire()
    if (selectedCable) return state.unplug(selectedCable)
    if (!from) onRemove?.()
  }
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key.toLowerCase() === 'r' && !event.ctrlKey && !event.metaKey && selected) { event.preventDefault(); state.turn(selected) }
    if (event.key === 'Escape') { drop(); setNote(undefined); selectLine(undefined) }
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); remove() }
  }
  // A wire taken off by an undo is no longer one to speak of.
  useEffect(() => setNote(undefined), [setNote, state.part.program.blocks.length, parts.length])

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

  const wired = new Map([...wires.flatMap((w) => [[w.from.key, w.kind], [w.to.key, w.kind]] as const), ...cables.flatMap((c) => [[c.pin.key, 'supply'], ...(c.ground ? [[c.ground.key, 'ground']] : [])] as [string, string][])])
  const adrift = new Map(loose.map((l) => [l.pin.key, devices.pinName(l.at.device, l.at.pin)]))
  const covered = new Set(cables.filter(isUpright).flatMap((c) => [c.pin.key, ...(c.ground ? [c.ground.key] : [])]))
  const pinClass = (pin: CanvasPin): string => {
    const value = live.pin(pin)
    return [
      `wiring-pin is-${pin.shape}`, wired.has(pin.key) ? `is-${wired.get(pin.key)}` : '', pin.role.kind === 'none' ? 'is-none' : '', adrift.has(pin.key) ? 'is-adrift' : '',
      value?.kind === 'level' && value.value !== undefined ? (value.value ? 'is-high' : 'is-low') : '',
      from ? (pin.key === from.key ? 'is-picked' : fits.has(pin.key) ? 'is-fit' : 'is-off') : '', pin.key === over ? 'is-over' : '', covered.has(pin.key) ? 'is-covered' : '', lit(line?.pins.has(pin.key)),
    ].filter(Boolean).join(' ')
  }
  /** A supply of its own may go on the pin a wire starts from. */
  const feedable = from !== undefined && feedFits(from, 'supply') && intakeOf(from) !== undefined && !cables.some((c) => c.pin.key === from.key)
  /** The pin the bar is about: the one a wire starts from, else the one under the pointer. */
  const shown = from ?? pinOf(over)
  const value = shown && live.pin(shown)
  const at = shown?.role.kind === 'pin' ? shown.role.at : undefined

  const dots = parts.flatMap((part) => part.pins.map((pin) => ({ pin, ...corner(pin), look: pinClass(pin) })))
  const stateLook = (key: string, selected: string | undefined) => `${key === selected ? 'is-selected' : ''} ${key === near ? 'is-hover' : ''}`
  /** A wire: whole, or only its ends on their connectors. */
  const lookOf = (wire: Wire): string => {
    const level = live.pin(wire.to)
    return `${stateLook(wire.key, selectedWire?.key)} ${level?.kind === 'level' && level.value ? 'is-high' : ''} ${lit(line?.wires.has(wire.key))}`
  }
  const isAbove = (wire: Wire): boolean => selectedWire?.key === wire.key || [wire.from.key, wire.to.key].includes(over ?? '')
  // One that comes out between the pins of others is under theirs: their ends are over it anyway, and a wire is not over and under another.
  const lines = wires.map((wire) => { const [a, b] = [end(wire.from), end(wire.to)]; return { wire, a, b, d: wirePath(a, b), look: lookOf(wire) } })
    .sort((one, other) => Number(!!(other.a.between ?? other.b.between)) - Number(!!(one.a.between ?? one.b.between)))
  const cableLook = (cable: Cable): string => `${stateLook(cable.key, selectedCable?.key)} ${lit(cable.key === tracedNet?.id)}`
  const cableView = (cable: Cable) => (
    <CableView key={cable.key} cable={cable} part={partOf(cable.pin.part)!} plus={end(cable.pin)} minus={cable.ground && end(cable.ground)} places={places} mV={supply.nets.find((n) => n.id === cable.key)?.mV} look={cableLook(cable)} onHover={(on) => hover(cable.key, on)}
      onSelect={(event) => { if (event.button !== 0 || from || under(event)) return; event.stopPropagation(); setNote(undefined); selectLine(cable.key) }} />
  )
  const partView = (part: CanvasPart) => {
    const { className, ...about } = stateOf(part)
    return (
      <PartView key={part.key} part={part} at={places.get(part.key)!} {...(desk && !part.device ? { name: desk.own.name } : {})} zoom={zoom} className={`${className} ${lit(line?.parts.has(part.key))}`} {...about} reads={live.part(part.key)} hardware={hardware} isOver={(event) => under(event) !== undefined}
        onDragging={(to) => setHeld(to && { key: part.key, at: to })}
        onMoved={(to) => state.move(part, to, taken())}
        onClick={(event) => clickPart(part, event)} onOpen={onOpenDetails} />
    )
  }
  const target = pinOf(over)
  const aimed = target && fits.has(target.key) ? target : undefined

  return (
    <div className="wiring-screen"><div className="wiring-columns">
      <div className="wiring-stage">
      <div ref={view.surface} className={`canvas-surface wiring-surface ${view.panning ? 'is-panning' : ''} ${from ? 'is-linking' : ''}`} style={gridStyle(view.viewport)} tabIndex={0} role="application" aria-label="Device canvas"
        data-help="The project as it is wired. Drag from a pin to another, or tap both, to make a wire: it is the device's own setting, so the settings change with it."
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={() => setOver(undefined)}
        onPointerCancel={(event) => { if (press.current?.id === event.pointerId) { press.current = undefined; drop() } else view.release(event) }} onKeyDown={onKeyDown}>
        <div className="canvas-world" style={worldStyle(view.viewport)}>
          <svg className="wiring-world" style={{ '--far': Math.max(1, 1 / zoom) } as React.CSSProperties}>
            {joined.map((line) => <LinkView key={line.key} line={line} />)}
            {others.map((b) => (
              <OtherBoard key={b.id} board={b} zoom={zoom} isBusy={(event) => from !== undefined || under(event) !== undefined}
                onDragging={(at) => setHeldBoard(at && { id: b.id, at })} onMoved={(at) => desk!.move(b.id, at)} onOpen={(device) => desk!.open(b.id, device)} />
            ))}
            {cables.filter((c) => !isUpright(c)).map(cableView)}
            {lines.map(({ wire, d, look }) => (
              <g key={wire.key}>
                <path className="wiring-wire-hit" d={d} onPointerEnter={() => hover(wire.key, true)} onPointerLeave={() => hover(wire.key, false)} onPointerDown={(event) => { if (event.button !== 0 || from || under(event)) return; event.stopPropagation(); setNote(undefined); selectLine(wire.key) }}>
                  <title>{`${titleOf(wire.from)} to ${titleOf(wire.to)}`}</title>
                </path>
                <WireLine d={d} kind={wire.kind} className={look} />
              </g>
            ))}
            {parts.map(partView)}
            {lines.flatMap(({ wire, a, b, look }) => ([[wire.from, a], [wire.to, b]] as const).filter(([pin]) => isOpen(pin)).map(([pin, at]) => <WireEnd key={`${wire.key}>${pin.key}`} at={at} kind={wire.kind} className={look} />))}
            {cables.flatMap((c) => [[c, c.pin, 'supply'], [c, c.ground, 'ground']] as const).map(([cable, pin, kind]) => (pin && isOpen(pin) ? <WireEnd key={`cable>${pin.key}`} at={end(pin)} kind={kind} className={cableLook(cable)} /> : null))}
            {cables.filter(isUpright).map(cableView)}
            {lines.filter(({ wire }) => isAbove(wire)).map(({ wire, d, look }) => <WireLine key={wire.key} d={d} kind={wire.kind} className={`is-above ${look}`} />)}
            {joined.map((line) => <LinkEnds key={line.key} line={line} />)}
            {from && draft && <path className="wiring-draft" d={wirePath(end(from), aimed ? end(aimed) : draft)} />}
            <PinDots dots={dots} zoom={zoom} />
          </svg>
        </div>
      </div>
      {menu && (
        <OptionMenu className="wiring-menu" aria-label={menu.title} style={{ left: menu.at.x, top: menu.at.y, width: MENU.width }} onCancel={drop}>
          {menu.choices.map(({ key, label, choose }, i) => <MenuOption key={key} className="wiring-menu-pin" autoFocus={i === 0} onChoose={choose}>{label}</MenuOption>)}
        </OptionMenu>
      )}
      {from && aim && !menu && (draft || aimed) && (
        <PinLens parts={parts} places={places} dots={dots} at={aimed ? corner(aimed) : aim} pointer={view.toSurface(aim)} room={state.view.surfaceSize.current} zoom={zoom} name={aimed && pinName(partOf(aimed.part)!, aimed)} />
      )}
      <div className="wiring-bar" role="status">
        <span className={`wiring-bar-text ${note ? 'is-note' : ''}`}>
          {note ?? (selectedCable
            ? `${feedName(selectedCable.feed)} on ${titleOf(selectedCable.pin)}`
            : selectedWire
            ? `${titleOf(selectedWire.from)} to ${titleOf(selectedWire.to)}${selectedWire.implied ? ' (comes with the connector)' : ''}`
            : shown
            ? `${titleOf(shown)}${adrift.has(shown.key) ? `, set to ${adrift.get(shown.key)}, which is on no connector` : ''}${from ? ': pick a lit pin' : ''}`
            : parts.length === 1 ? 'No devices yet: add one on the left' : 'Drag from pin to pin to wire')}
        </span>
        {!note && value?.value !== undefined && <b>{value.kind === 'level' ? (value.value ? 'High' : 'Low') : `${(value.value).toFixed(2)} V`}</b>}
        {!note && from && at && hardware && <PinControls hardware={hardware} device={at.device} pin={at.pin} />}
        {selectedWire && <Button size="sm" variant="danger" disabled={selectedWire.implied === true} onClick={removeWire}>Remove the wire</Button>}
        {selectedCable && <Button size="sm" variant="danger" onClick={remove}>Unplug</Button>}
        {from && feedable && <Button size="sm" title="Feeds this pin from a power supply of its own" onClick={() => { drop(); state.plugIn(from, 'supply') }}>Own power supply</Button>}
        {from && at && <Button size="sm" title="What the pin is set up as, and its value now" onClick={() => { drop(); devices.selectPin(at.device, at.pin); onOpenDetails() }}>Pin settings</Button>}
        {from && <Button size="sm" onClick={drop}>Cancel</Button>}
      </div>
      <ZoomBar view={view} showAll="Show all the parts" />
      </div>
      <SupplyPanel state={state} traced={tracedNet?.id} onTrace={trace} onShow={showHint} onPlug={(kind) => {
        const pin = state.inletFor(kind)
        if (!pin) return
        drop()
        setTraced(undefined)
        state.plugIn(pin, kind)
        view.show(cableRect(pin, places.get(pin.part)!))
        view.surface.current?.focus()
      }} />
    </div></div>
  )
}
