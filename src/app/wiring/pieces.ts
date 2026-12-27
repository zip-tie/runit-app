import type { ConnectorShape, PinSide } from './partLibrary'

/*
 * The things every board and device is made of, drawn once, pure: SVG in mm as seen from above, each round its middle. A package names
 * a piece with its places (`parts/README.md` lists them); the connectors are drawn by the same strokes. Colours are the materials'
 * classes (Wiring.css), so a piece looks the same on every part.
 */

const n = (value: number): string => String(Math.round(value * 1000) / 1000)

/** A rectangle round `cx`, `cy`. */
const box = (material: string, cx: number, cy: number, w: number, h: number, rx = 0): string =>
  `<rect class="part-${material}" x="${n(cx - w / 2)}" y="${n(cy - h / 2)}" width="${n(w)}" height="${n(h)}"${rx ? ` rx="${n(rx)}"` : ''}/>`
const disc = (material: string, cx: number, cy: number, r: number): string => `<circle class="part-${material}" cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"/>`
const line = (stroke: string, d: string): string => `<path class="part-${stroke}" d="${d}"/>`
/** Many small rectangles as one path, each round its middle. */
const boxes = (material: string, at: readonly (readonly [number, number])[], w: number, h: number): string =>
  `<path class="part-${material}" d="${at.map(([x, y]) => `M${n(x - w / 2)} ${n(y - h / 2)}h${n(w)}v${n(h)}h${n(-w)}z`).join('')}"/>`
/** The font size of the print (Wiring.css): scaled down to its mm, as a browser draws no letter below its least size. */
const PRINT_PX = 10
/** Text of `size` mm. */
const print = (ink: string, text: string, size: number, x = 0, y = 0): string =>
  `<g transform="translate(${n(x)} ${n(y + size * 0.36)}) scale(${n(size / PRINT_PX)})"><text class="part-${ink}" text-anchor="middle">${text}</text></g>`

/** `count` places in a row round 0, `pitch` apart. */
const row = (count: number, pitch: number): number[] => Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * pitch)

export interface PieceOptions {
  readonly w?: number
  readonly h?: number
  /** How many legs a side of a chip has. */
  readonly legs?: number
  /** Legs on all four sides of it. */
  readonly quad?: boolean
  readonly text?: string
  /** A material, where a piece comes in more than one. */
  readonly of?: string
}

const smd = (w: number, h: number, body: string): string => box('gold', 0, 0, w + 1.1, h + 0.35, 0.1) + box('silver', 0, 0, w, h) + box(body, 0, 0, w * 0.62, h)

const chip = ({ w = 4, h = 4, legs = 0, quad = false, text }: PieceOptions): string => {
  const pitchY = (h - 0.6) / Math.max(1, legs)
  const pitchX = (w - 0.6) / Math.max(1, legs)
  const out = quad ? 0.25 : 0.75
  const sides = legs ? boxes('silver', row(legs, pitchY).flatMap((y) => [[-w / 2 - out / 2, y], [w / 2 + out / 2, y]] as const), out + 0.1, pitchY * 0.55) : ''
  const ends = legs && quad ? boxes('silver', row(legs, pitchX).flatMap((x) => [[x, -h / 2 - out / 2], [x, h / 2 + out / 2]] as const), pitchX * 0.55, out + 0.1) : ''
  const size = Math.min(1.4, h * 0.3, text ? (w * 1.5) / text.length : 1)
  return sides + ends + box('chip', 0, 0, w, h, 0.15) + box('shine', 0, -h / 2 + 0.1, w, 0.2) + disc('shine', -w / 2 + Math.min(0.7, w * 0.18), -h / 2 + Math.min(0.7, h * 0.18), Math.min(0.28, w * 0.07))
    + (text ? print('mark', text, size) : '')
}

/** The dots of a printed code, 7 by 7. */
const CODE = [0x5d, 0x45, 0x55, 0x2a, 0x6d, 0x13, 0x5b].flatMap((bits, y) => row(7, 1).flatMap((_, x) => (bits >> x & 1 ? [[x, y] as const] : [])))

