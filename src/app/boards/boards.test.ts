import { describe, expect, it } from 'vitest'
import { bundledServiceCatalog } from '@backend'
import { bundledBoard } from '../devices/boardDescriptor'
import { boardView, emptyPart, emptyProject } from '../project/projectFile'
import type { BoardLink, BoardPart, ProjectBoard, ProjectDevice, ProjectFile, Step } from '../project/projectFile'
import {
  addBoard,
  BOARD_NAME_MAX,
  boardFound,
  boardNameError,
  boardProblems,
  elsewhere,
  forgetBoard,
  freeBoardName,
  idStep,
  isKnownRemoteDevice,
  linkedBoardDevices,
  partOf,
  projectOfTag,
  rememberBoard,
  remoteBoardGroups,
  remoteDeviceLabel,
  withBoardAliases,
  withLinkEnd,
} from './boards'

const catalog = bundledServiceCatalog()
const pcb = bundledBoard()
const GPIO = 'pca9685'
const PROJECT = 'p1'

const board = (id: number, name: string, more: Partial<Omit<ProjectBoard, 'id' | 'name'>> = {}): ProjectBoard => ({ id, name, part: emptyPart(), ...more })
const project = (boards: readonly ProjectBoard[], links: readonly BoardLink[] = []): ProjectFile => ({ ...emptyProject('Rover'), boards, links })
const uart = (from: number, to?: number, controller = 1): BoardLink => ({ kind: 'uart', wire: { uart: controller, tx: 17, rx: 18, baud: 115200 }, from, ...(to !== undefined ? { to } : {}) })
const ble = (addr: string) => ({ addr, addrType: 0 })
const A = 'AA:00:00:00:00:01'
const B = 'AA:00:00:00:00:02'
/** A start command on device `device`: what makes a part use it. */
const step = (device: number): Step => ({ kind: 'device', device, contract: 'IO', command: 'LEVEL', args: { pin: 0, level: 1 } })
const using = (part: BoardPart, device: number): BoardPart => ({ ...part, actions: [{ id: 1, name: 'Act', steps: [step(device)] }] })
const met = [{ id: 5, type: GPIO, name: 'PWM' }]

describe('board names', () => {
  const rover = project([board(1, 'Rover'), board(2, 'Arm')])

  it.each([['empty', ''], ['too long', 'x'.repeat(BOARD_NAME_MAX + 1)], ['not ASCII', 'Łódź'], ["another board's, case apart", 'arm']])('refuses a name that is %s', (_what, name) => {
    expect(boardNameError(rover, name, 1)).toBeDefined()
  })

  it('lets a board keep its own', () => {
    expect(boardNameError(rover, 'arm', 2)).toBeUndefined()
  })

  it('finds a free one that still fits on the board', () => {
    expect(freeBoardName(rover, 'Rover', 2)).toBe('Rover-2')
    const long = 'A'.repeat(BOARD_NAME_MAX)
    const free = freeBoardName(project([board(1, long)]), long)
    expect(free).toHaveLength(BOARD_NAME_MAX)
    expect(free.endsWith('-2')).toBe(true)
  })

  it("are not repeated on an alias in its own board's section", () => {
    expect(remoteDeviceLabel('Arm Servo', 'Arm')).toBe('Servo')
    expect(remoteDeviceLabel('Arm', 'Arm')).toBe('Arm')
  })
})

