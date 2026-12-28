import { describe, expect, it } from 'vitest'
import { boardTabs, renumberOpened, withOpened, withoutOpened } from './boardTabs'

const none = { project: 'a', boards: [] }
const two = withOpened(withOpened(none, 'a', 3), 'a', 2)

describe('the tabs of the boards', () => {
  it("are the app's own board, then the opened ones in their order, each once", () => {
    expect(boardTabs(none, 'a', [1, 2, 3], 1, 1)).toEqual([1])
    expect(boardTabs(withOpened(two, 'a', 3), 'a', [1, 2, 3], 1, 2)).toEqual([1, 3, 2])
    expect(boardTabs(two, 'a', [1, 2, 3], 3, 3)).toEqual([3, 2])
  })

  it('have the shown board also when it was not opened by hand', () => {
    expect(boardTabs(none, 'a', [1, 2], 1, 2)).toEqual([1, 2])
  })

  it('go with a closed or a removed board, and with the project', () => {
    expect(boardTabs(withoutOpened(two, 3), 'a', [1, 2, 3], 1, 1)).toEqual([1, 2])
    expect(boardTabs(two, 'a', [1, 2], 1, 1)).toEqual([1, 2])
    expect(boardTabs(two, 'b', [1, 2, 3], 1, 1)).toEqual([1])
    expect(withOpened(two, 'b', 1)).toEqual({ project: 'b', boards: [1] })
  })

  it('stay with a board that got another id', () => {
    expect(boardTabs(renumberOpened(two, 3, 7), 'a', [1, 2, 7], 1, 7)).toEqual([1, 7, 2])
  })
})
