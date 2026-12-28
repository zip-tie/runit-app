import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HOLD_MS, holdHandlers } from './useHold'

const click = (detail = 1) => ({ detail, preventDefault: vi.fn(), stopPropagation: vi.fn() })
const menu = { preventDefault: () => undefined }

describe('holdHandlers', () => {
  beforeEach(() => { vi.useFakeTimers() })

  it('runs on a long press and takes the click it ends with', () => {
    const run = vi.fn()
    const on = holdHandlers(run)
    on.onPointerDown({ button: 0 })
    vi.advanceTimersByTime(HOLD_MS)
    on.onPointerUp()
    const ending = click()
    on.onClickCapture(ending)
    expect([run.mock.calls.length, ending.stopPropagation.mock.calls.length]).toEqual([1, 1])
  })

  it('leaves a short press and a pointer that went away alone', () => {
    const run = vi.fn()
    const on = holdHandlers(run)
    for (const end of [on.onPointerUp, on.onPointerLeave, on.onPointerCancel]) {
      on.onPointerDown({ button: 0 })
      vi.advanceTimersByTime(HOLD_MS - 1)
      end()
      vi.advanceTimersByTime(HOLD_MS)
    }
    const short = click()
    on.onClickCapture(short)
    expect([run.mock.calls.length, short.stopPropagation.mock.calls.length]).toEqual([0, 0])
  })

  it('runs on a right click, and the next click is a click', () => {
    const run = vi.fn()
    const on = holdHandlers(run)
    on.onPointerDown({ button: 2 })
    on.onContextMenu(menu)
    const next = click(0)
    on.onClickCapture(next)
    expect([run.mock.calls.length, next.stopPropagation.mock.calls.length]).toEqual([1, 0])
  })

  it('runs once for a finger held, whichever of the two comes first', () => {
    const run = vi.fn()
    const on = holdHandlers(run)
    on.onPointerDown({ button: 0 })
    on.onContextMenu(menu)
    vi.advanceTimersByTime(HOLD_MS)
    expect(run).toHaveBeenCalledTimes(1)
    on.onPointerDown({ button: 0 })
    vi.advanceTimersByTime(HOLD_MS)
    on.onContextMenu(menu)
    expect(run).toHaveBeenCalledTimes(2)
  })
})
