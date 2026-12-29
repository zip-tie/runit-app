import { describe, expect, it } from 'vitest'
import type { WatchPlan } from '@engine'
import { liveFields, liveText, liveTreeSummary, LiveValues } from './live'

describe('live values', () => {
  it('formats scalar, string, array values and tree summaries', () => {
    expect(liveText(true)).toBe('true')
    expect(liveText(42)).toBe('42')
    expect(liveText(3.1415926)).toBe('3.1416')
    expect(liveText(new Uint8Array([0x68, 0x69, 0x00, 0x58]))).toBe('"hi"')
    expect(liveText([1, 2, 3, 4, 5])).toBe('[1, 2, 3, 4, …]')

    expect(liveTreeSummary({ id: 1, name: 'n', type: 'u32', valueText: '7', changed: false })).toBe('7')
    expect(liveTreeSummary({ id: 1, name: 'o', type: 'ptr', children: [], changed: false })).toBe('{}')
    expect(liveTreeSummary({ id: 1, name: 'o', type: 'ptr', children: [{ id: 2, name: 'k', type: 'u32', valueText: '1', changed: false }], changed: false })).toBe('{1}')
    expect(liveTreeSummary({ id: 1, name: 'a', type: 'ptr', children: [{ id: 2, name: '[0]', type: 'u32', valueText: '1', changed: false }], changed: false })).toBe('[1]')
  })

  it('knows that it lacks values, after a clear too: they have to be asked for again', () => {
    const live = new LiveValues(500)
    const plan: WatchPlan = { ids: [1, 2], targets: new Map([[1, ['a']], [2, ['b']]]), dropped: 0 }
    const comes = (id: number) => live.apply({ objects: [], values: [{ id, start: 0, bytes: new Uint8Array(0), type: 'u32', value: 7 }] }, plan, 1000)
    comes(1)
    expect(live.lacks(plan)).toBe(true)
    comes(2)
    expect(live.lacks(plan)).toBe(false)
    live.clear()
    expect(live.lacks(plan)).toBe(true)
    expect(live.lacks({ ids: [] })).toBe(false)
  })

  it('tracks pulses, hold windows, trails and dynamic pointer trees', () => {
    const live = new LiveValues(500)
    const plan: WatchPlan = {
      ids: [1, 10],
      targets: new Map([
        [1, ['flag']],
        [10, ['root']],
      ]),
      dropped: 0,
    }

    live.keepTrails(new Map([['flag', 2]]))
    expect(live.apply({ objects: [], values: [{ id: 1, start: 0, bytes: new Uint8Array([1]), type: 'bool', value: true }] }, plan, 1000)).toBe(true)
    expect(live.active('flag', 1200)).toBe(true)
    expect(live.flag('flag', 1200)).toBe(true)
    live.apply({ objects: [], values: [{ id: 1, start: 0, bytes: new Uint8Array([0]), type: 'bool', value: false }] }, plan, 1100)
    expect(live.active('flag', 1400)).toBe(true)
    expect(live.active('flag', 1600)).toBe(false)
    expect(live.history('flag').map((v) => v.value)).toEqual([true, false])

    live.apply(
      {
        objects: [
          { id: 10, type: 'ptr', name: 'ref', payload: 0, flags: 0 },
          { id: 11, type: 'ptr', name: 'msg', payload: 0, flags: 0 },
          { id: 12, type: 'u32', name: 'temp', payload: 0, flags: 0 },
        ],
        values: [
          { id: 10, start: 0, bytes: new Uint8Array(0), type: 'ptr', value: [11] },
          { id: 11, start: 0, bytes: new Uint8Array(0), type: 'ptr', value: [12] },
          { id: 12, start: 0, bytes: new Uint8Array(0), type: 'u32', value: 25 },
        ],
      },
      plan,
      2000,
    )

    const tree = live.tree('root', 2100)
    expect(tree?.name).toBe('msg')
    expect(tree?.children?.[0]).toMatchObject({ name: 'temp', valueText: '25', changed: true })
    expect(live.tree('root', 2600)?.changed).toBe(false)
    expect(liveFields(tree!)).toEqual([[{ kind: 'name', name: 'temp' }]])
  })

  it('pads sparse partial array updates instead of shifting elements and tracks expiry for pointer-only updates', () => {
    const live = new LiveValues(500)
    const plan: WatchPlan = {
      ids: [5, 10],
      targets: new Map([[5, ['arr']]]),
      dropped: 0,
    }

    live.apply({ objects: [], values: [{ id: 5, start: 0, bytes: new Uint8Array(0), type: 'u32', value: [1, 2] }] }, plan, 1000)
    live.apply({ objects: [], values: [{ id: 5, start: 3, bytes: new Uint8Array(0), type: 'u32', value: [9] }] }, plan, 1050)
    expect(live.value('arr')).toEqual([1, 2, 0, 9])

    const ptrOnly = new LiveValues(500)
    const emptyPlan: WatchPlan = { ids: [10], targets: new Map(), dropped: 0 }
    ptrOnly.apply({ objects: [{ id: 10, type: 'ptr', name: 'dyn', payload: 0, flags: 0 }], values: [{ id: 10, start: 0, bytes: new Uint8Array(0), type: 'ptr', value: [] }] }, emptyPlan, 2000)
    expect(ptrOnly.nextExpiry(2100)).toBe(400)
    expect(ptrOnly.nextExpiry(2600)).toBeUndefined()
  })
})
