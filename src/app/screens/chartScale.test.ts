import { describe, expect, it } from 'vitest'
import { agoText, chartHeight, chartStep, fitScale, matchScale, pointsOver, scaleTexts } from './chartScale'

// The same cases as the board's (runit-esp, sys_screen/host_test/test_chart.c).
describe('a chart, as the board works it out', () => {
  it.each([
    [[21.3, 24.4], 4, 21, 25, 4], [[0, 100], 4, 0, 100, 2], [[-3, 7], 5, -4, 8, 6], [[24.31, 24.38], 4, 24.3, 24.38, 4], [[24, 24], 4, 23, 25, 4], [[0], 2, -1, 1, 2],
  ])('fits %j in about %i parts', (values, most, min, max, parts) => {
    const scale = fitScale(values, most)!
    expect(scale.min).toBeCloseTo(min, 6)
    expect(scale.max).toBeCloseTo(max, 6)
    expect(scale.parts).toBe(parts)
  })

  it('has no scale without a value', () => {
    expect(fitScale([], 4)).toBeUndefined()
  })

  it.each([
    [[56, 63], 4, 56, 64], [[59, 63], 2, 55, 65], [[-0.9, 1.1], 2, -2, 2], [[60, 60], 5, 59, 61.5],
  ])('gives a second line, %j, a scale in the first one\'s %i parts', (values, parts, min, max) => {
    const scale = matchScale(values, parts)!
    expect(scale.min).toBeCloseTo(min, 6)
    expect(scale.max).toBeCloseTo(max, 6)
    expect(scale.parts).toBe(parts)
    expect(matchScale([], parts)).toBeUndefined()
  })

  it('writes its marks with the decimals they need', () => {
    expect(scaleTexts({ min: 21, max: 25, parts: 4 })).toEqual(['21', '22', '23', '24', '25'])
    expect(scaleTexts({ min: -0.5, max: 0.5, parts: 2 })).toEqual(['-0.5', '0.0', '0.5'])
    expect(scaleTexts({ min: 24.3, max: 24.38, parts: 4 })).toEqual(['24.30', '24.32', '24.34', '24.36', '24.38'])
    expect(scaleTexts({ min: 0, max: 50, parts: 4 })).toEqual(['0.0', '12.5', '25.0', '37.5', '50.0'])
  })

  it('writes a time ago in the unit that fits', () => {
    expect([0, 2.5, 60, 120, 150, 1800, 3600, 65535].map(agoText)).toEqual(['now', '-2.5 s', '-60 s', '-2 min', '-2.5 min', '-30 min', '-1 h', '-18.2 h'])
  })

  it('holds a value from one point to the next', () => {
    expect([chartStep(60, 101), chartStep(60, 1), chartStep(1, 5000)]).toEqual([600, 60000, 1])
    expect(pointsOver([{ at: 1500, y: 7 }, { at: 3100, y: 9 }], 4, 5, 5400)).toEqual([undefined, 7, 7, 9, 9])
  })

  it('puts a value past the scale outside of it, on neither edge', () => {
    const scale = { min: 20, max: 35, parts: 4 }
    expect([20, 27.5, 35, 38, 95, -300].map((v) => chartHeight(v, scale))).toEqual([0, 0.5, 1, 1.2, 2, -1])
    expect(chartHeight(5, { min: 5, max: 5, parts: 4 })).toBe(0)
  })
})
