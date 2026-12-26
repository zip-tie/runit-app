/*
 * A colour kept as three numbers (red, green, blue, 0 to 255 each): a device command's fields, a block's settings. The colour dial
 * sets the three together, a slider or a wire one of them.
 */

/** A field that may be a part of a colour (`color_part` of the descriptor). */
interface PartField {
  readonly id: string
  readonly colorPart?: 'red' | 'green' | 'blue'
}

/** The fields of a colour, in the order of its bytes. */
export type ColorFields<F> = readonly [red: F, green: F, blue: F]

/** The colour among some fields; undefined unless all three parts are there. */
export const colorFields = <F extends PartField>(fields: readonly F[]): ColorFields<F> | undefined => {
  const of = (part: PartField['colorPart']) => fields.find((f) => f.colorPart === part)
  const [red, green, blue] = [of('red'), of('green'), of('blue')]
  return red && green && blue ? [red, green, blue] : undefined
}

/** The colour the parts make (0xRRGGBB), each by `valueOf`. */
export const joinColor = <F extends PartField>(parts: ColorFields<F>, valueOf: (field: F) => unknown): number =>
  parts.reduce((color, f) => color * 0x100 + Math.min(0xff, Math.max(0, Math.round(Number(valueOf(f) ?? 0)) || 0)), 0)

/** The parts of a colour (0xRRGGBB) by field id. */
export const splitColor = <F extends PartField>([red, green, blue]: ColorFields<F>, color: number): Record<string, number> =>
  ({ [red.id]: (color >> 16) & 0xff, [green.id]: (color >> 8) & 0xff, [blue.id]: color & 0xff })
