import { describe, expect, it, vi } from 'vitest'
import { boardKey, BoardTwins, withBoards } from './boardTwins'
import type { TwinAsk } from './boardTwins'
import type { TwinValues } from './twin'

const ask = (id: string): TwinAsk => ({ sources: [{ kind: 'variable', id }], trails: new Map() })
const values = (text: string): TwinValues => ({ value: (key) => (key === 'variable:v1' ? text : undefined) as never, history: (key) => (key === 'variable:v1' ? [text] : []) as never })

describe('the values of other boards on a twin', () => {
  it('are asked of each board by the view on screen, until it asks no more', () => {
    const twins = new BoardTwins()
    const heard = vi.fn()
    const off = twins.onAsk(heard)
    const requests = new Map([[2, ask('v1')], [3, ask('v2')]])
    twins.ask(1, requests)
    twins.ask(1, requests)
    expect([twins.asked(2), twins.asked(3), twins.asked(1)]).toEqual([ask('v1'), ask('v2'), undefined])
    expect(heard).toHaveBeenCalledTimes(1)
    twins.ask(1, undefined)
    expect(twins.asked(2)).toBeUndefined()
    off()
    twins.ask(1, requests)
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('are shown by board, a new store only when they changed', () => {
    const twins = new BoardTwins()
    const heard = vi.fn()
    twins.onShown(heard)
    const two = values('two')
    twins.show(2, two)
    const first = twins.shown()
    twins.show(2, two)
    twins.show(3, undefined)
    expect(twins.shown()).toBe(first)
    expect(heard).toHaveBeenCalledTimes(1)
    twins.show(2, undefined)
    expect(twins.shown().size).toBe(0)
  })

  it('are read under the key of their board beside the own ones', () => {
    const all = withBoards(values('own'), new Map([[2, values('two')], [12, values('twelve')]]))!
    expect([all.value('variable:v1'), all.value(`${boardKey(2)}variable:v1`), all.value(`${boardKey(12)}variable:v1`), all.value(`${boardKey(3)}variable:v1`)])
      .toEqual(['own', 'two', 'twelve', undefined])
    expect([all.history('variable:v1'), all.history(`${boardKey(2)}variable:v1`), all.history(`${boardKey(3)}variable:v1`)]).toEqual([['own'], ['two'], []])
  })

  it('leave the own ones as they are when no board shows any', () => {
    const own = values('own')
    expect(withBoards(own, new Map())).toBe(own)
    expect(withBoards(undefined, new Map([[2, values('two')]]))!.value('variable:v1')).toBeUndefined()
  })
})
