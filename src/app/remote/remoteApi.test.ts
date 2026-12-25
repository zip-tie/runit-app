import { describe, expect, it } from 'vitest'
import type { Project, VariableWrite } from '@engine'
import { accept, findRemote, given, placeOf, remoteById, remoteVariables, snapped, stepOf, typed, valueAt, WRITE_TRIES, WriteQueue } from './remoteApi'

const PROGRAM: Project = {
  blocks: [],
  variables: [
    { kind: 'folder', id: 'f', name: 'motor', children: [
      { kind: 'value', id: 'speed', name: 'speed', type: 'i32', count: 1 },
      { kind: 'value', id: 'gains', name: 'gains', type: 'f32', count: 3 },
    ] },
    { kind: 'value', id: 'on', name: 'on', type: 'bool', count: 1 },
    { kind: 'value', id: 'text', name: 'text', type: 'str', count: 4 },
    { kind: 'value', id: 'fixed', name: 'fixed', type: 'u8', count: 1, writable: false },
    { kind: 'value', id: 'guarded', name: 'guarded', type: 'u8', count: 1, protected: true },
  ],
}
const take = (name: string, value: unknown) => accept(findRemote(PROGRAM, name)!, value)

describe('the variables by name', () => {
  it('lists every value by its path, with whether it can be written', () => {
    expect(remoteVariables(PROGRAM).map((v) => [v.name, v.writable])).toEqual([['motor.speed', true], ['motor.gains', true], ['on', true], ['text', true], ['fixed', false], ['guarded', false]])
  })

  it('finds an element of an array, not one past its end nor a folder', () => {
    expect(findRemote(PROGRAM, 'motor.gains[2]')).toMatchObject({ id: 'gains', element: 2, count: 1 })
    expect(['motor.gains[3]', 'motor', 'text[0]', 'nothing'].map((name) => findRemote(PROGRAM, name))).toEqual([undefined, undefined, undefined, undefined])
    expect(remoteById(PROGRAM, 'gains', 1)?.name).toBe('motor.gains[1]')
    expect(remoteById(PROGRAM, 'f')).toBeUndefined()
  })
})

describe('a value for a variable', () => {
  it('is taken as its type has it', () => {
    expect(take('motor.speed', -5)).toEqual({ ok: true, write: { variable: 'speed', value: -5 } })
    expect(take('motor.gains[1]', 0.5)).toEqual({ ok: true, write: { variable: 'gains', value: 0.5, element: 1 } })
    expect(take('motor.gains', [1, 2])).toEqual({ ok: true, write: { variable: 'gains', value: [1, 2] } })
    expect(take('text', 'ab')).toEqual({ ok: true, write: { variable: 'text', value: Uint8Array.of(97, 98, 0, 0) } })
  })

  it('is refused with why when it does not fit', () => {
    const refused = [take('motor.speed', 1.5), take('motor.speed', '5'), take('on', 1), take('text', 'abcde'), take('motor.gains', [1, 2, 3, 4]), take('fixed', 1), take('guarded', 1), take('motor.gains[0]', NaN)]
    expect(refused.every((r) => !r.ok)).toBe(true)
    expect(take('fixed', 1)).toEqual({ ok: false, error: 'fixed is read only.' })
  })

  it('is what the user means by what they type', () => {
    expect([typed('f32', ' 1,5 '), typed('i32', '-3'), typed('bool', 'On'), typed('bool', '0'), typed('str', ' 5 ')]).toEqual([1.5, -3, true, false, ' 5 '])
    const refused = [['motor.speed', 'fast'], ['motor.speed', ''], ['on', 'maybe']].map(([name, text]) => take(name!, typed(findRemote(PROGRAM, name!)!.type, text!)))
    expect(refused.map((r) => r.ok)).toEqual([false, false, false])
  })

  it('comes back as JSON has it', () => {
    expect(given({}, Uint8Array.of(97, 0, 98))).toBe('a')
    expect(given({ element: 1 }, [1, 2])).toBe(2)
    expect(given({}, undefined)).toBeUndefined()
  })

  it('goes from a place to a value and back', () => {
    const range = { from: -100, to: 100 }
    expect([valueAt('i32', 0.75, range), valueAt('u8', 0, range), valueAt('bool', 1, range), valueAt('f32', 0.5, { from: 1, to: 0 })]).toEqual([50, 0, true, 0.5])
    expect([placeOf(50, range), placeOf(500, range), placeOf(true, range), placeOf('x', range), placeOf(1, { from: 1, to: 1 })]).toEqual([0.75, 1, 1, undefined, undefined])
  })
})

describe('the steps of a control', () => {
  it('are as its range asks for, or its own', () => {
    const steps = [[0, 100], [-100, 100], [0, 1], [1, 0], [0, 255], [0, 0]].map(([from, to]) => stepOf('f32', { from: from!, to: to! }))
    expect(steps).toEqual([1, 1, 0.01, 0.01, 1, undefined])
    expect([stepOf('i32', { from: 0, to: 5000 }), stepOf('f32', { from: 0, to: 100, step: 0.5 }), stepOf('bool', { from: 0, to: 1 })]).toEqual([1, 0.5, undefined])
  })

  it('leave the ends and the rest reachable', () => {
    const range = { from: -100, to: 100 }
    expect([0.837525, 0.83, 0, 1, 0.5].map((place) => Math.round(valueAt('f32', snapped(place, range, 5, 0.5), range) as number))).toEqual([70, 65, -100, 100, 0])
    expect([0.9, 0.99, 0.5].map((place) => Math.round(255 * snapped(place, { from: 0, to: 255 }, 100, 0.5) * 10) / 10)).toEqual([200, 255, 127.5])
  })
})

describe('the write queue', () => {
  const set = (variable: string, value: number): VariableWrite => ({ variable, value })
  const queue = (answers: (() => Promise<void>)[] = []) => {
    const sent: (readonly VariableWrite[])[] = []
    return { sent, writes: new WriteQueue((batch) => { sent.push(batch); return (answers.shift() ?? (() => Promise.resolve()))() }, () => Promise.resolve()) }
  }

  it('sends the newest of what came while a batch was under way', async () => {
    const { sent, writes } = queue()
    await Promise.all([writes.write([set('a', 1)]), writes.write([set('a', 2)]), writes.write([set('a', 3), set('b', 1)])])
    expect(sent).toEqual([[set('a', 1)], [set('a', 3), set('b', 1)]])
  })

  it('tries a failed batch again, without what a newer value replaced', async () => {
    const { sent, writes } = queue([() => Promise.reject(new Error('full'))])
    const first = writes.write([set('a', 1), set('b', 1)])
    const second = writes.write([set('a', 2)])
    await Promise.all([first, second])
    expect(sent).toEqual([[set('a', 1), set('b', 1)], [set('b', 1)], [set('a', 2)]])
  })

  it('gives up with the reason, and goes on with the next', async () => {
    const no = () => Promise.reject(new Error('refused'))
    const { sent, writes } = queue(Array.from({ length: WRITE_TRIES }, () => no))
    await expect(writes.write([set('a', 1)])).rejects.toThrow('refused')
    await writes.write([set('a', 2)])
    expect(sent).toHaveLength(WRITE_TRIES + 1)
  })
})
