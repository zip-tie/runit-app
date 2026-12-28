import { useMemo } from 'react'
import type { Point } from '@ui/canvas/geometry'
import { CLICK_SLOP } from '@ui/canvas/usePanZoom'
import { useDrag } from '@ui/canvas/useDrag'
import { CableView } from './CableView'
import type { DeskBoard, LinkLine } from './desk'
import { PartBody } from './PartView'
import { pinPoint, wireEnd, wirePath } from './placement'
import type { WireEndAt } from './placement'
import { partSizePx } from './view'
import { BOARD_PART } from './wiring'
import type { CanvasPin } from './wiring'
import { isOpen, isUpright, PinDots, WireEnd, WireLine } from './WireView'

/** Its pins do not speak up: their size does not follow the zoom, so nothing is drawn anew by it. */
const STILL = 1
const none = () => undefined

/** A board of the desk that is not worked on, all that is round it with it: a drag moves the whole, a click works on it. */
export function OtherBoard({ board, zoom, isBusy, onDragging, onMoved, onOpen }: {
  board: DeskBoard & { readonly at: Point }
  zoom: number
  /** A press here is about something else: a wire is being made, or a pin of the shown board is nearer. */
  isBusy: (event: React.PointerEvent) => boolean
  onDragging: (to: Point | undefined) => void
  onMoved: (to: Point) => void
  /** `device`: the one clicked; none: the board itself. */
  onOpen: (device?: number) => void
}) {
  const { scene, name, at } = board
  const drag = useDrag(at, zoom, { slop: CLICK_SLOP, free: true })
  const drawn = useMemo(() => {
    const { parts, places, wires, cables } = scene
    const partOf = (key: string) => parts.find((p) => p.key === key)!
    const end = (pin: CanvasPin): WireEndAt => wireEnd(partOf(pin.part), pin, places.get(pin.part)!)
    const lines = wires.map((wire) => { const [a, b] = [end(wire.from), end(wire.to)]; return { wire, a, b, d: wirePath(a, b) } })
    const kinds = new Map([...wires.flatMap((w) => [[w.from.key, w.kind], [w.to.key, w.kind]] as const), ...cables.flatMap((c) => [[c.pin.key, 'supply'], ...(c.ground ? [[c.ground.key, 'ground']] : [])] as [string, string][])])
    const dots = parts.flatMap((part) => part.pins.map((pin) => ({ pin, ...pinPoint(pin, places.get(part.key)!), look: `wiring-pin is-${pin.shape} ${kinds.has(pin.key) ? `is-${kinds.get(pin.key)}` : ''} ${pin.role.kind === 'none' ? 'is-none' : ''}` })))
    const cable = (c: (typeof cables)[number]) => <CableView key={c.key} cable={c} part={partOf(c.pin.part)} plus={end(c.pin)} minus={c.ground && end(c.ground)} places={places} mV={undefined} look="" onSelect={none} onHover={none} />
    return (
      <>
        {cables.filter((c) => !isUpright(c)).map(cable)}
        {lines.map(({ wire, d }) => <WireLine key={wire.key} d={d} kind={wire.kind} />)}
        {parts.map((part) => {
          const corner = places.get(part.key)!
          const { width, height } = partSizePx(part)
          return (
            <g key={part.key} className="wiring-part" transform={`translate(${corner.x} ${corner.y})`} {...(part.device ? { 'data-device': part.device.id } : {})}>
              <title>{`${name}: ${part.label}. Click to work on it, drag to move the board.`}</title>
              <text className={`wiring-part-name ${part.key === BOARD_PART ? 'is-board' : ''}`} x={0} y={-10}>{part.key === BOARD_PART ? name : part.label}</text>
              <PartBody part={part} />
              <rect className="wiring-part-tint" x={0} y={0} width={width} height={height} rx={8} />
            </g>
          )
        })}
        {lines.flatMap(({ wire, a, b }) => ([[wire.from, a], [wire.to, b]] as const).filter(([pin]) => isOpen(pin)).map(([pin, spot]) => <WireEnd key={`${wire.key}>${pin.key}`} at={spot} kind={wire.kind} />))}
        {cables.filter(isUpright).map(cable)}
        <PinDots dots={dots} zoom={STILL} />
      </>
    )
  }, [scene, name])
  return (
    <g className="wiring-other" transform={`translate(${at.x} ${at.y})`}
      onPointerDown={(event) => { if (event.button === 0 && !isBusy(event)) drag.press(event) }}
      onPointerMove={(event) => { const moved = drag.move(event); if (moved) onDragging(moved.to) }}
      onPointerUp={(event) => {
        const done = drag.release()
        if (!done) return
        onDragging(undefined)
        if (done.displaced) return onMoved(done.at)
        // The pointer is the group's while it is pressed: what is under it is asked for.
        const part = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-device]')
        onOpen(part ? Number(part.getAttribute('data-device')) : undefined)
      }}
      onPointerCancel={() => { drag.cancel(); onDragging(undefined) }}>
      {drawn}
    </g>
  )
}

/** The ends of a link's wires on the two boards, over them: the rest runs under them, as every wire does. */
export const LinkEnds = ({ line: { from, to, pins } }: { line: LinkLine }) => (pins ? <>{[from, to].map((at, i) => <WireEnd key={i} at={at as WireEndAt} kind="signal" />)}</> : null)

/** A link between two boards: its wires, or a line for one that has none to show. */
export function LinkView({ line: { from, to, name, pins } }: { line: LinkLine }) {
  if (pins) return <WireLine d={wirePath(from as WireEndAt, to as WireEndAt)} kind="signal" />
  const [a, b] = [from as Point, to as Point]
  return (
    <g className="wiring-link">
      <path d={`M ${a.x} ${a.y} L ${b.x} ${b.y}`} />
      <text className="wiring-cable-name" textAnchor="middle" x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 16}>{name}</text>
    </g>
  )
}
