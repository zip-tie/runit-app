import { describe, expect, it } from 'vitest'
import { bundledServiceCatalog } from '@backend'
import { emptyProject, type ProjectFile } from '../project/projectFile'
import {
  addBoard,
  BOARD_NAME_MAX,
  boardNameError,
  boardProblems,
  connectedBoard,
  forgetBoard,
  freeBoardName,
  linkedBoardDevices,
  linkedBoardId,
  mainBoardId,
  remoteDeviceLabel,
} from './boards'

describe('boards', () => {
  it('validates board names and generates free names within BOARD_NAME_MAX', () => {
    const project: ProjectFile = {
      ...emptyProject('Main'),
      boardName: 'Rover',
      boards: [{ id: 2, name: 'Arm' }],
    }

    expect(boardNameError(project, '', 'main')).toBeDefined()
    expect(boardNameError(project, 'x'.repeat(BOARD_NAME_MAX + 1), 'main')).toBeDefined()
    expect(boardNameError(project, 'Łódź', 'main')).toBeDefined()
    expect(boardNameError(project, 'arm', 'main')).toBeDefined()
    expect(boardNameError(project, 'rover', 2)).toBeDefined()
    expect(boardNameError(project, 'Sensor', 2)).toBeUndefined()

    expect(freeBoardName(project, 'Rover', 2)).toBe('Rover-2')
    const longBase = 'A'.repeat(BOARD_NAME_MAX)
    const taken = freeBoardName({ ...project, boards: [{ id: 2, name: longBase }] }, longBase, 3)
    expect(taken.length).toBeLessThanOrEqual(BOARD_NAME_MAX)
    expect(taken.endsWith('-2')).toBe(true)
  })

  it('reports boardProblems, resolves connectedBoard, ids and concise labels', () => {
    const project: ProjectFile = {
      ...emptyProject('Main'),
      boardId: 1,
      boardName: 'Master',
      boards: [
        { id: 1, name: 'master' },
        { id: 2, name: 'Node' },
        { id: 2, name: 'Node' },
      ],
      devices: [{ id: 10, type: 'device_pca9685', name: 'Ghost', board: 99 }],
    }

    const probs = boardProblems(project, 1)
    expect(probs.length).toBeGreaterThanOrEqual(4)

    expect(connectedBoard(undefined, 'p1', ['p1'], () => project)).toEqual({ board: 'main' })
    expect(connectedBoard({ project: 'missing', name: 'X' }, 'p1', ['p1'], () => undefined)).toEqual({ board: 'main', missing: true })
    expect(connectedBoard({ project: 'p1', name: 'Main', board: 2 }, 'p1', ['p1'], () => project)).toEqual({ board: 2 })

    expect(mainBoardId({ ...emptyProject('M'), boardId: 5, boards: [{ id: 2, name: 'B' }] }, 2)).toBe(5)
    expect(linkedBoardId({ ...emptyProject('M'), boards: [{ id: 3, name: 'New' }] }, 'uart:1', { id: 0 }, 1)).toBe(3)

    expect(remoteDeviceLabel('Arm Servo', 'Arm')).toBe('Servo')
    expect(remoteDeviceLabel('Arm', 'Arm')).toBe('Arm')
  })

  it('skips case-insensitive collisions with boardName in addBoard()', () => {
    const project: ProjectFile = {
      ...emptyProject('Main'),
      boardName: 'board 1',
    }
    const added = addBoard(project, 1)
    expect(added.project.boards![0]!.name).toBe('Board 2')
  })

  it('leaves the devices a linked board has on a third board out of linkedBoardDevices()', () => {
    const catalog = bundledServiceCatalog()
    const type = [...catalog.devices.values()][0]!
    const row = { type_id: type.typeId, suspended: false }

    const devices = linkedBoardDevices(catalog, [], [
      { ...row, id: 20, remote: false },
      { ...row, id: 21, remote: true },
    ])

    expect(devices).toEqual([{ id: 20, type: type.id, name: `${type.label} 20` }])
  })

  it('clears dangling board references from links in forgetBoard()', () => {
    const project: ProjectFile = {
      ...emptyProject('Main'),
      boards: [{ id: 2, name: 'Slave' }, { id: 3, name: 'Other' }],
      links: [
        { kind: 'uart', wire: { uart: 1, tx: 17, rx: 18, baud: 115200 }, board: 2 },
        { kind: 'uart', wire: { uart: 2, tx: 4, rx: 5, baud: 115200 }, board: 3 },
      ],
      devices: [
        { id: 10, type: 'device_pca9685', name: 'Remote PWM', board: 2 },
        { id: 11, type: 'device_pca9685', name: 'Local PWM' },
      ],
      pinAliases: [
        { device: 10, pin: 0, name: 'RemotePin' },
        { device: 11, pin: 0, name: 'LocalPin' },
      ],
    }

    const after = forgetBoard(project, 2)
    expect(after.boards!.map((b) => b.id)).toEqual([3])
    expect(after.devices.map((d) => d.id)).toEqual([11])
    expect(after.pinAliases.map((a) => a.device)).toEqual([11])
    expect(after.links![0]!.board).toBeUndefined()
    expect(after.links![1]!.board).toBe(3)
  })
})