describe('which board of the project the app has found', () => {
  const two = project([board(1, 'One', { ble: ble(A) }), board(2, 'Two', { ble: ble(B) })])
  const idOf = (p: ProjectFile, ...args: Parameters<typeof boardFound> extends [ProjectFile, ...infer R] ? R : never) => boardFound(p, ...args)?.id

  it('is the one its tag names, whatever id it says', () => {
    expect(idOf(two, PROJECT, { id: 1, tag: { project: PROJECT, board: 2 } }, { shown: 1 })).toBe(2)
  })

  it("is not told by another project's tag", () => {
    expect(idOf(two, PROJECT, { id: 1, tag: { project: 'other', board: 2 } }, { shown: 2 })).toBe(1)
  })

  it('is the one with its BLE address before the one with its id', () => {
    expect(idOf(two, PROJECT, { id: 1, address: B }, { shown: 1 })).toBe(2)
  })

  it('is not the one with its id when that is known by another address', () => {
    const p = project([board(1, 'One', { ble: ble(A) }), board(2, 'Two')])
    expect(idOf(p, PROJECT, { id: 1, address: B }, { shown: 1 })).toBe(2)
  })

  it('on a link is the one the link names, else the first never met that is on no link', () => {
    const boards = [board(1, 'One', { knownDevices: met }), board(2, 'Two', { knownDevices: met }), board(3, 'Three'), board(4, 'Four')]
    expect(idOf(project(boards, [uart(1, 2)]), PROJECT, { id: 9 }, { key: '1/uart:1' })).toBe(2)
    expect(idOf(project(boards, [uart(1), uart(3, 2, 2)]), PROJECT, { id: 9 }, { key: '1/uart:1' })).toBe(4)
  })

  it('on a link may be none of the project, at the connection of the app never', () => {
    const p = project([board(1, 'One', { knownDevices: met })], [uart(1)])
    expect(boardFound(p, PROJECT, { id: 9 }, { key: '1/uart:1' }, new Set([1]))).toBeUndefined()
    expect(idOf(p, PROJECT, { id: 9 }, { shown: 1 })).toBe(1)
  })

  it('is no board the app reaches some other way', () => {
    expect(idOf(two, PROJECT, { id: 1 }, { key: '1/uart:1' }, new Set([1]))).toBeUndefined()
  })
})

describe('the id of a board', () => {
  const p = project([board(1, 'One', { knownDevices: met }), board(2, 'Two')])

  it('stays when it is the one the project has', () => {
    expect(idStep(p, PROJECT, p.boards[0]!, { id: 1 })).toEqual({ kind: 'kept' })
  })

  it('is taken by the project for a board never met, when it is free', () => {
    expect(idStep(p, PROJECT, p.boards[1]!, { id: 7 })).toEqual({ kind: 'taken', to: 7 })
    expect(idStep(p, PROJECT, p.boards[1]!, { id: 1 })).toEqual({ kind: 'given', id: 2 })
    expect(idStep(p, PROJECT, p.boards[1]!, { id: 0 })).toEqual({ kind: 'given', id: 2 })
  })

  it("is the project's for a board met before, or written with this project", () => {
    expect(idStep(p, PROJECT, p.boards[0]!, { id: 7 })).toEqual({ kind: 'given', id: 1 })
    expect(idStep(p, PROJECT, p.boards[1]!, { id: 7, tag: { project: PROJECT, board: 2 } })).toEqual({ kind: 'given', id: 2 })
  })

  it('is another one, free, when a linked board that cannot be reached says the same', () => {
    expect(idStep(p, PROJECT, p.boards[0]!, { id: 1 }, true)).toEqual({ kind: 'given', id: 3 })
  })
})

describe('the project of a board', () => {
  const open = { current: PROJECT, settled: undefined, changed: false, has: (id: string) => id === 'p2' }

  it.each([
    ['is the open one for a board with no tag', undefined, {}, 'stay'],
    ['is the open one', { project: PROJECT }, {}, 'stay'],
    ['is another one of the list: it opens', { project: 'p2' }, {}, 'open'],
    ['is another one while the open one was changed', { project: 'p2' }, { changed: true }, 'ask'],
    ['is one this app does not have', { project: 'p3' }, {}, 'ask'],
    ['was opened or turned down before: a link that comes back changes nothing', { project: 'p2' }, { settled: 'p2' }, 'stay'],
    ['is another one than the board before it had', { project: 'p2' }, { settled: 'p4' }, 'open'],
  ])('%s', (_what, tag, change, expected) => {
    expect(projectOfTag(tag, { ...open, ...change })).toBe(expected)
  })
})

