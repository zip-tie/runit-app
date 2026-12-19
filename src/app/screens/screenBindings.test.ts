import { describe, expect, it } from 'vitest'
import { bindingLimits, defaultBindMode, formatSlotSeconds, sourceKey } from './screenBindings'

describe('screenBindings', () => {
  it('formats time and duration slots and handles negative and non-finite inputs', () => {
    expect(formatSlotSeconds(0, 'time')).toBe('00:00:00')
    expect(formatSlotSeconds(3661, 'time')).toBe('01:01:01')
    expect(formatSlotSeconds(90061, 'time')).toBe('01:01:01')
    expect(formatSlotSeconds(-1, 'time')).toBe('23:59:59')

    expect(formatSlotSeconds(0, 'duration')).toBe('0:00:00')
    expect(formatSlotSeconds(90061, 'duration')).toBe('25:01:01')
    expect(formatSlotSeconds(-65, 'duration')).toBe('-0:01:05')

    expect(formatSlotSeconds(Number.NaN, 'time')).toBe('--')
    expect(formatSlotSeconds(Number.POSITIVE_INFINITY, 'duration')).toBe('--')
  })

  it('selects default bind mode, generates unique source keys and exposes firmware binding limits', () => {
    expect(defaultBindMode('chart', 'value')).toBe('every')
    expect(defaultBindMode('bar', 'value')).toBe('latest')
    expect(defaultBindMode('chart', 'x')).toBe('latest')

    expect(sourceKey({ kind: 'variable', id: 'v1' })).toBe('v:v1:0')
    expect(sourceKey({ kind: 'variable', id: 'v1', idx: 2, main: true })).toBe('mv:v1:2')
    expect(sourceKey({ kind: 'output', block: 'b1', pin: 1 })).toBe('o:b1:1')
    expect(sourceKey({ kind: 'done', block: 'b1' })).toBe('d:b1')

    const limits = bindingLimits()
    expect(limits.binds).toBeGreaterThan(0)
    expect(limits.templates).toBeGreaterThan(0)
    expect(limits.slots).toBeGreaterThan(0)
    expect(limits.templateText).toBeGreaterThan(0)
  })
})
