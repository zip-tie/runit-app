import { memo } from 'react'
import { deviceIcon } from '@ui/components'
import type { CatalogEntry } from '@backend'
import { bundledParts, looksAs, modelIn, partSize } from '../wiring/partLibrary'
import type { PartConnector } from '../wiring/partLibrary'
import { connectorSvg } from '../wiring/pieces'
import { Drawing } from '../wiring/PartView'
import { drawingOf } from '../wiring/view'
import '../wiring/Wiring.css'

/* An element as it looks from above, the same drawing as on the device canvas; its icon where nobody has drawn it. */

/** Round the part, for what of a connector reaches out of it, mm. */
const MARGIN = 2.5
/** The pieces of a part that is as long as the user makes it (an LED strip). */
const PIECES = 8

const connector = ({ shape, side, x, y, dx, dy, pins }: PartConnector): string => connectorSvg({ shape, side, at: pins.map((_, i) => ({ x: x + i * dx, y: y + i * dy })) })

export const ElementPicture = memo(function ElementPicture({ type }: { type: CatalogEntry }) {
  const drawn = bundledParts().devices.get(type.id)
  if (!drawn) {
    const Icon = deviceIcon(type.tags)
    return <span className="element-picture is-icon"><Icon aria-hidden="true" /></span>
  }
  const def = looksAs(drawn, modelIn(drawn, undefined))
  const size = partSize(def, def.repeat ? { [def.repeat.field]: PIECES } : {})
  return (
    <span className="element-picture">
      <svg viewBox={`${-MARGIN} ${-MARGIN} ${size.w + 2 * MARGIN} ${size.h + 2 * MARGIN}`} aria-hidden="true">
        <Drawing svg={drawingOf({ def, pieces: size.pieces, row: size.row }) + def.connectors.map(connector).join('')} share={0.5} />
      </svg>
    </span>
  )
})
