import type { CanvasPin, WireKind } from './wiring'

/*
 * How a wire and a pin are drawn on the device canvas, there and in its lens. A wire is a round one: its edge, its colour, a line of
 * light on it.
 */

export function WireLine({ d, kind, className = '' }: { d: string; kind: WireKind | 'cable'; className?: string }) {
  return (
    <g className={`wiring-wire is-${kind} ${className}`.trim()}>
      <path className="wiring-wire-edge" d={d} />
      <path className="wiring-wire-line" d={d} />
      <path className="wiring-wire-light" d={d} />
    </g>
  )
}

/** The size of a pin's dot, canvas units: one a wire may go to keeps a size on the screen, as far as its neighbours leave room. */
export const dotSize = (look: string, zoom: number): number => {
  if (/is-(picked|over)/.test(look)) return Math.min(9.4, Math.max(7, 8 / zoom))
  return look.includes('is-fit') ? Math.min(8.6, Math.max(6.4, 7 / zoom)) : 5
}

export interface PinDot {
  readonly pin: CanvasPin
  readonly x: number
  readonly y: number
  readonly look: string
}

/** The pins, over everything. While a wire is made the ones it may go to stand in a glow, which joins where they are close: that way at any zoom. */
export function PinDots({ dots, zoom }: { dots: readonly PinDot[]; zoom: number }) {
  const fits = dots.filter((d) => d.look.includes('is-fit'))
  return (
    <>
      {fits.length > 0 && <g className="wiring-glow">{fits.map(({ pin, x, y }) => <circle key={pin.key} cx={x} cy={y} r={Math.max(12, 13 / zoom)} />)}</g>}
      {dots.map(({ pin, x, y, look }) => <circle key={pin.key} className={look} data-pin={pin.key} cx={x} cy={y} r={dotSize(look, zoom)} />)}
    </>
  )
}