/** A radio module: its board, the aerial (or its socket), the metal can and the pads round it. */
const espModule = ({ w = 18, h = 25.5, text = 'ESP32', of }: PieceOptions): string => {
  const top = -h / 2
  const socket = of === 'socket'
  const air = socket ? 0.9 : 6.2
  const pads = Math.floor((h - air - 1.6) / 1.27)
  const side = row(pads, 1.27).map((y) => y + (air - 0.4) / 2)
  const under = row(Math.floor((w - 2.5) / 1.27), 1.27)
  const can = { w: w - 1.8, h: h - air - 1.5 }
  const canY = top + air + can.h / 2
  const meander = `M${n(-w / 2 + 1.4)} ${n(top + 5.4)}V${n(top + 1.2)}${row(5, 2.9).map((x) => `H${n(x - 0.2)}v3h1.45v-3`).join('')}H${n(w / 2 - 1.2)}V${n(top + 4)}`
  return boxes('gold', side.flatMap((y) => [[-w / 2, y], [w / 2, y]] as const), 0.9, 0.8) + boxes('gold', under.map((x) => [x, h / 2] as const), 0.8, 0.9)
    + box('black', 0, 0, w, h, 0.3)
    + (socket ? '' : line('copper', meander))
    + box('can', 0, canY, can.w, can.h, 0.5) + box('shine', 0, canY - can.h / 2 + 0.35, can.w - 0.6, 0.5, 0.2) + box('shade', 0, canY + can.h / 2 - 0.3, can.w - 0.4, 0.5, 0.2)
    + (socket ? box('black', w / 2 - 2.6, top + 2.6, 5.2, 5.2) + box('white', w / 2 - 2.3, top + 2.3, 2.6, 2.6, 0.3) + disc('gold', w / 2 - 2.3, top + 2.3, 1) + disc('white', w / 2 - 2.3, top + 2.3, 0.6) + disc('gold', w / 2 - 2.3, top + 2.3, 0.25) : '')
    + print('etch', text, Math.min(1.7, (can.w * 1.45) / text.length), 0, canY - 1) 
    + boxes('etch', CODE.map(([x, y]) => [can.w / 2 - 4.6 + x * 0.6, canY + can.h / 2 - 4.6 + y * 0.6] as const), 0.6, 0.6) + boxes('etch', [[0, 0], [0, 0.9], [0, 1.8]].map(([, y]) => [-can.w * 0.22, canY + can.h / 2 - 3.6 + y!] as const), can.w * 0.34, 0.3)
}

/** A can that lies: its shine and shade run along it. */
const cylinder = ({ w = 20, h = 20, of = 'silver' }: PieceOptions): string =>
  box(of, 0, 0, w, h, 0.8) + ([[-0.44, 0.12, 'shade'], [-0.33, 0.1, 'shadow'], [-0.2, 0.13, 'shine'], [-0.12, 0.05, 'shine'], [0.3, 0.1, 'shadow'], [0.4, 0.1, 'shade'], [0.46, 0.08, 'shade']] as const)
    .map(([y, high, tone]) => box(tone, 0, y * h, w, high * h)).join('')

/** A USB socket, its mouth down. */
const port = (w: number, h: number): string =>
  boxes('gold', row(7, w / 9).map((x) => [x, -h / 2 - 0.4] as const), w / 18, 1.2) + boxes('gold', [[-w / 2, -h * 0.25], [w / 2, -h * 0.25], [-w / 2, h * 0.25], [w / 2, h * 0.25]], 1.2, 1.3) + box('silver', 0, 0, w, h, 0.7) + box('shine', -w * 0.32, 0, w * 0.1, h * 0.9, 0.2)
  + box('shade', 0, h / 2 - 0.35, w * 0.94, 0.7, 0.3) + boxes('shade', [[-w * 0.2, -h * 0.2], [w * 0.2, -h * 0.2]], w * 0.14, h * 0.22)

type Piece = (options: PieceOptions) => string

