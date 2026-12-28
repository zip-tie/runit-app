import { describe, expect, it } from 'vitest'
import { leftViews, VIEW_NAMES, viewLook } from './ViewTabs'

describe('the tabs of the views', () => {
  it('has the Console and the Remote on the right, the rest on the left', () => {
    expect(leftViews(false).map((v) => v.name)).toEqual(['Project', 'Devices', 'Library', 'Code', 'Screens', 'Docs'])
  })
  it('offers no view of a program in the board profile mode', () => {
    expect(leftViews(true).map((v) => v.name)).toEqual(['Project', 'Devices', 'Docs'])
  })
  it('has a name and an icon for every view, wherever its tab is', () => {
    for (const name of VIEW_NAMES) expect(viewLook(name)).toMatchObject({ name, icon: expect.anything() })
  })
})
