import { describe, expect, it } from 'vitest'
import { emptyPart, emptyProject } from './projectFile'
import type { BoardPart, ProjectFile } from './projectFile'
import { editPart, editWhole, isChanged, openHistory, projectOf, redoWhole, renumber, reportPart, reportWhole, startProject, undoPart, undoWhole } from './projectHistory'

const PWM = 'device_pca9685'
const withDevice = (id: number, board?: number) => (part: BoardPart): BoardPart =>
  ({ ...part, devices: [...part.devices, { id, type: PWM, name: `PWM ${id}`, ...(board !== undefined ? { board } : {}) }] })
const two = (): ProjectFile => ({ ...emptyProject('Two'), boards: [{ id: 1, name: 'A', part: emptyPart() }, { id: 2, name: 'B', part: emptyPart() }] })
const devices = (project: ProjectFile, id: number) => project.boards.find((b) => b.id === id)?.part.devices.map((d) => d.id)
const rename = (name: string) => (p: ProjectFile): ProjectFile => ({ ...p, name })
const without = (id: number) => (p: ProjectFile): ProjectFile => ({ ...p, boards: p.boards.filter((b) => b.id !== id) })

describe('projectHistory', () => {
  it('takes back one board at a time', () => {
    let h = startProject(two())
    h = editPart(h, 1, withDevice(10))
    h = editPart(h, 2, withDevice(20))
    h = undoPart(h, 1)
    expect(devices(projectOf(h), 1)).toEqual([])
    expect(devices(projectOf(h), 2)).toEqual([20])
    expect(h.parts.get(2)!.history.past).toHaveLength(1)
    expect(h.whole.history.past).toHaveLength(0)
  })

  it('knows whether the user changed anything, on any board, since the project was opened', () => {
    const h = startProject(two())
    expect(isChanged(h)).toBe(false)
    expect(isChanged(reportPart(h, 1, withDevice(10)))).toBe(false)
    expect(isChanged(editPart(h, 2, withDevice(20)))).toBe(true)
    expect(isChanged(undoPart(editPart(h, 2, withDevice(20)), 2))).toBe(false)
  })

  it('leaves the parts as they are when the whole goes back and forth', () => {
    let h = startProject(two())
    h = editWhole(h, rename('Named'))
    h = editPart(h, 1, withDevice(10))
    h = undoWhole(h)
    expect(projectOf(h).name).toBe('Two')
    expect(devices(projectOf(h), 1)).toEqual([10])
    expect(h.parts.get(1)!.history.past).toHaveLength(1)
    h = redoWhole(editPart(h, 2, withDevice(20)))
    expect(projectOf(h).name).toBe('Named')
    expect([devices(projectOf(h), 1), devices(projectOf(h), 2)]).toEqual([[10], [20]])
  })

  it('brings a removed board back with the part it had', () => {
    let h = editPart(startProject(two()), 2, withDevice(20))
    h = editWhole(h, without(2))
    expect([...h.parts.keys()]).toEqual([1])
    h = undoWhole(h)
    expect(devices(projectOf(h), 2)).toEqual([20])
    h = editPart(h, 2, withDevice(21))
    expect(devices(projectOf(undoPart(h, 2)), 2)).toEqual([20])
  })

  it('puts a reported fact in every state, so no undo takes it back and none is lost', () => {
    const known = (p: ProjectFile): ProjectFile => ({ ...p, boards: p.boards.map((b) => (b.id === 2 && b.name !== 'Pump' ? { ...b, name: 'Pump' } : b)) })
    let h = editWhole(startProject(two()), rename('Named'))
    h = undoWhole(reportWhole(h, known))
    expect(projectOf(h).name).toBe('Two')
    expect(projectOf(h).boards[1]!.name).toBe('Pump')

    h = editPart(h, 1, (part) => ({ ...part, powerManager: true }))
    h = undoPart(reportPart(h, 1, withDevice(30, 2)), 1)
    expect(projectOf(h).boards[0]!.part.powerManager).toBeUndefined()
    expect(devices(projectOf(h), 1)).toEqual([30])
  })

  it('renumbers a board in every history, its undo kept', () => {
    let h = editPart(startProject(two()), 1, withDevice(10, 2))
    h = editPart(h, 1, withDevice(11, 2))
    h = editPart(h, 2, withDevice(20))
    h = editWhole(h, rename('Named'))
    h = renumber(h, 2, 7)
    expect(projectOf(h).boards.map((b) => b.id)).toEqual([1, 7])
    expect(projectOf(h).boards[0]!.part.devices.map((d) => d.board)).toEqual([7, 7])
    expect(projectOf(undoPart(h, 1)).boards[0]!.part.devices.map((d) => d.board)).toEqual([7])
    expect(devices(projectOf(undoPart(h, 7)), 7)).toEqual([])
    expect(projectOf(undoWhole(h)).boards.map((b) => b.id)).toEqual([1, 7])
    expect(renumber(h, 7, 1)).toBe(h) // a board has that id
  })

  it('starts every history again for another project, and says so', () => {
    const h = editPart(startProject(two()), 1, withDevice(10))
    const other = openHistory(h, two())
    expect(other.parts.get(1)!.history.past).toHaveLength(0)
    expect(other.parts.get(1)!.resetSeq).toBeGreaterThan(h.parts.get(1)!.resetSeq)
    expect(other.whole.resetSeq).toBeGreaterThan(h.whole.resetSeq)
  })
})