export const PIECES: Readonly<Record<string, Piece>> = {
  resistor: ({ w = 1.6, h = 0.8 }) => smd(w, h, 'chip') + box('mark', 0, 0, w * 0.3, h * 0.3),
  capacitor: ({ w = 1.6, h = 0.8, of = 'tan' }) => smd(w, h, of),
  led: ({ w = 1.6, h = 0.8, of = 'red' }) => smd(w, h, 'white') + disc(of, 0, 0, h * 0.36),
  diode: ({ w = 2.7, h = 1.6 }) => box('gold', 0, 0, w + 1.4, h * 0.6) + box('chip', 0, 0, w, h, 0.1) + box('mark', -w * 0.34, 0, w * 0.13, h),
  chip,
  /** An electrolytic capacitor that stands on the board. */
  electrolytic: ({ w = 8 }) => disc('sleeve', 0, 0, w / 2) + `<path class="part-white" d="M${n(-w * 0.12)} ${n(w * 0.485)}A${n(w / 2)} ${n(w / 2)} 0 0 0 ${n(w * 0.12)} ${n(w * 0.485)}L${n(w * 0.1)} ${n(w * 0.405)}H${n(-w * 0.1)}Z"/>`
    + disc('silver', 0, 0, w * 0.41) + disc('shine', -w * 0.08, -w * 0.08, w * 0.26) + line('scratch', `M${n(-w * 0.27)} 0H${n(w * 0.27)}M0 ${n(-w * 0.27)}V${n(w * 0.27)}`),
  /** A voltage regulator: its tab up, its three legs down. */
  regulator: ({ w = 6.5, h = 3.5 }) => boxes('gold', row(3, 2.3).map((x) => [x, h / 2 + 1.2] as const), 1.3, 1.9) + box('gold', 0, -h / 2 - 1.2, 3.7, 1.9) + boxes('silver', row(3, 2.3).map((x) => [x, h / 2 + 0.8] as const), 0.8, 1.6) + box('silver', 0, -h / 2 - 0.8, 3.1, 1.6)
    + box('chip', 0, 0, w, h, 0.15) + box('shine', 0, -h / 2 + 0.15, w, 0.25),
  /** The same as a can on two pads. */
  can: ({ w = 6.6 }) => box('gold', 0, 0, 1.4, w + 1.8) + `<path class="part-chip" d="M${n(-w / 2)} ${n(-w / 2)}H${n(w / 2)}V${n(w * 0.32)}L${n(w * 0.32)} ${n(w / 2)}H${n(-w * 0.32)}L${n(-w / 2)} ${n(w * 0.32)}Z"/>`
    + disc('silver', 0, 0, w * 0.46) + `<path class="part-chip" d="M${n(-w * 0.34)} ${n(-w * 0.31)}A${n(w * 0.46)} ${n(w * 0.46)} 0 0 1 ${n(w * 0.34)} ${n(-w * 0.31)}Z"/>` + disc('shine', -w * 0.1, 0, w * 0.2),
  inductor: ({ w = 7, h = 7, text }) => box('gold', 0, 0, w + 1.4, h * 0.42) + box('ferrite', 0, 0, w, h, 0.8) + box('shine', 0, -h / 2 + 0.4, w - 1.2, 0.4, 0.2) + disc('shade', 0, 0, Math.min(w, h) * 0.36) + (text ? print('mark', text, 2) : ''),
  button: ({ w = 5.2, of = 'black' }) => boxes('gold', [[-w / 2 - 0.5, -w * 0.32], [w / 2 + 0.5, -w * 0.32], [-w / 2 - 0.5, w * 0.32], [w / 2 + 0.5, w * 0.32]], 1.4, 0.8)
    + box('silver', 0, 0, w, w, 0.5) + box('shine', 0, -w / 2 + 0.35, w - 0.6, 0.35) + disc('shade', 0, 0, w * 0.36) + disc(of, 0, 0, w * 0.31) + disc('shine', -w * 0.05, -w * 0.05, w * 0.2),
  /** A hole for a screw, `w` wide, with its ring. */
  hole: ({ w = 3.2 }) => disc('gold', 0, 0, w / 2 + 0.9) + disc('hole', 0, 0, w / 2),
  /** A little socket for a cable, its mouth down. */
  jst: ({ w = 6, h = 4.2 }) => boxes('silver', row(4, 1).map((x) => [x, -h / 2 - 0.4] as const), 0.35, 1) + box('cream', 0, 0, w, h, 0.3) + box('shine', 0, -h / 2 + 0.3, w - 0.4, 0.4) + box('shade', 0, h * 0.18, w - 1.4, h * 0.5, 0.2) + boxes('gold', row(4, 1).map((x) => [x, h * 0.18] as const), 0.3, h * 0.4),
  /** A bare board of its own colour, for one that is no rectangle or that something hangs over. */
  plate: ({ w = 10, h = 10, of = 'black' }) => box(`pcb-${of}`, 0, 0, w, h, 1),
  /** A lamp of a lit strip: its case, and the light in it. */
  pixel: ({ w = 5 }) => boxes('silver', [[-w / 2, -w * 0.3], [w / 2, -w * 0.3], [-w / 2, w * 0.3], [w / 2, w * 0.3]], 0.9, 0.9) + box('white', 0, 0, w, w, 0.4) + disc('shade', 0, 0, w * 0.41) + disc('lamp', 0, 0, w * 0.38) + box('shade', w * 0.09, w * 0.05, w * 0.15, w * 0.15) + line('scratch', `M${n(-w * 0.08)} ${n(-w * 0.36)}V${n(w * 0.36)}M${n(-w * 0.08)} 0H${n(-w * 0.36)}`)
    + `<path class="part-shadow" d="M${n(w / 2 - 0.9)} ${n(w / 2)}H${n(w / 2)}V${n(w / 2 - 0.9)}Z"/>`,
  esp_module: espModule,
  cylinder,
  usb_c: () => port(9, 7.4),
  usb_micro: () => port(7.6, 5.6),
  /** A glass of a display in its frame. */
  screen: ({ w = 43, h = 58 }) => box('dark', 0, 0, w, h, 0.6) + `<path class="part-shine" d="M${n(-w / 2)} ${n(-h * 0.1)}L${n(w * 0.1)} ${n(-h / 2)}H${n(w * 0.32)}L${n(-w / 2)} ${n(h * 0.12)}Z"/>`,
  /** Print on a board, `h` mm high. */
  print: ({ h = 2, text = '' }) => print('print', text, h),
  /** A screw or a rivet. */
  screw: ({ w = 3 }) => screwHead(0, 0, w / 2),
}

