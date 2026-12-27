import { bundledParts, looksAs, modelIn, partSize } from '../wiring/partLibrary'
import { connectorSvg } from '../wiring/pieces'
import { PX } from '../wiring/placement'
import { connectorsOf, drawingOf, namesOf } from '../wiring/view'
import { pinsOf } from '../wiring/wiring'

/* A device type's part as it looks from above, the same drawing as on the device canvas, for the library. */

/** Round the part, for what of a connector reaches out of it, mm. */
const MARGIN = 2.5
/** The pieces of a part that is as long as the user makes it (an LED strip). */
const PIECES = 8
/** The ring round a pin a guide lights, mm. */
const MARK = 1.6
/** How large a guide shows a part, of its size on the canvas: all parts in one scale, so a small one stays small. */
const SHOWN = 1.6

const drawn = (type: string) => {
  const part = bundledParts().devices.get(type)
  if (!part) return undefined
  const def = looksAs(part, modelIn(part, undefined))
  const size = partSize(def, def.repeat ? { [def.repeat.field]: PIECES } : {})
  const connectors = def.connectors.map(({ shape, side, x, y, dx, dy, pins }) => connectorSvg({ shape, side, at: pins.map((_, i) => ({ x: x + i * dx, y: y + i * dy })) })).join('')
  return { def, size, svg: drawingOf({ def, pieces: size.pieces, row: size.row }) + connectors }
}

/** The part with no names, for the picture of an element; undefined when nobody has drawn it. */
export const partPicture = (type: string): { readonly viewBox: string; readonly svg: string } | undefined => {
  const part = drawn(type)
  return part && { viewBox: `${-MARGIN} ${-MARGIN} ${part.size.w + 2 * MARGIN} ${part.size.h + 2 * MARGIN}`, svg: part.svg }
}

/** As the pin is printed on the part, else the end of what it is (`i2c_bus.scl` → `SCL`). */
const nameOf = (ref: string): string => ref.slice(ref.indexOf('.') + 1).toUpperCase().replace(/_PIN$/, '')

const escaped = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** The part with the names of its pins, each pin marked by its name (`data-pin`): what a guide's `<figure data-part>` shows. */
export const partWithPins = (type: string): string | undefined => {
  const part = drawn(type)
  if (!part) return undefined
  const pins = pinsOf(type, part.def.connectors, (ref) => ({ role: { kind: 'none' }, label: nameOf(ref) }))
  const placed = { key: type, def: part.def, pins }
  const names = namesOf(placed).map((n) => `<text class="wiring-pin-name" text-anchor="${n.anchor}" transform="translate(${n.x * PX} ${n.y * PX})${n.turned ? ' rotate(90)' : ''}">${escaped(n.text)}</text>`)
  const marks = connectorsOf(placed).flatMap((c) => c.pins).map((pin) => `<circle class="pin-mark" data-pin="${escaped(pin.print ?? pin.label)}" cx="${pin.x * PX}" cy="${pin.y * PX}" r="${MARK * PX}"/>`)
  const [w, h] = [(part.size.w + 2 * MARGIN) * PX, (part.size.h + 2 * MARGIN) * PX]
  return `<svg class="wiring-drawing" width="${w * SHOWN}" height="${h * SHOWN}" viewBox="${-MARGIN * PX} ${-MARGIN * PX} ${w} ${h}"><g transform="scale(${PX})">${part.svg}</g>${marks.join('')}${names.join('')}</svg>`
}
