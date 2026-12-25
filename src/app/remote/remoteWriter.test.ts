import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VariableWrite } from '@engine'
import { RemoteWriter } from './remoteWriter'

const set = (variable: string, value: number, element?: number): VariableWrite => ({ variable, value, ...(element === undefined ? {} : { element }) })
const writing = () => {
  const sent: VariableWrite[] = []
  return { sent, writer: new RemoteWriter({ write: async (writes) => { sent.push(...writes) } }) }
}

describe('a held write', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('goes to its rest when nobody writes it again in time', () => {
    const { sent, writer } = writing()
    void writer.write([set('speed', 5)], { ms: 300, rest: [set('speed', 1)] })
    vi.advanceTimersByTime(200)
    void writer.write([set('speed', 6)], { ms: 300, rest: [set('speed', 0)] })
    vi.advanceTimersByTime(299)
    expect(sent.map((w) => w.value)).toEqual([5, 6])
    vi.advanceTimersByTime(1)
    expect(sent.map((w) => w.value)).toEqual([5, 6, 0])
  })

  it('stays as anyone wrote it after that: the panel, or a client that does not hold', () => {
    const { sent, writer } = writing()
    void writer.write([set('gains', 1, 0), set('gains', 1, 1)], { ms: 300, rest: [set('gains', 0, 0), set('gains', 0, 1)] })
    void writer.write([set('gains', 2, 0)])
    vi.advanceTimersByTime(300)
    expect(sent.slice(3)).toEqual([set('gains', 0, 1)])
    void writer.write([set('gains', 3, 1)], { ms: 300, rest: [set('gains', 0, 1)] })
    void writer.write([set('gains', 9)])
    vi.advanceTimersByTime(300)
    expect(sent.at(-1)).toEqual(set('gains', 9))
  })

  it('is let go at once when who holds it is gone, and that of others is not', () => {
    const { sent, writer } = writing()
    void writer.write([set('a', 1)], { ms: 300, rest: [set('a', 0)], owner: 'one' })
    void writer.write([set('b', 1)], { ms: 300, rest: [set('b', 0)], owner: 'two' })
    writer.letGo('one')
    expect(sent.slice(2)).toEqual([set('a', 0)])
    writer.clear()
    vi.advanceTimersByTime(300)
    expect(sent).toHaveLength(3)
  })
})