const screwHead = (x: number, y: number, r: number): string => disc('shadow', x, y, r * 1.18) + disc('silver', x, y, r) + line('slot', `M${n(x - r * 0.62)} ${n(y + r * 0.62)}L${n(x + r * 0.62)} ${n(y - r * 0.62)}`)

/** A piece at each of its places: `x`, `y`, and how far it is turned, degrees. */
export const pieceSvg = (piece: string, at: readonly (readonly number[])[], options: PieceOptions): string => {
  const svg = PIECES[piece]!(options)
  return at.map(([x = 0, y = 0, turn = 0]) => `<g transform="translate(${n(x)} ${n(y)})${turn ? ` rotate(${n(turn)})` : ''}">${svg}</g>`).join('')
}

/** The colours a board comes in. */
export const PCB_COLOURS = ['green', 'black', 'red', 'blue'] as const
export type PcbColour = (typeof PCB_COLOURS)[number]

/** The board itself, a plate of a colour with its edge. */
export const plateSvg = (colour: PcbColour, w: number, h: number): string => box(`pcb-${colour}`, w / 2, h / 2, w, h, 1.2) + `<rect class="part-edge" x="0.15" y="0.15" width="${n(w - 0.3)}" height="${n(h - 0.3)}" rx="1.1"/>`

/* ---- connectors ---- */

export interface ConnectorPins {
  readonly shape: ConnectorShape
  readonly side: PinSide
  readonly at: readonly { readonly x: number; readonly y: number }[]
}

