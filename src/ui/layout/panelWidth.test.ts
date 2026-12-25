import { describe, expect, it } from 'vitest'
// @ts-expect-error: a plain module of the desktop shell, without types
import { minimumSize } from '../../../electron/windowSize.mjs'
import { barWidth, COLLAPSED_WIDTH, fitPanels, FRAME_SPACE, leftAfter, leftIsOpen, MIN_CENTER, MIN_VIEW, narrowCentre } from './panelWidth'
import type { FrameWants } from './panelWidth'

const want = (over: Partial<FrameWants>): FrameWants => ({
  view: 1067, leftOpen: true, rightOpen: true, leftWidth: 260, rightWidth: 440, leftButtons: 5, rightButtons: 6, pills: 0, ...over,
})
const centre = (w: FrameWants) => {
  const { left, right, leftShown } = fitPanels(w)
  return w.view - (leftShown ? left : COLLAPSED_WIDTH) - (w.rightOpen ? right : COLLAPSED_WIDTH) - FRAME_SPACE
}

describe('the left panel while the centre has no use for it', () => {
  const open = { usual: true, anyway: false }
  const collapsed = { usual: false, anyway: false }

  it('is collapsed, and as it was before once the centre has a use for it', () => {
    expect([leftIsOpen(open, true), leftIsOpen(open, false)]).toEqual([false, true])
    expect([leftIsOpen(collapsed, true), leftIsOpen(collapsed, false)]).toEqual([false, false])
  })

  it('opens when the user opens it, and collapsing it there again leaves it open elsewhere', () => {
    const opened = leftAfter(open, true, true)
    expect(leftIsOpen(opened, true)).toBe(true)
    const closed = leftAfter(opened, true, false)
    expect([leftIsOpen(closed, true), leftIsOpen(closed, false)]).toEqual([false, true])
  })

  it('collapsed where it is used stays collapsed', () => {
    expect(leftAfter(open, false, false)).toEqual(collapsed)
  })
})

describe('fitPanels', () => {
  it('keeps both panels open while the action bar still fits between them', () => {
    expect(fitPanels(want({})).leftShown).toBe(true)
    expect(centre(want({}))).toBeGreaterThanOrEqual(narrowCentre(0))
  })

  it('draws the left panel collapsed when the right header and a pill leave the bar no room', () => {
    const tight = want({ rightButtons: 9, pills: 1 })
    expect(fitPanels(tight).leftShown).toBe(false)
    expect(centre(tight)).toBeGreaterThanOrEqual(narrowCentre(1))
  })

  it('shows the left panel again once the right one closes', () => {
    expect(fitPanels(want({ rightButtons: 9, pills: 1, rightOpen: false })).leftShown).toBe(true)
  })

  it('never makes a panel narrower than its header', () => {
    const { left, right } = fitPanels(want({ leftButtons: 6, rightButtons: 9, leftWidth: 0, rightWidth: 0 }))
    expect(left).toBe(barWidth(6))
    expect(right).toBe(barWidth(9))
  })

  it('leaves the centre its full bar in a wide window, whatever widths are remembered', () => {
    expect(centre(want({ view: 1700, leftWidth: 5000, rightWidth: 5000 }))).toBeGreaterThanOrEqual(MIN_CENTER)
  })
})

describe('the least window', () => {
  it('holds the widest right header beside the bar with a pill', () => {
    expect(centre(want({ view: MIN_VIEW, rightButtons: 9, pills: 1, rightWidth: 0 }))).toBeGreaterThanOrEqual(narrowCentre(1))
  })

  it('is what the desktop window goes down to, at its zoom', () => {
    const area = { width: 4000, height: 3000 }
    expect(minimumSize(1, area).width).toBeGreaterThanOrEqual(MIN_VIEW)
    expect(minimumSize(1.3, area).width).toBeGreaterThanOrEqual(MIN_VIEW * 1.3)
  })

  it('is never larger than the screen', () => {
    expect(minimumSize(3, { width: 1366, height: 728 })).toEqual({ width: 1366, height: 728 })
  })
})
