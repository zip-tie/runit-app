import { describe, expect, it } from 'vitest'
import { dutyOfPercent, percentOfDuty } from './display'

describe('backlight', () => {
  it('reaches both ends of the duty, and shows every percent as the one it was set to', () => {
    expect([dutyOfPercent(0, 4095), dutyOfPercent(100, 4095)]).toEqual([0, 4095])
    for (let percent = 0; percent <= 100; percent++) expect(percentOfDuty(dutyOfPercent(percent, 4095), 4095)).toBe(percent)
  })
})
