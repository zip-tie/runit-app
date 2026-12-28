import { beforeEach, describe, expect, it, vi } from 'vitest'
import { inSight } from './inSight'

type Style = { overflowY?: string; position?: string }
const styles = new Map<unknown, Style>()

/** An element at left, top, right, bottom, in `parentElement`. */
const box = ([left, top, right, bottom]: readonly [number, number, number, number], parentElement: Element | null = null, style: Style = {}): Element => {
  const el = { parentElement, getBoundingClientRect: () => ({ left, top, right, bottom }) } as unknown as Element
  styles.set(el, style)
  return el
}

describe('inSight', () => {
  beforeEach(() => vi.stubGlobal('getComputedStyle', (el: unknown) => ({ overflowY: 'visible', position: 'static', ...styles.get(el) })))

  const panel = box([0, 50, 100, 200], null, { overflowY: 'auto' })

  it('is all of an element that nothing cuts', () => {
    expect(inSight(box([10, 60, 90, 80], panel))).toEqual({ left: 10, top: 60, right: 90, bottom: 80 })
  })

  it('is cut where the list it is in ends, however deep in it', () => {
    expect(inSight(box([10, 20, 90, 80], box([0, 0, 100, 400], panel)))).toEqual({ left: 10, top: 50, right: 90, bottom: 80 })
  })

  it('is nothing for an element turned out of its list, or with no size', () => {
    expect(inSight(box([10, 10, 90, 40], panel))).toBeUndefined()
    expect(inSight(box([10, 60, 10, 60], panel))).toBeUndefined()
  })

  it('looks no further than the root', () => {
    const root = box([0, 0, 100, 400], panel)
    expect(inSight(box([10, 10, 90, 40], root), root)).toEqual({ left: 10, top: 10, right: 90, bottom: 40 })
  })

  it('is cut under a head that stays at the top of the list, and the head is not', () => {
    const list = box([0, 50, 100, 400], panel)
    const head = box([0, 50, 100, 90], list, { position: 'sticky' })
    Object.assign(list, { firstElementChild: head })
    expect(inSight(box([10, 60, 90, 120], box([0, 60, 100, 300], list)))).toEqual({ left: 10, top: 90, right: 90, bottom: 120 })
    expect(inSight(box([10, 55, 90, 85], list))).toBeUndefined()
    expect(inSight(box([70, 60, 90, 80], head))).toEqual({ left: 70, top: 60, right: 90, bottom: 80 })
  })

  it('does not cut what is fixed to the window', () => {
    expect(inSight(box([10, 10, 90, 40], panel, { position: 'fixed' }))).toEqual({ left: 10, top: 10, right: 90, bottom: 40 })
  })
})
