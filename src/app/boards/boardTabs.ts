/*
 * The boards of the project with a tab in the window's bar: the app's own (the connected one, or the one connected last) first and
 * always, then each the user opened from there.
 */

/** The boards the user opened, of one project: the ids of another one's boards say nothing here. */
export interface OpenedBoards {
  readonly project: string
  readonly boards: readonly number[]
}

export const withOpened = (opened: OpenedBoards, project: string, board: number): OpenedBoards => {
  const boards = opened.project === project ? opened.boards : []
  return { project, boards: boards.includes(board) ? boards : [...boards, board] }
}

export const withoutOpened = (opened: OpenedBoards, board: number): OpenedBoards => ({ ...opened, boards: opened.boards.filter((b) => b !== board) })

/** Board `from` has the id `to` now. */
export const renumberOpened = (opened: OpenedBoards, from: number, to: number): OpenedBoards => ({ ...opened, boards: opened.boards.map((b) => (b === from ? to : b)) })

/** The tabs from the left. `own`: the app's own board; `shown`: the one shown, which has a tab however it came to be shown. */
export const boardTabs = (opened: OpenedBoards, project: string, existing: readonly number[], own: number, shown: number): number[] =>
  [...new Set([own, ...(opened.project === project ? opened.boards : []), shown])].filter((b) => existing.includes(b))
