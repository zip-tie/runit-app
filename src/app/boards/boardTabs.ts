import type { ViewName } from '../shell/ViewTabs'

/*
 * The tabs of the project's boards in the window's bar: the app's own board (the connected one, or the one connected last) first and
 * always, then each the user opened from there; after each board the views of it the user opened in a tab of their own.
 */

/** A view of a board in a tab of its own: it keeps its view while the board's tab and the others keep theirs. */
export interface ViewTab {
  readonly id: number
  readonly board: number
  readonly view: ViewName
  /** The board profile's view, not the project's. */
  readonly profile: boolean
}

/** The tabs the user opened, of one project: the ids of another one's boards say nothing here. */
export interface OpenedTabs {
  readonly project: string
  readonly boards: readonly number[]
  readonly views: readonly ViewTab[]
  /** The view tab chosen last; none: the board's own tab. */
  readonly chosen?: number
}

export const noTabs = (project: string): OpenedTabs => ({ project, boards: [], views: [] })
const tabsOf = (opened: OpenedTabs, project: string): OpenedTabs => (opened.project === project ? opened : noTabs(project))
const without = ({ chosen: _, ...rest }: OpenedTabs): OpenedTabs => rest

/** The board's own tab, opened and chosen. */
export const withBoardTab = (opened: OpenedTabs, project: string, board: number): OpenedTabs => {
  const tabs = without(tabsOf(opened, project))
  return tabs.boards.includes(board) ? tabs : { ...tabs, boards: [...tabs.boards, board] }
}

/** A tab with that view of the board, chosen: the one there is, else a new one. */
export const withViewTab = (opened: OpenedTabs, project: string, wanted: Omit<ViewTab, 'id'>): OpenedTabs => {
  const tabs = withBoardTab(opened, project, wanted.board)
  const there = tabs.views.find((v) => v.board === wanted.board && v.view === wanted.view && v.profile === wanted.profile)
  if (there) return { ...tabs, chosen: there.id }
  const id = Math.max(0, ...tabs.views.map((v) => v.id)) + 1
  return { ...tabs, views: [...tabs.views, { id, ...wanted }], chosen: id }
}

/** Where a view of a board is open already: a tab of its own, the board's tab (`own`: what that shows); undefined: nowhere. */
export const openedWith = (views: readonly ViewTab[], own: Pick<ViewTab, 'view' | 'profile'>, wanted: Pick<ViewTab, 'view' | 'profile'>): ViewTab | 'board' | undefined => {
  const same = (tab: Pick<ViewTab, 'view' | 'profile'>) => tab.view === wanted.view && tab.profile === wanted.profile
  return views.find(same) ?? (same(own) ? 'board' : undefined)
}

export const chooseView = (opened: OpenedTabs, id: number): OpenedTabs => ({ ...opened, chosen: id })

/** Another view in the tab. */
export const changeView = (opened: OpenedTabs, id: number, change: Partial<Pick<ViewTab, 'view' | 'profile'>>): OpenedTabs =>
  ({ ...opened, views: opened.views.map((v) => (v.id === id ? { ...v, ...change } : v)) })

/** The board's own tab is shown after the one of its view. */
export const closeView = (opened: OpenedTabs, id: number): OpenedTabs => ({ ...(opened.chosen === id ? without(opened) : opened), views: opened.views.filter((v) => v.id !== id) })

/** The board's tab with those of its views. */
export const closeBoard = (opened: OpenedTabs, board: number): OpenedTabs =>
  ({ ...opened, boards: opened.boards.filter((b) => b !== board), views: opened.views.filter((v) => v.board !== board) })

/** Board `from` has the id `to` now. */
export const renumberTabs = (opened: OpenedTabs, from: number, to: number): OpenedTabs =>
  ({ ...opened, boards: opened.boards.map((b) => (b === from ? to : b)), views: opened.views.map((v) => (v.board === from ? { ...v, board: to } : v)) })

/** The boards with a tab, from the left. `own`: the app's own board; `shown`: the one shown, which has a tab however it came to be shown. */
export const boardTabs = (opened: OpenedTabs, project: string, existing: readonly number[], own: number, shown: number): number[] =>
  [...new Set([own, ...tabsOf(opened, project).boards, shown])].filter((b) => existing.includes(b))

export const viewTabs = (opened: OpenedTabs, project: string, board: number): readonly ViewTab[] => tabsOf(opened, project).views.filter((v) => v.board === board)

/** The view tab that is on while the board `shown` is shown; undefined: the board's own. */
export const shownView = (opened: OpenedTabs, project: string, shown: number): ViewTab | undefined => viewTabs(opened, project, shown).find((v) => v.id === opened.chosen)
