/*
 * What a strong part draws, pure: the formulas for the points a package has from a datasheet or a measurement (partLibrary.ts, each
 * model with its `source`). Simple on purpose: it finds a supply that is far too weak, not the last milliamp.
 *
 *   motor    a brushed DC motor: its current grows in a straight line with its load, from running free to standing still (stall);
 *            the stall current goes with the voltage (the winding is a resistor then), and it is also what a start draws
 *   servo    rests, moves, or holds against something it cannot move (stall, which goes with the voltage too)
 *   leds     every light by its channels, held down by the highest brightness; dark ones still draw
 *   steady   the same whatever it does
 */

export type Activity = 'idle' | 'run' | 'peak'

/** The currents at one voltage: with nothing to move, and held still. */
export interface MotionPoint {
  readonly mV: number
  readonly free_mA: number
  readonly stall_mA: number
}

export type LoadModel =
  | { readonly kind: 'motor'; readonly points: readonly MotionPoint[]; readonly run_mA?: number }
  | { readonly kind: 'servo'; readonly points: readonly MotionPoint[]; readonly rest_mA?: number }
  /** `per` and `pct`: the config fields with how many there are and their highest brightness. */
  | { readonly kind: 'leds'; readonly per: string; readonly pct: string; readonly dark_mA: number; readonly channel_mA: readonly number[] }
  | { readonly kind: 'steady'; readonly mA: number }

/** The part of its stall current a motor with no better figure is taken to run at: the most its maker advises. */
const USUAL_LOAD = 0.25
/** How much of the white of a strip usually shines: about one colour of three. */
const USUAL_LIGHT = 1 / 3

/** The currents at `mV`: between two points on the line through them; past the ends the stall goes with the voltage, the free current stays. */
export const motionAt = (points: readonly MotionPoint[], mV: number): MotionPoint => {
  const sorted = [...points].sort((a, b) => a.mV - b.mV)
  const above = sorted.findIndex((p) => p.mV >= mV)
  if (above > 0) {
    const [low, high] = [sorted[above - 1]!, sorted[above]!]
    const part = (mV - low.mV) / (high.mV - low.mV)
    return { mV, free_mA: low.free_mA + (high.free_mA - low.free_mA) * part, stall_mA: low.stall_mA + (high.stall_mA - low.stall_mA) * part }
  }
  const end = above === 0 ? sorted[0]! : sorted[sorted.length - 1]!
  return { mV, free_mA: end.free_mA, stall_mA: (end.stall_mA * mV) / end.mV }
}

/** How hard a motor or a servo is taken to work until the user says, as `work` of `drawOf`; undefined: it is neither. */
export const usualWork = (load: LoadModel, mV?: number): number | undefined => {
  if (load.kind !== 'motor' && load.kind !== 'servo') return undefined
  const free = drawOf(load, 'run', {}, mV, 0)!
  const stall = drawOf(load, 'run', {}, mV, 1)!
  return stall > free ? (drawOf(load, 'run', {}, mV)! - free) / (stall - free) : 0
}

/** What a part of this model draws, mA; undefined when its source does not say. `mV` absent: at the highest voltage its points are of.
 * `work`: how hard a motor or a servo works while it runs, 0 (nothing to move) to 1 (held still); absent: the usual. */
export const drawOf = (load: LoadModel, activity: Activity, config: Readonly<Record<string, unknown>>, mV?: number, work?: number): number | undefined => {
  if (load.kind === 'steady') return load.mA
  if (load.kind === 'leds') {
    const count = Number(config[load.per] ?? 1)
    const bright = activity === 'idle' ? 0 : (Number(config[load.pct] ?? 100) / 100) * (activity === 'run' ? USUAL_LIGHT : 1)
    return count * (load.dark_mA + load.channel_mA.reduce((sum, mA) => sum + mA, 0) * bright)
  }
  const at = motionAt(load.points, mV ?? Math.max(...load.points.map((p) => p.mV)))
  if (activity === 'peak') return at.stall_mA
  if (activity === 'run' && work !== undefined) return at.free_mA + (at.stall_mA - at.free_mA) * work
  if (load.kind === 'servo') return activity === 'idle' ? load.rest_mA : at.free_mA
  return activity === 'idle' ? 0 : load.run_mA ?? Math.max(at.free_mA, at.stall_mA * USUAL_LOAD)
}
