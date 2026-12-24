import { describe, expect, it } from 'vitest'
import { editTracked, redoTracked, startTracked, undoTracked } from './history'
import type { TrackedHistory } from './history'
import { emptyPart, emptyProject } from './projectFile'
import type { ProjectFile } from './projectFile'
import { editPart, editWhole, projectOf, redoPart, redoWhole, startProject, undoPart, undoWhole } from './projectHistory'
import { nextRedo, nextUndo, onlySteps, stepsOf } from './undoOrder'

/** Named histories, and the Undo over some of them. */
class Bench {
  private readonly all = new Map<string, TrackedHistory<string>>()
  edit(name: string, value: string, at: number, key?: string) {
    this.all.set(name, editTracked(this.all.get(name) ?? startTracked(''), () => value, key, at))
  }
  value = (name: string) => this.all.get(name)?.history.present
  store = (name: string) => ({
    ...stepsOf(this.all.get(name)),
    undo: () => { this.all.set(name, undoTracked(this.all.get(name)!)) },
    redo: () => { this.all.set(name, redoTracked(this.all.get(name)!)) },
  })
  undo = (...names: string[]) => nextUndo(names.map(this.store))?.undo()
  redo = (...names: string[]) => nextRedo(names.map(this.store))?.redo()
}

describe('one Undo over several histories', () => {
  it('goes back in the order the steps were made, and forward again', () => {
    const b = new Bench()
    b.edit('part', 'p1', 1)
    b.edit('whole', 'w1', 2)
    b.edit('part', 'p2', 3)
    b.undo('part', 'whole')
    expect([b.value('part'), b.value('whole')]).toEqual(['p1', 'w1'])
    b.undo('part', 'whole')
    expect([b.value('part'), b.value('whole')]).toEqual(['p1', ''])
    b.redo('part', 'whole')
    expect([b.value('part'), b.value('whole')]).toEqual(['p1', 'w1'])
    b.redo('part', 'whole')
    expect(b.value('part')).toBe('p2')
    expect(nextRedo([b.store('part'), b.store('whole')])).toBeUndefined()
  })

  it('takes only from the histories it is asked for, and leaves the order of the others', () => {
    const b = new Bench()
    b.edit('part', 'p1', 1)
    b.edit('profile', 'b1', 2)
    b.edit('part', 'p2', 3)
    b.undo('profile')
    expect([b.value('part'), b.value('profile')]).toEqual(['p2', ''])
    expect(nextUndo([b.store('profile')])).toBeUndefined()
    b.undo('part', 'profile')
    expect(b.value('part')).toBe('p1')
  })

  it('counts edits of one field in quick succession as the step of the first', () => {
    const b = new Bench()
    b.edit('whole', 'N', 1, 'name')
    b.edit('part', 'p1', 2)
    b.edit('whole', 'Na', 3, 'name')
    b.undo('part', 'whole')
    expect([b.value('part'), b.value('whole')]).toEqual(['', 'Na'])
    b.undo('part', 'whole')
    expect(b.value('whole')).toBe('')
  })

  it('keeps the order on one board when another board takes a common step back', () => {
    const rename = (name: string) => (p: ProjectFile): ProjectFile => ({ ...p, name })
    let h = startProject({ ...emptyProject('Zero'), boards: [{ id: 1, name: 'A', part: emptyPart() }, { id: 2, name: 'B', part: emptyPart() }] })
    const storesOf = (id: number) => [
      { ...stepsOf(h.whole), undo: () => { h = undoWhole(h) }, redo: () => { h = redoWhole(h) } },
      { ...stepsOf(h.parts.get(id)), undo: () => { h = undoPart(h, id) }, redo: () => { h = redoPart(h, id) } },
    ]
    h = editWhole(h, rename('One'), undefined, 1)
    h = editPart(h, 2, (part) => ({ ...part, powerManager: true }), undefined, 2)
    h = editWhole(h, rename('Two'), undefined, 3)
    nextUndo(storesOf(1))?.undo()
    expect(projectOf(h).name).toBe('One')
    nextUndo(storesOf(2))?.undo()
    expect(projectOf(h).name).toBe('One')
    expect(projectOf(h).boards[1]!.part.powerManager).toBeUndefined()
  })

  it('offers only the steps the screen shows', () => {
    interface Part { readonly profile: string; readonly program: number }
    const shown = (t: TrackedHistory<Part>) => onlySteps({ ...stepsOf(t), undo: () => {}, redo: () => {} }, t, (a, b) => a.profile !== b.profile)
    let t = editTracked(startTracked<Part>({ profile: 'a', program: 0 }), (p) => ({ ...p, profile: 'b' }), undefined, 1)
    expect(shown(t).undoAt).toBe(1)
    t = editTracked(t, (p) => ({ ...p, program: 1 }), undefined, 2)
    expect(shown(t).undoAt).toBeUndefined()
    t = undoTracked(t)
    expect([shown(t).undoAt, shown(t).redoAt]).toEqual([1, undefined])
    expect(shown(undoTracked(t)).redoAt).toBe(1)
  })
})
