import type { TimedValue } from '../run/live'

/*
 * The remote's chart: values over time, the newest at the right edge, which is now. A value holds until the next (the board sends
 * one when it changes), so a line goes in steps. The scale is fixed or fits what is in the window; its marks are round numbers.
 */

export interface ChartLine {
  readonly name: string
  readonly color: string
  readonly history: readonly TimedValue[]
}

export interface ChartPoint { readonly at: number; readonly y: number }
export interface ChartRange { readonly min: number; readonly max: number }

const numberOf = (value: TimedValue['value']): number | undefined =>
  typeof value === 'boolean' ? Number(value) : typeof value === 'number' && Number.isFinite(value) ? value : undefined

/** The points of a line from `start` on, with the one that holds at `start` first. */
export const pointsFrom = (history: readonly TimedValue[], start: number): ChartPoint[] => {
  let first = history.length
  while (first > 0 && history[first - 1]!.at > start) first -= 1
  return history.slice(Math.max(0, first - 1)).flatMap(({ at, value }) => {
    const y = numberOf(value)
    return y === undefined ? [] : [{ at: Math.max(at, start), y }]
  })
}

/** A round step (1, 2 or 5 times a power of ten) that puts at most `most` marks on `span`. */
export const roundStep = (span: number, most: number): number => {
  const rough = span / Math.max(1, most)
  const power = 10 ** Math.floor(Math.log10(rough))
  return ([1, 2, 5].find((n) => n * power >= rough * 0.999999) ?? 10) * power
}

/** The marks of a scale from `min` to `max`, round numbers. */
export const marksOf = ({ min, max }: ChartRange, most: number): number[] => {
  const step = roundStep(max - min, most)
  const marks: number[] = []
  for (let n = Math.ceil(min / step - 1e-9); n * step <= max + step * 1e-9; n++) marks.push(Number((n * step).toPrecision(12)))
  return marks
}

/** The scale that holds every point, from mark to mark. */
export const fitting = (lines: readonly (readonly ChartPoint[])[], most: number): ChartRange => {
  const all = lines.flat().map((p) => p.y)
  if (all.length === 0) return { min: 0, max: 1 }
  const low = Math.min(...all)
  const high = Math.max(...all)
  const [min, max] = low === high ? [low - 1, high + 1] : [low, high]
  const step = roundStep(max - min, most)
  return { min: Math.floor(min / step + 1e-9) * step, max: Math.ceil(max / step - 1e-9) * step }
}

/** The value of a line at a moment; undefined before its first. */
export const valueAtTime = (points: readonly ChartPoint[], at: number): number | undefined => points.findLast((p) => p.at <= at)?.y

/** A value as short as its scale's marks need it. */
export const chartNumber = (n: number, step: number): string => String(Number(n.toFixed(Math.max(0, Math.min(6, 1 - Math.floor(Math.log10(step)))))))

const secondsAgo = (ms: number): string => (ms === 0 ? 'now' : `−${Number((ms / 1000).toFixed(1))} s`)

/** Room between a mark's line and its text, px. */
const GAP = 6

export interface ChartLook { readonly grid: string; readonly text: string; readonly strong: string; readonly font: string; readonly textSize: number }

