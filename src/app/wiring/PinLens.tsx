import { keepInside, overlaps } from '@ui/canvas/geometry'
import type { Point } from '@ui/canvas/geometry'
import type { Size } from '@ui/canvas/usePanZoom'
import { PartBody } from './PartView'
import { partRect } from './placement'
import type { Places } from './view'
import { PinDots } from './WireView'
import type { PinDot } from './WireView'
import type { CanvasPart } from './wiring'

/** Across, px. */
const SIZE = 164
/** How far over the pointer it stands, so that a finger does not cover it. */
const CLEAR = 34
const NAME = 26
/** At least this large; closer than the view by this much. */
const LEAST_ZOOM = 1.9
const CLOSER = 1.5

/** The place a wire is about to end on, enlarged beside the pointer, with the name of the pin it would take. */
export function PinLens({ parts, places, dots, at, pointer, room, zoom, name }: {
  parts: readonly CanvasPart[]
  places: Places
  dots: readonly PinDot[]
  /** What is in its middle, on the canvas. */
  at: Point
  /** Where the pointer is on the surface, and how large that is, px. */
  pointer: Point
  room: Size
  zoom: number
  name: string | undefined
}) {
  const scale = Math.max(LEAST_ZOOM, zoom * CLOSER)
  const across = SIZE / scale
  const seen = { x: at.x - across / 2, y: at.y - across / 2, width: across, height: across }
  const over = pointer.y - CLEAR - SIZE - NAME
  // Over the pointer; where there is no room above, beside it.
  const spot = keepInside(over >= 8 ? { x: pointer.x - SIZE / 2, y: over } : { x: pointer.x + CLEAR + SIZE < room.width ? pointer.x + CLEAR : pointer.x - CLEAR - SIZE, y: pointer.y - SIZE / 2 }, { width: SIZE, height: SIZE + NAME }, room)
  return (
    <div className="wiring-lens" style={{ left: spot.x, top: spot.y, width: SIZE }} aria-hidden="true">
      <svg width={SIZE} height={SIZE} viewBox={`${seen.x} ${seen.y} ${seen.width} ${seen.height}`}>
        {parts.filter((p) => overlaps(partRect(p, places.get(p.key)!), seen)).map((part) => {
          const corner = places.get(part.key)!
          return <g key={part.key} transform={`translate(${corner.x} ${corner.y})`}><PartBody part={part} /></g>
        })}
        <PinDots dots={dots.filter(({ x, y }) => x > seen.x - 20 && x < seen.x + across + 20 && y > seen.y - 20 && y < seen.y + across + 20)} zoom={scale} />
      </svg>
      <span className={name ? '' : 'is-empty'}>{name ?? 'No pin here'}</span>
    </div>
  )
}