describe('the boards of a project', () => {
  it('get a free id, a free name and a profile when they are added', () => {
    // Board 2 was forgotten, a device of its and a value of board 4 are still used here.
    const used: BoardPart = {
      ...emptyPart(),
      devices: [{ id: 40, type: GPIO, name: 'PWM', board: 2, remoteId: 5 }],
      screens: { objects: [{ id: 1, kind: 'screen', name: 'Main' }, { id: 2, kind: 'bar', name: 'Bar', parent: 1, bindings: { value: { source: { kind: 'variable', id: 'var1', board: 4 } } } }] },
    }
    expect(addBoard(project([board(1, 'One', { part: used }), board(3, 'Three')])).boards.map((b) => b.id)).toEqual([1, 3, 5])
    const added = addBoard(project([board(1, 'board 2'), board(3, 'Three')]))
    expect(added.boards[2]).toMatchObject({ id: 2, name: 'Board 3' })
    expect(added.boards[2]!.part.profile).toBeDefined()
  })

  it('leave with the links they make, and the links to them have no known end', () => {
    const after = forgetBoard(project([board(1, 'One'), board(2, 'Two'), board(3, 'Three')], [uart(1, 2), uart(2, 3), uart(3, 1)]), 2)
    expect(after.boards.map((b) => b.id)).toEqual([1, 3])
    expect(after.links).toEqual([uart(1), uart(3, 1)])
  })

  it('are at least one', () => {
    const p = project([board(1, 'One')])
    expect(forgetBoard(p, 1)).toBe(p)
  })

  it('are on one link of a board at a time', () => {
    const p = project([board(1, 'One'), board(2, 'Two')], [uart(1, 2), uart(1, undefined, 2)])
    expect(withLinkEnd(p, '1/uart:2', 2).links).toEqual([uart(1), uart(1, 2, 2)])
    expect(withLinkEnd(p, '1/uart:2', 1)).toBe(p)
  })

  it("take the name a board says the first time, never in place of the user's", () => {
    const p = project([board(1, 'Board 1'), board(2, 'Arm'), board(3, 'Pump')])
    expect(rememberBoard(p, 1, { name: 'pump' }).boards[0]!.name).toBe('pump-2')
    expect(rememberBoard(p, 2, { name: 'runit' })).toBe(p)
    expect(rememberBoard(rememberBoard(p, 1, { knownDevices: met }), 1, { name: 'late' }).boards[0]!.name).toBe('Board 1')
  })

  it('take the part a board brings only while their own is empty', () => {
    const part = using(emptyPart(), 1)
    const p = project([board(1, 'One'), board(2, 'Two', { part: using(emptyPart(), 2) })])
    expect(rememberBoard(p, 1, { part }).boards[0]!.part).toBe(part)
    expect(rememberBoard(p, 2, { part })).toBe(p)
  })

  it('bring their part to another project without the aliases', () => {
    const devices: ProjectDevice[] = [{ id: 30, type: GPIO, name: 'Own' }, { id: 31, type: GPIO, name: 'Alias', board: 2, remoteId: 5 }]
    const p = project([board(1, 'One', { part: { ...emptyPart(), devices, pinAliases: [{ device: 30, pin: 0, name: 'a' }, { device: 31, pin: 0, name: 'b' }] } })])
    expect(partOf(p, 1)?.devices.map((d) => d.id)).toEqual([30])
    expect(partOf(p, 1)?.pinAliases.map((a) => a.device)).toEqual([30])
    expect(partOf(p, 2)).toBeUndefined()
  })
})

describe('boards that do not meet', () => {
  it('are both linked, and not with each other', () => {
    const links = [uart(1, 2), uart(3, 2)]
    expect(elsewhere(links, 1, 3)).toBe(true)
    expect(elsewhere(links, 2, 1)).toBe(false)
    expect(elsewhere(links, 2, 3)).toBe(false)
  })

  it('are not those that may still be linked: on no link, or on one whose end is not known', () => {
    expect(elsewhere([uart(1, 2)], 1, 3)).toBe(false)
    expect(elsewhere([uart(1, 2), uart(3)], 1, 3)).toBe(false)
  })
})

