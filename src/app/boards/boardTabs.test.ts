import { describe, expect, it } from 'vitest'
import { boardTabs, changeView, chooseView, closeBoard, closeView, noTabs, openedWith, renumberTabs, shownView, viewTabs, withBoardTab, withViewTab } from './boardTabs'

const none = noTabs('a')
const two = withBoardTab(withBoardTab(none, 'a', 3), 'a', 2)

describe('the tabs of the boards', () => {
  it("are the app's own board, then the opened ones in their order, each once", () => {
    expect(boardTabs(none, 'a', [1, 2, 3], 1, 1)).toEqual([1])
    expect(boardTabs(withBoardTab(two, 'a', 3), 'a', [1, 2, 3], 1, 2)).toEqual([1, 3, 2])
    expect(boardTabs(two, 'a', [1, 2, 3], 3, 3)).toEqual([3, 2])
  })

  it('have the shown board also when it was not opened by hand', () => {
    expect(boardTabs(none, 'a', [1, 2], 1, 2)).toEqual([1, 2])
  })

  it('go with a closed or a removed board, and with the project', () => {
    expect(boardTabs(closeBoard(two, 3), 'a', [1, 2, 3], 1, 1)).toEqual([1, 2])
    expect(boardTabs(two, 'a', [1, 2], 1, 1)).toEqual([1, 2])
    expect(boardTabs(two, 'b', [1, 2, 3], 1, 1)).toEqual([1])
    expect(withBoardTab(two, 'b', 1)).toEqual({ project: 'b', boards: [1], views: [] })
  })

  it('stay with a board that got another id', () => {
    const tabs = renumberTabs(withViewTab(two, 'a', { board: 3, view: 'Code', profile: false }), 3, 7)
    expect(boardTabs(tabs, 'a', [1, 2, 7], 1, 7)).toEqual([1, 7, 2])
    expect(shownView(tabs, 'a', 7)?.view).toBe('Code')
  })
})

describe('the tabs of the views', () => {
  const code = withViewTab(none, 'a', { board: 1, view: 'Code', profile: false })
  const both = withViewTab(code, 'a', { board: 1, view: 'Screens', profile: false })
  const views = (tabs: typeof both) => viewTabs(tabs, 'a', 1).map((v) => v.view)

  it('are one a view of a board, the opened one on', () => {
    const again = withViewTab(both, 'a', { board: 1, view: 'Code', profile: false })
    expect(views(again)).toEqual(['Code', 'Screens'])
    expect([both, again].map((t) => shownView(t, 'a', 1)?.view)).toEqual(['Screens', 'Code'])
  })

  it('are on only with their own board, and off when it is shown itself', () => {
    expect(shownView(both, 'a', 2)).toBeUndefined()
    expect(shownView(both, 'b', 1)).toBeUndefined()
    expect(shownView(withBoardTab(both, 'a', 1), 'a', 1)).toBeUndefined()
  })

  it('take another view alone', () => {
    const changed = changeView(both, shownView(both, 'a', 1)!.id, { view: 'Devices' })
    expect(views(changed)).toEqual(['Code', 'Devices'])
  })

  it('are found by their view, and the board\'s own tab by what it shows', () => {
    const own = { view: 'Project', profile: false } as const
    const wanted = (view: 'Code' | 'Project' | 'Docs', profile = false) => openedWith(viewTabs(both, 'a', 1), own, { view, profile })
    expect(wanted('Code')).toMatchObject({ view: 'Code' })
    expect(wanted('Project')).toBe('board')
    expect([wanted('Docs'), wanted('Project', true)]).toEqual([undefined, undefined])
  })

  it('leave the board shown when the one that is on is closed', () => {
    const [first, second] = viewTabs(both, 'a', 1)
    expect(shownView(closeView(both, second!.id), 'a', 1)).toBeUndefined()
    expect(shownView(closeView(both, first!.id), 'a', 1)?.view).toBe('Screens')
    expect(shownView(chooseView(both, first!.id), 'a', 1)?.view).toBe('Code')
    expect(views(closeBoard(both, 1))).toEqual([])
  })
})
