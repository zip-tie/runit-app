import { describe, expect, it } from 'vitest'
import type { PickerRow } from './LinkWindows'
import { onlyWay } from './onlyWay'

describe('the only way to link two blocks', () => {
  const done = { key: 'eno' }
  const out = { key: 'q0' }
  const runWhen: PickerRow = { key: 'en', label: 'Run when', detail: '', value: 'flow', target: { block: 'b', side: 'en' }, ok: true }
  const input = (index: number, change: Partial<PickerRow> = {}): PickerRow => ({ key: `in${index}`, label: `In ${index}`, detail: '', value: 'float', target: { block: 'b', side: 'in', index }, ok: true, ...change })

  it('is the one pin that takes the one thing sent', () => {
    expect(onlyWay([done], [runWhen])).toBe(runWhen)
    expect(onlyWay([done], [runWhen, input(0, { ok: false })])).toBe(runWhen)
  })

  it('is none while there is a choice, or nothing fits', () => {
    expect(onlyWay([done, out], [runWhen])).toBeUndefined()
    expect(onlyWay([done], [runWhen, input(0)])).toBeUndefined()
    expect(onlyWay([done], [input(0, { ok: false })])).toBeUndefined()
    expect(onlyWay([done], [])).toBeUndefined()
  })

  it('is none when the pin holds something else already: that is asked first', () => {
    expect(onlyWay([out], [input(0, { replaces: true })])).toBeUndefined()
  })
})
