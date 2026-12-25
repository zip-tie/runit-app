import { describe, expect, it } from 'vitest'
import { chartNumber, fitting, marksOf, pointsFrom, roundStep, valueAtTime } from './chart'

describe("the chart's points", () => {
  const history = [{ at: 0, value: 1 }, { at: 100, value: 2 }, { at: 200, value: true }, { at: 300, value: 'x' as never }]

  it('begin with the value that holds at the start of the window', () => {
    expect(pointsFrom(history, 150)).toEqual([{ at: 150, y: 2 }, { at: 200, y: 1 }])
    expect(pointsFrom(history, -50)).toEqual([{ at: 0, y: 1 }, { at: 100, y: 2 }, { at: 200, y: 1 }])
    expect(pointsFrom([], 0)).toEqual([])
  })

  it('hold until the next', () => {
    const points = pointsFrom(history, 0)
    expect([valueAtTime(points, 199), valueAtTime(points, 5000), valueAtTime(points, -1)]).toEqual([2, 1, undefined])
  })
})

describe("the chart's scale", () => {
  it('has round marks', () => {
    expect([roundStep(100, 5), roundStep(7, 5), roundStep(0.3, 4)]).toEqual([20, 2, 0.1])
    expect(marksOf({ min: -100, max: 100 }, 4)).toEqual([-100, -50, 0, 50, 100])
    expect(marksOf({ min: 0, max: 0.3 }, 4)).toEqual([0, 0.1, 0.2, 0.3])
  })

  it('fits the values from mark to mark, and one value too', () => {
    expect(fitting([[{ at: 0, y: 3 }], [{ at: 0, y: 97 }]], 5)).toEqual({ min: 0, max: 100 })
    const flat = fitting([[{ at: 0, y: 5 }]], 4)
    expect(flat.min).toBeLessThan(5)
    expect(flat.max).toBeGreaterThan(5)
    expect(fitting([[]], 4)).toEqual({ min: 0, max: 1 })
  })

  it('writes a value as short as its marks need', () => {
    expect([chartNumber(20, 20), chartNumber(0.1 + 0.2, 0.1), chartNumber(12.3456, 2)]).toEqual(['20', '0.3', '12.3'])
  })
})
