import { expect, it } from 'vitest'
import { since } from './SafeState'

it('tells how long the board is in its safe state in whole units', () => {
  expect([0, 59_900, 60_000, 119_900, 3_599_900, 3_600_000, 7_260_000].map(since)).toEqual(['0 s', '59 s', '1 min 0 s', '1 min 59 s', '59 min 59 s', '1 h 0 min', '2 h 1 min'])
})
