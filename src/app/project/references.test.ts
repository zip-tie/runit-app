import { describe, expect, it } from 'vitest'
import { newBlock } from '@engine'
import { boardView, emptyPart, emptyProject } from './projectFile'
import type { BoardPart, ProjectFile, Step } from './projectFile'
import { freshId, mentions, moveNamed, namedIds } from './references'

const part = (change: Partial<BoardPart>): BoardPart => ({ ...emptyPart(), ...change })
const program = (...blocks: ReturnType<typeof newBlock>[]) => ({ variables: [], blocks })
const policy = (...actions: number[]): Step => ({ kind: 'device', device: 1, contract: 'POLICY', command: 'POLICY', args: { importance: 1, actions } })

describe('what a part names by its id', () => {
  it('is an action by a block and by every error policy, none (0) aside', () => {
    const naming = part({
      program: program(newBlock('a', 'action', { values: { action_id: 5 } })),
      devices: [{ id: 1, type: 'servo', name: 'Servo', defaults: [policy(6, 0, 0, 0)] }],
      boardDefaults: [{ device: 0, steps: [policy(0, 7, 0, 0)] }],
      actions: [{ id: 9, name: 'Act', steps: [policy(0, 0, 8, 0)] }],
    })
    expect([...namedIds(naming, 'action')].sort()).toEqual([5, 6, 7, 8])
    const moved = moveNamed(naming, 'action', (id) => (id === 6 ? 60 : id))
    expect(moved.devices[0]!.defaults).toEqual([policy(60, 0, 0, 0)])
    expect(moved.actions[0]!.id).toBe(9)
  })

  it.each([['screen', 'show_screen', 'screen'], ['mqtt_channel', 'mqtt_send', 'channel'], ['ble_channel', 'ble_recv', 'channel'], ['device', 'on_event', 'source']] as const)('is a %s by a block %s', (named, type, field) => {
    const naming = part({ program: program(newBlock('b', type, { values: { [field]: 12 } })) })
    expect([...namedIds(naming, named)]).toEqual([12])
    expect(moveNamed(naming, named, () => 13).program.blocks[0]!.values).toEqual({ [field]: 13 })
  })

  it('is an element of a screen by a block that shows or hides it, and no screen', () => {
    const naming = part({ program: program(newBlock('b', 'show_screen', { variant: 'element_on', values: { element: 12, screen: 3 } })) })
    expect([[...namedIds(naming, 'screen_element')], [...namedIds(naming, 'screen')]]).toEqual([[12], []])
  })

  it('is no device by a block that waits for the events of any', () => {
    expect(namedIds(part({ program: program(newBlock('b', 'on_event', { values: { source: 65535 } })) }), 'device').size).toBe(0)
  })

  it("is only this board's devices, whatever the parts of the others name", () => {
    const other = part({ pinAliases: [{ device: 7, pin: 1, name: 'LED' }] })
    const project: ProjectFile = { ...emptyProject(), boards: [{ id: 1, name: 'One', part: emptyPart() }, { id: 2, name: 'Two', part: other }] }
    expect(namedIds(boardView(project, 1), 'device').size).toBe(0)
    expect([...namedIds(boardView(project, 2), 'device')]).toEqual([7])
  })
})

describe('the id of a new thing', () => {
  it.each([
    ['the lowest free one', [1], [], 2],
    ['not one something still names', [1], [2, 3], 4],
    ['the lowest named one when no other is left', [1, 4], [2, 3], 2],
    ['none when all are taken', [1, 2, 3, 4], [], undefined],
  ])('is %s', (_what, taken, named, id) => {
    expect(freshId(1, 4, new Set(taken), new Set(named))).toBe(id)
  })
})

describe('what names a variable or a block', () => {
  const screens = (id: string, board?: number) => ({
    objects: [
      { id: 1, kind: 'screen' as const, name: 'Main' },
      { id: 2, kind: 'bar' as const, name: 'Bar', parent: 1, bindings: { value: { source: { kind: 'variable' as const, id, ...(board ? { board } : {}) } } } },
    ],
  })
  const project: ProjectFile = {
    ...emptyProject(),
    boards: [
      { id: 1, name: 'One', part: part({ program: program(newBlock('expr1', 'expr', { inputs: [{ kind: 'variable', path: { root: 'var1', steps: [] } }] })), screens: screens('var2') }) },
      { id: 2, name: 'Two', part: part({ screens: screens('var3', 1) }) },
    ],
  }

  it('is a block, a screen of the board, and a screen of another one', () => {
    const named = mentions(boardView(project, 1))
    expect(['var1', 'var2', 'var3', 'var4', 'var'].filter(named)).toEqual(['var1', 'var2', 'var3'])
  })
})
