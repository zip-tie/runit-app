import { shapeOf } from '../../catalog/shape'
import type { BlockType, Field, Pin } from '../../catalog/types'
import { concretePins } from './pins'
import { sourceTarget } from './pointers'
import type { PointerContext } from './pointers'
import type { BlockInstance } from './program'

/** The setting that stands in for an input while it is not wired. */
export interface StandIn {
  readonly field: Field
  /** A text constant (`overrides_text`): the bytes the text it is written to holds. */
  readonly textBytes?: number
}

/**
 * What stands in for the input `pin` while it is not wired: its text setting when the object the block writes is a text (Set
 * into a text variable), else its `overrides`. Undefined for a pin no setting stands for.
 */
export const standInOf = (ctx: PointerContext, type: BlockType, block: BlockInstance, pin: Pin): StandIn | undefined => {
  const fields = shapeOf(type, block.variant).fields
  const of = (id: string | undefined) => (id === undefined ? undefined : fields.find((f) => f.id === id))
  const text = of(pin.overridesText)
  if (text) {
    const written = concretePins(type, block).inputs.find((p) => p.pin.writes)
    const source = written && block.inputs[written.index]
    const found = source ? sourceTarget(ctx, source) : undefined
    if (found?.ok && found.target.type === 'str' && found.target.element === null) return { field: text, textBytes: found.target.count }
  }
  const field = of(pin.overrides)
  return field && { field }
}
