import { describe, expect, it } from 'vitest'
import { barShown } from './WindowBar'

describe('the window bar', () => {
  it('comes at the top edge, stays under the pointer and goes when it leaves', () => {
    expect([barShown(false, 20), barShown(false, 0), barShown(true, 20), barShown(true, 60)]).toEqual([false, true, true, false])
  })
})
