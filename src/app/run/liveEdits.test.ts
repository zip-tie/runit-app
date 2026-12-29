import { describe, expect, it } from 'vitest'
import type { CompileResult, LoadFrame, Project } from '@engine'
import { followEdits } from './liveEdits'
import type { LiveEditSteps, OnBoard } from './liveEdits'

const project = (): Project => ({ variables: [], blocks: [] })
const result = {} as CompileResult
const frame: LoadFrame = { op: 1, payload: new Uint8Array() }

/** A board with `first` on it, and a project edited to `wanted`; every change is one frame. */
const bench = (over: Partial<LiveEditSteps> = {}) => {
  const first: OnBoard = { program: project(), result }
  const state = { board: first as OnBoard | undefined, wanted: project(), sent: 0, changes: [] as Project[] }
  const steps: LiveEditSteps = {
    following: () => true,
    board: () => state.board,
    wanted: () => state.wanted,
    change: (_, to) => {
      state.changes.push(to)
      return { result, frames: [frame] }
    },
    send: () => Promise.resolve((state.sent += 1)),
    adopt: (now) => { state.board = now },
    ...over,
  }
  return { first, state, steps }
}

describe('followEdits', () => {
  it('makes the board follow the edit, and has nothing to do once it is the same', async () => {
    const { state, steps } = bench()
    expect(await followEdits(steps)).toBe(true)
    expect(state.board?.program).toBe(state.wanted)
    expect(await followEdits(steps)).toBe(true)
    expect(state.sent).toBe(1)
  })

  it('takes what was edited meanwhile with the next change, the last edit only', async () => {
    const [second, third] = [project(), project()]
    const b = bench({
      send: () => {
        b.state.sent += 1
        if (b.state.sent === 1) {
          b.state.wanted = second
          b.state.wanted = third
        }
        return Promise.resolve()
      },
    })
    const firstEdit = b.state.wanted
    expect(await followEdits(b.steps)).toBe(true)
    expect(b.state.changes).toEqual([firstEdit, third])
    expect(b.state.changes[1]).toBe(third)
    expect(b.state.board?.program).toBe(third)
  })

  it('gives up on an edit that needs a load, and on a board whose program is not known', async () => {
    const needsLoad = bench({ change: () => undefined })
    expect(await followEdits(needsLoad.steps)).toBe(false)
    expect(needsLoad.state.board).toBe(needsLoad.first)
    const unknown = bench({ board: () => undefined })
    expect(await followEdits(unknown.steps)).toBe(false)
    expect(unknown.state.sent).toBe(0)
  })

  it('sends and says nothing more of a program that was replaced meanwhile', async () => {
    const b = bench({
      change: () => ({ result, frames: [frame, frame] }),
      send: () => {
        b.state.sent += 1
        b.state.board = undefined
        return Promise.resolve()
      },
    })
    expect(await followEdits(b.steps)).toBe(false)
    expect(b.state.sent).toBe(1)
    expect(b.state.board).toBeUndefined()
  })

  it('finishes the change under way when it is no longer to follow', async () => {
    let on = true
    const b = bench({ following: () => on, send: () => Promise.resolve((on = false)) })
    expect(await followEdits(b.steps)).toBe(true)
    expect(b.state.board?.program).toBe(b.state.wanted)
  })

  it('passes on what the board refused, and keeps the program it knew', async () => {
    const b = bench({ send: () => Promise.reject(new Error('refused')) })
    await expect(followEdits(b.steps)).rejects.toThrow('refused')
    expect(b.state.board).toBe(b.first)
  })
})