/** A plug on a cable, from its pins to its end, mm. */
const LEAD_DEPTH = 13
/** The blocks with screws, mm: half a pole, how far they reach out of the part and into it, their screws. The names of the pins are on them (view.ts). */
const BLOCK = {
  screw: { half: 2.5, out: 3.9, depth: 5.6, screw: 1.6, of: 'blue' },
  terminal: { half: 1.75, out: 3.3, depth: 3.7, screw: 1.15, of: 'leaf' },
} as const

/** Out of the part, by the side the wires leave to. */
export const OUTWARDS: Readonly<Record<PinSide, { readonly x: number; readonly y: number }>> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } }

/** How far a thing drawn with its mouth down is turned to face a side. */
const DOWN_TO: Readonly<Record<PinSide, number>> = { top: 180, bottom: 0, left: 90, right: -90 }

/** The rectangle round a connector's pins that reaches `out` beyond them to its side, `inwards` into the part and `along` past its ends. */
const round = ({ at, side }: ConnectorPins, along: number, out: number, inwards: number): readonly [number, number, number, number] => {
  const o = OUTWARDS[side]
  const [x1, x2] = [Math.min(...at.map((p) => p.x)), Math.max(...at.map((p) => p.x))]
  const [y1, y2] = [Math.min(...at.map((p) => p.y)), Math.max(...at.map((p) => p.y))]
  const grow = (dir: number) => (dir === 0 ? [along, along] : dir < 0 ? [out, inwards] : [inwards, out])
  const [l, r] = grow(o.x) as [number, number]
  const [t, b] = grow(o.y) as [number, number]
  return [(x1 - l + x2 + r) / 2, (y1 - t + y2 + b) / 2, x2 + r - x1 + l, y2 + b - y1 + t]
}

/** The body of a connector round its pins; the pins themselves are the canvas's (WiringCanvas.tsx). */
export const connectorSvg = (c: ConnectorPins): string => {
  const { shape, side, at } = c
  const o = OUTWARDS[side]
  const across = o.x !== 0
  if (shape === 'header') return box('dark', ...round(c, 1.27, 1.27, 1.27), 0.25) + boxes('black', at.map((p) => [p.x, p.y] as const), 2.2, 2.2) + boxes('shadow', at.map((p) => [p.x, p.y] as const), 1.5, 1.5)
  if (shape === 'pad') return at.map((p) => disc('gold', p.x, p.y, 1.02)).join('')
  if (shape === 'tab') return at.map((p) => box('gold', p.x, p.y, across ? 4.5 : 1.6, across ? 1.6 : 4.5, 0.8)).join('')
  if (shape === 'lead') {
    const [x, y, w, h] = round(c, 1.27, 1.2, LEAD_DEPTH)
    const slot = (p: { readonly x: number; readonly y: number }) => [p.x - o.x * (LEAD_DEPTH - 1.6), p.y - o.y * (LEAD_DEPTH - 1.6)] as const
    return box('black', x, y, w, h, 0.4) + box('shine', x, y - h / 2 + 0.25, w - 0.8, 0.25) + box('shade', x, y + h / 2 - 0.2, w - 0.4, 0.4) + boxes('shade', at.map(slot), 1.5, 1.5)
  }
  if (shape === 'screw' || shape === 'terminal') {
    const { half, out, depth, screw, of } = BLOCK[shape]
    const [x, y, w, h] = round(c, half, out, depth)
    const seam = (p: { readonly x: number; readonly y: number }, off: number) => (across ? `M${n(x - w / 2)} ${n(p.y + off)}h${n(w)}` : `M${n(p.x + off)} ${n(y - h / 2)}v${n(h)}`)
    const lip = across ? `M${n(at[0]!.x + o.x * out * 0.68)} ${n(y - h / 2)}v${n(h)}` : `M${n(x - w / 2)} ${n(at[0]!.y + o.y * out * 0.68)}h${n(w)}`
    return box(of, x, y, w, h, 0.5) + line('seam', at.slice(1).map((p, i) => seam(p, ((across ? at[i]!.y - p.y : at[i]!.x - p.x)) / 2)).join('') + lip) + at.map((p) => screwHead(p.x, p.y, screw)).join('')
  }
  const turn = DOWN_TO[side]
  if (shape === 'usb_c' || shape === 'usb_micro') return at.map((p) => `<g transform="translate(${n(p.x)} ${n(p.y)}) rotate(${turn})">${PIECES[shape]!({})}</g>`).join('')
  // XT60: two round contacts in a yellow case with one end cut off.
  const [x, y, w, h] = round(c, 4.3, 4.2, 4.2)
  return `<path class="part-yellow" d="M${n(x - w / 2 + 0.6)} ${n(y - h / 2)}H${n(x + w / 2 - 2.4)}L${n(x + w / 2)} ${n(y - h / 2 + 2.4)}V${n(y + h / 2 - 2.4)}L${n(x + w / 2 - 2.4)} ${n(y + h / 2)}H${n(x - w / 2 + 0.6)}Z"/>`
    + at.map((p) => disc('shadow', p.x, p.y, 2.6) + disc('gold', p.x, p.y, 2.1) + line('slot', `M${n(p.x - 1.3)} ${n(p.y)}h2.6M${n(p.x)} ${n(p.y - 1.3)}v2.6`)).join('')
}