describe('the aliases of the devices of other boards', () => {
  const one = board(1, 'One', { knownDevices: met })
  const two = board(2, 'Two', { knownDevices: met })
  const three = board(3, 'Three', { knownDevices: met })
  const aliases = (p: ProjectFile, id: number, part = boardView(p, id) as BoardPart) => withBoardAliases(part, boardView(p, id), catalog, pcb)

  it('are on both ends of a link, whichever makes it', () => {
    const p = project([one, two], [uart(1, 2)])
    expect(aliases(p, 1).devices).toMatchObject([{ type: GPIO, name: 'Two PWM', board: 2, remoteId: 5 }])
    expect(aliases(p, 2).devices).toMatchObject([{ type: GPIO, name: 'One PWM', board: 1, remoteId: 5 }])
  })

  it('are made for a board on no link yet, not for one linked elsewhere', () => {
    expect(aliases(project([one, two]), 1).devices.map((d) => d.board)).toEqual([2])
    expect(aliases(project([one, two, three], [uart(1, 2), uart(2, 3)]), 1).devices.map((d) => d.board)).toEqual([2])
  })

  it('change nothing the second time', () => {
    const p = project([one, two], [uart(1, 2)])
    const part = aliases(p, 1)
    expect(aliases(p, 1, part)).toBe(part)
  })

  it.each([
    ['gone from the project', project([one])],
    ['linked elsewhere only', project([one, two, three], [uart(1, 3), uart(3, 2)])],
  ])('of a board %s go, but for the ones the part uses', (_what, after) => {
    const part = aliases(project([one, two]), 1)
    const { id } = part.devices[0]!
    const named = { ...part, pinAliases: [{ device: id, pin: 0, name: 'LED' }] }
    const left = aliases(after, 1, named)
    expect(left.devices.some((d) => d.board === 2)).toBe(false)
    expect(left.pinAliases).toEqual([])
    expect(aliases(after, 1, using(named, id)).devices.some((d) => d.id === id)).toBe(true)
  })

  it('come back by themselves only from a board this one may meet', () => {
    const alias = { id: 40, board: 2, remoteId: 5 }
    expect(isKnownRemoteDevice(boardView(project([one, two]), 1), alias)).toBe(true)
    expect(isKnownRemoteDevice(boardView(project([one, two, three], [uart(1, 3), uart(3, 2)]), 1), alias)).toBe(false)
  })

  it('are listed by board: the ones it may meet, and any other it still has an alias of', () => {
    const view = boardView(project([one, two, three, board(4, 'Four')], [uart(1, 2), uart(2, 3), uart(4, 3)]), 1)
    const groups = remoteBoardGroups(view, [{ board: 3 }, { board: 9 }, {}])
    expect(groups.map((g) => [g.id, g.devices.length])).toEqual([[2, 0], [3, 1], [9, 1]])
  })

  it('are never of a device the other board has on a third one', () => {
    const type = [...catalog.devices.values()][0]!
    const row = { type_id: type.typeId, suspended: false }
    const devices = linkedBoardDevices(catalog, [], [{ ...row, id: 20, remote: false }, { ...row, id: 21, remote: true }])
    expect(devices).toEqual([{ id: 20, type: type.id, name: `${type.label} 20` }])
  })
})

describe('what is wrong with the boards', () => {
  const alias: ProjectDevice = { id: 40, type: GPIO, name: 'Two PWM', board: 2, remoteId: 5 }
  const withAlias = (part: BoardPart): BoardPart => ({ ...part, devices: [alias] })
  const problems = (p: ProjectFile, id = 1) => boardProblems(boardView(p, id), catalog)

  it('is nothing for two linked boards', () => {
    expect(problems(project([board(1, 'One', { part: using(withAlias(emptyPart()), 40) }), board(2, 'Two')], [uart(1, 2)]))).toEqual([])
  })

  it('is a name two boards have', () => {
    expect(problems(project([board(1, 'Pump'), board(2, 'pump')]))).toHaveLength(1)
  })

  it('is a second link between the same two boards, on both of them, whichever end makes it', () => {
    const p = project([board(1, 'One'), board(2, 'Two')], [uart(1, 2), uart(2, 1)])
    expect(problems(p, 1)).toHaveLength(1)
    expect(problems(p, 2)).toHaveLength(1)
  })

  it('is a used alias of a board that is gone or not linked with this one', () => {
    const part = withAlias(emptyPart())
    const elsewhereLinks = [uart(1, 3), uart(3, 2)]
    const boards = (own: BoardPart) => [board(1, 'One', { part: own }), board(2, 'Two'), board(3, 'Three')]
    expect(problems(project([board(1, 'One', { part: using(part, 40) })]))).toHaveLength(1)
    expect(problems(project(boards(using(part, 40)), elsewhereLinks))).toHaveLength(1)
    expect(problems(project(boards(part), elsewhereLinks))).toEqual([])
  })
})
