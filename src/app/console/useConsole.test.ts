import { describe, expect, it } from 'vitest'
import { dateLines } from './useConsole'
import type { ConsoleLine } from './useConsole'

const line = (id: number, at: number, more: Partial<ConsoleLine> = {}): ConsoleLine => ({ id, at, level: 'I', text: 'x', ...more })

describe('dateLines', () => {
  it('dates a line that waited for the clock by its uptime', () => {
    expect(dateLines([line(1, 5000, { uptimeMs: 200, undated: true })], 4000)).toEqual([line(1, 4200, { uptimeMs: 200 })])
  })

  it('leaves a line of an earlier start as it was dated', () => {
    const before = line(1, 5000, { uptimeMs: 4000 })

    expect(dateLines([before, line(2, 9100, { uptimeMs: 100, undated: true })], 9000)[0]).toBe(before)
  })

  it('without a clock keeps the arrival, for good', () => {
    const kept = dateLines([line(1, 5000, { uptimeMs: 200, undated: true })], undefined)

    expect(kept).toEqual([line(1, 5000, { uptimeMs: 200 })])
    expect(dateLines(kept, 9000)).toBe(kept)
  })
})