/** From a socket's middle to where its plug is seen, mm. */
const PLUG_AT = 3.9
/** The plug of a cable from outside, on the connector it is in; its leads are the canvas's. Undefined: bare leads. */
export const plugSvg = ({ shape, side, at }: ConnectorPins): string | undefined => {
  const middle = { x: at.reduce((sum, p) => sum + p.x, 0) / at.length, y: at.reduce((sum, p) => sum + p.y, 0) / at.length }
  const placed = (svg: string) => `<g transform="translate(${n(middle.x)} ${n(middle.y)}) rotate(${DOWN_TO[side]})">${svg}</g>`
  if (shape === 'usb_c' || shape === 'usb_micro') {
    const ribs = [18.6, 20.1, 21.6].map((y) => `M-2.6 ${y}H2.6`).join('')
    return placed(box('silver', 0, PLUG_AT - 0.2, 7.6, 1.8, 0.4) + box('dark', 0, PLUG_AT + 6.8, 11, 13, 2) + box('shadow', 4.4, PLUG_AT + 6.8, 1.6, 12.4, 0.8) + box('shadow', -4.2, PLUG_AT + 6.8, 1.2, 10.6, 0.6)
      + box('dark', 0, PLUG_AT + 15.6, 5.6, 5.4, 1.2) + line('seam', ribs))
  }
  if (shape !== 'xt60') return undefined
  // The other half of an XT60: its print in a frame, the cups of its contacts with the leads in heat shrink.
  const wide = 16
  const cups = [-3.65, 3.65].map((x, i) => box('gold', x, PLUG_AT + 10.2, 4.2, 2.4) + box(i ? 'black' : 'red', x, PLUG_AT + 15.4, 4.4, 9, 0.8) + box('shine', x - 1.2, PLUG_AT + 15.4, 0.7, 8.2, 0.3))
  const flip = at.length > 1 && (side === 'bottom' || side === 'left' ? at[0]!.x + at[0]!.y > at[1]!.x + at[1]!.y : at[0]!.x + at[0]!.y < at[1]!.x + at[1]!.y)
  return placed(`<g transform="scale(${flip ? -1 : 1} 1)">${cups.join('')}</g>` + `<path class="part-yellow" d="M${-wide / 2 + 2} ${PLUG_AT}H${wide / 2 - 0.6}V${PLUG_AT + 9.4}H${-wide / 2 + 0.6}V${PLUG_AT + 1.6}Z"/>` + box('shade', 0, PLUG_AT + 0.7, wide - 2, 1.2)
    + line('seam', `M-5 ${PLUG_AT + 3.2}H5V${PLUG_AT + 7.8}H-5Z`) + print('shade', 'XT60', 2.6, 0, PLUG_AT + 5.5) + box('shine', 0, PLUG_AT + 9, wide - 2, 0.5))
}
