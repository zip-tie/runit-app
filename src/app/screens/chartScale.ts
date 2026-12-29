/*
 * A chart's numbers as the board works them out (`sys_screen_chart.c`): the scale that fits its points, the texts at its axes, its
 * points over a time. The drawing of the chart (ScreenCanvas.tsx) and the board's are then the same.
 */

/** A value of the program with when it came, ms. */
export interface ChartSample { readonly at: number; readonly y: number }

/** From `min` to `max` in `parts` parts of one height. */
export interface ChartScale { readonly min: number; readonly max: number; readonly parts: number }

/** 1, 2, 5 or 10 times a power of ten, the smallest that is not below `rough`. */
const roundStep = (rough: number): number => {
  const power = 10 ** Math.floor(Math.log10(rough))
  return ([1, 2, 5].find((n) => n * power >= rough * 0.9999) ?? 10) * power
}

/** The lowest and the highest value, with room between them; undefined with no value. */
const boundsOf = (values: readonly number[]): readonly [number, number] | undefined => {
  if (values.length === 0) return undefined
  let low = Math.min(...values)
  let high = Math.max(...values)
  const least = Math.max(Math.abs(low), Math.abs(high)) * 1e-5
  if (high - low <= least) {
    const room = Math.max(1, least * 10)
    low -= room
    high += room
  }
  return [low, high]
}

/** The scale that holds every value, its ends and parts round numbers, in about `most` parts; undefined with no value. */
export const fitScale = (values: readonly number[], most: number): ChartScale | undefined => {
  const bounds = boundsOf(values)
  if (!bounds) return undefined
  const [low, high] = bounds
  const step = roundStep((high - low) / most)
  const from = Math.floor(low / step + 1e-3)
  const to = Math.ceil(high / step - 1e-3)
  return { min: from * step, max: to * step, parts: to - from }
}

/** The scale that holds every value in just `parts` parts, a second line's beside the first's; undefined with no value. */
export const matchScale = (values: readonly number[], parts: number): ChartScale | undefined => {
  const bounds = boundsOf(values)
  if (!bounds) return undefined
  const [low, high] = bounds
  let step = roundStep((high - low) / parts)
  let from = Math.floor(low / step + 1e-3)
  // The round start may leave the highest above the last part: the next round step then holds it.
  for (let i = 0; i < 3 && from + parts < high / step - 1e-3; i++) {
    step = roundStep(step * 1.5)
    from = Math.floor(low / step + 1e-3)
  }
  return { min: from * step, max: (from + parts) * step, parts }
}

const decimalsOf = (step: number): number => {
  let n = 0
  for (let left = step; n < 5 && Math.abs(left - Math.round(left)) > 1e-3 * Math.max(1, left); left *= 10) n++
  return n
}

/**
 * How high `value` is in a scale: 0 at its min, 1 at its max. One past it is held up to a height outside, where the chart cuts it off,
 * so a line that leaves the scale runs out of the chart and never along its edge (`line_heights`, `sys_screen_lvgl.c`).
 */
export const chartHeight = (value: number, { min, max }: ChartScale): number =>
  max > min ? Math.min(2, Math.max(-1, (value - min) / (max - min))) : 0

/** The texts at a scale's lines, from its min up. */
export const scaleTexts = ({ min, max, parts }: ChartScale): string[] => {
  const step = (max - min) / parts
  return Array.from({ length: parts + 1 }, (_, i) => {
    const value = min + step * i
    return Math.abs(value) >= 1e7 ? value.toExponential(2) : (Math.abs(value) < step * 1e-3 ? 0 : value).toFixed(decimalsOf(step))
  })
}

/** A moment `seconds` ago: `-30 s`, `-2.5 min`, `-1 h`; 0 is `now`. */
export const agoText = (seconds: number): string => {
  if (seconds <= 0) return 'now'
  const [each, unit] = seconds >= 3600 ? [3600, 'h'] : seconds >= 120 ? [60, 'min'] : [1, 's']
  const n = seconds / each
  return `-${n.toFixed(Math.abs(n - Math.round(n)) < 0.05 ? 0 : 1)} ${unit}`
}

/** The time between two points of a chart that shows `span` seconds, ms. */
export const chartStep = (span: number, points: number): number => Math.max(1, Math.floor((span * 1000) / Math.max(1, points - 1)))

/** The points of a chart that shows a time, the newest last: the value that held at each moment; undefined before the first. */
export const pointsOver = (samples: readonly ChartSample[], span: number, points: number, now: number): (number | undefined)[] => {
  const step = chartStep(span, points)
  const last = Math.floor(now / step) * step
  let i = 0
  let held: number | undefined
  return Array.from({ length: points }, (_, n) => {
    const at = last - (points - 1 - n) * step
    for (; i < samples.length && samples[i]!.at <= at; i++) held = samples[i]!.y
    return held
  })
}

/** About how wide a text of digits is in LVGL's 12 px font. */
export const digitsWidth = (text: string): number => [...text].reduce((w, ch) => w + (ch === '.' ? 3 : ch === '-' ? 5 : 7.6), 0)
