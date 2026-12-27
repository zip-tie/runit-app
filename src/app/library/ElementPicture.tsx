import { memo } from 'react'
import { deviceIcon } from '@ui/components'
import type { CatalogEntry } from '@backend'
import { Drawing } from '../wiring/PartView'
import { partPicture } from './partDrawing'
import '../wiring/Wiring.css'

/* An element as it looks from above, the same drawing as on the device canvas; its icon where nobody has drawn it. */

export const ElementPicture = memo(function ElementPicture({ type }: { type: CatalogEntry }) {
  const part = partPicture(type.id)
  if (!part) {
    const Icon = deviceIcon(type.tags)
    return <span className="element-picture is-icon"><Icon aria-hidden="true" /></span>
  }
  return (
    <span className="element-picture">
      <svg viewBox={part.viewBox} aria-hidden="true">
        <Drawing svg={part.svg} share={0.5} />
      </svg>
    </span>
  )
})
