/** A light of its own colour: red, green and blue as 0xRRGGBB, and its white LED, 0 to 255. */
export interface LightColor {
  readonly color: number
  readonly white: number
}

/** What a light takes on the wire: its red, green, blue and white byte. */
const LIGHT_SIZE = 4

/** The colours in the bytes of a list; bytes that make no whole colour are left out. */
export const lightColors = (bytes: readonly number[]): LightColor[] =>
  Array.from({ length: Math.floor(bytes.length / LIGHT_SIZE) }, (_, i) => {
    const [red, green, blue, white] = bytes.slice(i * LIGHT_SIZE, (i + 1) * LIGHT_SIZE) as [number, number, number, number]
    return { color: red * 0x10000 + green * 0x100 + blue, white }
  })

/** The bytes of a list of colours, as the board takes them. */
export const lightBytes = (colors: readonly LightColor[]): number[] =>
  colors.flatMap(({ color, white }) => [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff, white])