/** Draws the chart on `canvas` as it is `now`; `pointer`: where the pointer is over it (px from its left), for the values there. */
export const drawChart = (canvas: HTMLCanvasElement, lines: readonly ChartLine[], { now, windowMs, range, look, pointer }: {
  now: number
  windowMs: number
  /** A fixed scale; undefined: it fits the values. */
  range: ChartRange | undefined
  look: ChartLook
  pointer: number | undefined
}): void => {
  const { clientWidth: w, clientHeight: h } = canvas
  const ctx = canvas.getContext('2d')
  if (!ctx || w === 0 || h === 0) return
  const dense = (window.devicePixelRatio || 1) * (canvas.currentCSSZoom ?? 1)
  if (canvas.width !== Math.round(w * dense) || canvas.height !== Math.round(h * dense)) {
    canvas.width = Math.round(w * dense)
    canvas.height = Math.round(h * dense)
  }
  ctx.setTransform(dense, 0, 0, dense, 0, 0)
  ctx.clearRect(0, 0, w, h)
  ctx.font = `${look.textSize}px ${look.font}`

  const start = now - windowMs
  const points = lines.map((l) => pointsFrom(l.history, start))
  const line = look.textSize + GAP
  const legend = lines.length > 0 ? line : 0
  const bottom = h - line
  const most = Math.max(2, Math.floor((bottom - legend) / (line * 1.8)))
  const scale = range && range.max > range.min ? range : fitting(points, most)
  const marks = marksOf(scale, most)
  const step = roundStep(scale.max - scale.min, most)
  const left = Math.max(...marks.map((m) => ctx.measureText(chartNumber(m, step)).width), 0) + GAP
  const right = w - 2
  const top = legend + look.textSize / 2
  const x = (at: number) => left + ((at - start) / windowMs) * (right - left)
  const y = (value: number) => bottom - ((value - scale.min) / (scale.max - scale.min)) * (bottom - top)

  ctx.lineWidth = 1
  ctx.strokeStyle = look.grid
  ctx.fillStyle = look.text
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'right'
  ctx.beginPath()
  for (const m of marks) {
    ctx.moveTo(left, Math.round(y(m)) + 0.5)
    ctx.lineTo(right, Math.round(y(m)) + 0.5)
    ctx.fillText(chartNumber(m, step), left - GAP, y(m))
  }
  const seconds = roundStep(windowMs / 1000, Math.max(1, Math.floor((right - left) / (look.textSize * 6)))) * 1000
  ctx.textBaseline = 'bottom'
  for (let ago = 0; ago <= windowMs; ago += seconds) {
    const at = x(now - ago)
    ctx.textAlign = ago === 0 ? 'right' : at < left + look.textSize * 2 ? 'left' : 'center'
    ctx.fillText(secondsAgo(ago), at, h)
  }
  ctx.stroke()

  ctx.save()
  ctx.beginPath()
  ctx.rect(left, top - 1, right - left, bottom - top + 2)
  ctx.clip()
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  points.forEach((own, i) => {
    if (own.length === 0) return
    ctx.strokeStyle = lines[i]!.color
    ctx.beginPath()
    own.forEach((p, n) => {
      if (n === 0) ctx.moveTo(x(p.at), y(p.y))
      else { ctx.lineTo(x(p.at), y(own[n - 1]!.y)); ctx.lineTo(x(p.at), y(p.y)) }
    })
    ctx.lineTo(right, y(own.at(-1)!.y))
    ctx.stroke()
  })
  ctx.restore()

  // The legend names each line with its value now, or under the pointer.
  const at = pointer !== undefined && pointer >= left && pointer <= right ? start + ((pointer - left) / (right - left)) * windowMs : undefined
  if (at !== undefined) {
    ctx.lineWidth = 1
    ctx.strokeStyle = look.text
    ctx.beginPath()
    ctx.moveTo(pointer!, top)
    ctx.lineTo(pointer!, bottom)
    ctx.stroke()
  }
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  let along = left
  lines.forEach((l, i) => {
    const value = valueAtTime(points[i]!, at ?? now)
    ctx.fillStyle = l.color
    ctx.beginPath()
    ctx.arc(along + 4, look.textSize / 2, 4, 0, 2 * Math.PI)
    ctx.fill()
    ctx.fillStyle = look.strong
    const text = `${l.name} ${value === undefined ? '—' : chartNumber(value, step / 10)}`
    ctx.fillText(text, along + 8 + GAP, look.textSize / 2)
    along += 8 + 3 * GAP + ctx.measureText(text).width
  })
  if (at !== undefined) {
    ctx.fillStyle = look.text
    ctx.textAlign = 'right'
    ctx.fillText(secondsAgo(Math.round((now - at) / 100) * 100), right, look.textSize / 2)
  }
}
