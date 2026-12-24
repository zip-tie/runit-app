import { expect, it } from 'vitest'
import { nextFocus } from './focusTrap'

it('keeps Tab among the controls of the dialog', () => {
  expect([nextFocus(3, -1, false), nextFocus(3, 0, false), nextFocus(3, 2, false)]).toEqual([0, 1, 0])
  expect([nextFocus(3, -1, true), nextFocus(3, 0, true), nextFocus(3, 2, true)]).toEqual([2, 2, 1])
  expect(nextFocus(0, -1, false)).toBeUndefined()
})
