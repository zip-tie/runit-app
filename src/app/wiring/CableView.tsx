import { useMemo } from 'react'
import type { Point } from '@ui/canvas/geometry'
import { feedName } from './feeds'
import { Drawing } from './PartView'
import { plugSvg } from './pieces'
import { outsidePath, PX } from './placement'
import type { WireEndAt } from './placement'
import { volts } from './supply'
import { WireLine } from './WireView'
import type { Cable, CanvasPart } from './wiring'

/** How far out of the connector the name of a cable stands: past its plug, px. */
const NAME_AT = 14 * PX
const PAST_PLUG = 34 * PX
/** How far beside its pin a cable that comes from under a device turns round. */
const TURN = 1.6 * PX

/** What feeds a pin from outside: a cable from the edge of the canvas with its plug, or the bare leads of a supply. */
export function CableView({ cable, part, plus, minus, places, mV, look, onSelect, onHover }: {
  cable: Cable
  /** What it feeds. */
  part: CanvasPart
  plus: WireEndAt
  minus: WireEndAt | undefined
  places: ReadonlyMap<string, Point>
  mV: number | undefined
  /** Whether it is selected or under the pointer, as its ends on the part have it too. */
  look: string
  onSelect: (event: React.PointerEvent) => void
  onHover: (on: boolean) => void
}) {
  const { pin, ground, feed } = cable
  const plug = useMemo(() => plugSvg({ shape: pin.shape, side: pin.side, at: ground ? [pin, ground] : [pin] }), [pin, ground])
  const upright = plug?.sleeves !== undefined
  const usb = feed.kind === 'usb'
  const className = `${pin.shape === 'xt60' ? 'is-lead' : ''} ${look}`
  const corner = places.get(pin.part)!
  const level = pin.side === 'left' || pin.side === 'right'
  const under = part.device !== undefined
  // The two turn away from each other.
  const first = level ? plus.pin.y <= (minus?.pin.y ?? Infinity) : plus.pin.x <= (minus?.pin.x ?? Infinity)
  const turn = first ? -TURN : TURN
  const lines = [...(minus ? [{ d: outsidePath(minus, under ? -turn : undefined), kind: 'ground' as const }] : []), { d: outsidePath(plus, under ? turn : undefined), kind: usb ? 'cable' as const : 'supply' as const }]
  // Where the cable is seen: past its plug, or on the far side of the device it comes from under; beside the lead that is farthest there.
  const out = (pin.side === 'left' || pin.side === 'top' ? -1 : 1) * (under ? -1 : 1)
  const by = under ? ((level ? part.w : part.h) * PX + NAME_AT / 2) * out : (plug && !upright ? PAST_PLUG : NAME_AT) * out
  // Bare leads have their name on the left: a connector with a plug stands on their right.
  const left = !level && !plug && !under
  const side = left ? Math.min(plus.exit.x, minus?.exit.x ?? Infinity) - 10 : Math.max(plus.exit.x, minus?.exit.x ?? -Infinity) + (under ? TURN : 0) + (plug ? 22 : 10)
  const name = level ? { x: plus.exit.x + by, y: Math.min(plus.exit.y, minus?.exit.y ?? Infinity) - (under ? TURN : 0) - 10 } : { x: side, y: plus.exit.y + by }
  const drawn = (svg: string | undefined) => svg !== undefined && <g transform={`translate(${corner.x} ${corner.y}) scale(${PX})`}><Drawing svg={svg} /></g>
  return (
    <g className={`wiring-cable ${look}`} onPointerDown={onSelect} onPointerEnter={() => onHover(true)} onPointerLeave={() => onHover(false)}>
      {lines.map(({ d, kind }) => <path key={kind} className="wiring-wire-hit" d={d} />)}
      {upright && drawn(plug.svg)}
      {lines.map(({ d, kind }) => <WireLine key={kind} d={d} kind={kind} className={className} />)}
      {drawn(upright ? plug.sleeves : plug?.svg)}
      <text className="wiring-cable-name" textAnchor={left || (level && out < 0) ? 'end' : 'start'} x={name.x} y={name.y}>{feedName(feed)}{mV !== undefined && <tspan dx={6}>{volts(mV)}</tspan>}</text>
    </g>
  )
}
