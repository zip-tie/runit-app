import type { Point } from '@ui/canvas/geometry'
import { asTurned, facing, placesOf } from './placement'
import type { ProjectWiring } from './projectWiring'
import { cablesOf, partsOf, wiresOf } from './wiring'
import type { Cable, CanvasPart, LooseEnd, Wire, WiringContext } from './wiring'

/** A board with everything round it as it stands on the canvas: worked out of the project alone, so any board has one, shown or not. */
export interface Scene {
  readonly parts: readonly CanvasPart[]
  /** The corner of each part by its key, from the board's own. */
  readonly places: ReadonlyMap<string, Point>
  readonly wires: readonly Wire[]
  readonly loose: readonly LooseEnd[]
  readonly cables: readonly Cable[]
}

export const sceneOf = (ctx: WiringContext, { places: kept, supply }: ProjectWiring): Scene => {
  const made = asTurned(partsOf(ctx), kept)
  const places = placesOf(made, wiresOf(ctx, made, supply).wires, kept)
  const parts = facing(made, places, kept)
  return { parts, places, ...wiresOf(ctx, parts, supply), cables: cablesOf(parts, ctx.feeds) }
}
