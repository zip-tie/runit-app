import { Badge } from '@ui/components'
import type { ElementState } from './useLibrary'

const BADGES: Partial<Record<ElementState, { readonly tone: 'success' | 'info' | 'warning'; readonly text: string }>> = {
  installed: { tone: 'success', text: 'on board' }, update: { tone: 'info', text: 'update' }, refused: { tone: 'warning', text: 'install again' },
}

/** How an element's package stands on the board, where that says something. */
export function StateBadge({ state }: { state: ElementState }) {
  const badge = BADGES[state]
  return badge ? <Badge tone={badge.tone}>{badge.text}</Badge> : null
}
