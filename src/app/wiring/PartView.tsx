import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import type { SimHardware } from '@backend'
import type { Point } from '@ui/canvas/geometry'
import { CLICK_SLOP } from '@ui/canvas/usePanZoom'
import { useDrag } from '@ui/canvas/useDrag'
import { useSimDisplay, useSimPicture } from '../sim/DisplayPicture'
import { connectorSvg } from './pieces'
import { PX } from './placement'
import { connectorsOf, drawingOf, namesOf, partSizePx, shareOf, turnOf } from './view'
import { configOf } from './wiring'
import type { CanvasPart } from './wiring'

/*
 * One part on the device canvas (SVG): its drawing from its package, its connectors (pieces.ts), its name and its pins' names. The
 * wires are under it, its pins over it (WiringCanvas.tsx); the lens (PinLens.tsx) shows the same drawing.
 */

/** A part's drawing: what turns in it turns by `share`, its lamps shine in `lamps` (the colours of a strip's LEDs). */
export const Drawing = memo(function Drawing({ svg, share = 0, lamps }: { svg: string; share?: number; lamps?: readonly string[] | undefined }) {
  const host = useRef<SVGGElement>(null)
  // The markup is a package's own, held to an allow-list (partLibrary.ts), and the app's pieces.
  const markup = useMemo(() => ({ __html: svg }), [svg])
  useLayoutEffect(() => {
    for (const el of host.current!.querySelectorAll<SVGElement>('[data-turn]')) el.style.transform = turnOf(el.getAttribute('data-turn')!, share)
  }, [svg, share])
  useLayoutEffect(() => {
    host.current!.querySelectorAll<SVGElement>('.part-lamp').forEach((el, i) => { el.style.fill = lamps?.[i] ?? '' })
  }, [svg, lamps])
  return <g ref={host} className="wiring-drawing" dangerouslySetInnerHTML={markup} />
})

/** The drawing's own corner once it is turned, and its turn. */
const turnedDrawing = ({ turn, w, h }: CanvasPart): string => `translate(${turn === 1 || turn === 2 ? w : 0} ${turn > 1 ? h : 0}) rotate(${turn * 90})`

/** What a part looks like, from its corner: its drawing with its connectors, and the names of its pins. */
export const PartBody = memo(function PartBody({ part, share, lamps }: { part: CanvasPart; share?: number; lamps?: readonly string[] | undefined }) {
  const svg = useMemo(() => drawingOf(part), [part])
  const names = useMemo(() => namesOf(part), [part])
  const connectors = useMemo(() => connectorsOf(part).map(({ pins }) => connectorSvg({ shape: pins[0]!.shape, side: pins[0]!.side, at: pins })).join(''), [part])
  return (
    <>
      <g transform={`scale(${PX})`}>
        <g transform={turnedDrawing(part)}><Drawing svg={svg} share={share ?? 0.5} lamps={lamps} /></g>
        <Drawing svg={connectors} />
      </g>
      {names.map((n) => (
        <text key={n.key} className="wiring-pin-name" textAnchor={n.anchor} transform={`translate(${n.x * PX} ${n.y * PX})${n.turned ? ' rotate(90)' : ''}`}>{n.text}</text>
      ))}
    </>
  )
})

export interface PartViewProps {
  readonly part: CanvasPart
  readonly at: Point
  /** Another name than its own over it. */
  readonly name?: string
  readonly zoom: number
  readonly className: string
  /** What is wrong with it, or what it does now: shown on hover. */
  readonly about?: string
  /** What it reads of itself now, for what turns in its drawing. */
  readonly reads: unknown
  readonly hardware: SimHardware | undefined
  /** A press that is a pin's or a wire's is not the part's. */
  readonly isOver: (event: React.PointerEvent) => boolean
  readonly onDragging: (to: Point | undefined) => void
  readonly onMoved: (to: Point) => void
  readonly onClick: (event: React.PointerEvent) => void
  readonly onOpen: () => void
}

export function PartView({ part, at, name = part.label, zoom, className, about, reads, hardware, isOver, onDragging, onMoved, onClick, onOpen }: PartViewProps) {
  const { device } = part
  const drag = useDrag(at, zoom, { slop: CLICK_SLOP, free: true })
  const config = useMemo(() => (device ? configOf(device) : {}), [device])
  const picture = useSimPicture(hardware, useSimDisplay(hardware, part.pieces > 0 ? device?.id : undefined))
  // One row of pixels is a strip's: a pixel an LED.
  const lamps = useMemo(() => (picture?.height === 1
    ? Array.from({ length: part.pieces }, (_, i) => (i < picture.width ? `rgb(${picture.pixels.slice(i * 4, i * 4 + 3).join(',')})` : ''))
    : undefined), [picture, part.pieces])
  const { width, height } = partSizePx(part)
  return (
    <g className={`wiring-part ${className}`} transform={`translate(${at.x} ${at.y})`} data-part={part.key}
      // The board stays where it is, everything stands round it: a drag on it moves the view.
      {...(device ? {
        onPointerDown: (event: React.PointerEvent) => { if (event.button === 0 && !isOver(event)) drag.press(event) },
        onPointerMove: (event: React.PointerEvent) => { const moved = drag.move(event); if (moved) onDragging(moved.to) },
        onPointerUp: (event: React.PointerEvent) => {
          const done = drag.release()
          if (!done) return
          onDragging(undefined)
          if (!done.moved) onClick(event)
          else if (done.displaced) onMoved(done.at)
        },
        onPointerCancel: () => { drag.cancel(); onDragging(undefined) },
        onDoubleClick: onOpen,
      } : {})}>
      <title>{about ? `${part.label}\n${about}` : part.label}</title>
      <text className={`wiring-part-name ${name === part.label ? '' : 'is-board is-on'}`} x={0} y={-10}>{name}</text>
      <PartBody part={part} share={shareOf(part, config, reads)} lamps={lamps} />
      <rect className="wiring-part-tint" x={0} y={0} width={width} height={height} rx={8} />
    </g>
  )
}
