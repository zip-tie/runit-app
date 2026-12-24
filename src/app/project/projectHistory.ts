import { editEverywhere, editTracked, redoTracked, resetTracked, startTracked, undoTracked } from './history'
import type { TrackedHistory } from './history'
import { renumberBoard, renumberInPart, withPart } from './projectFile'
import type { BoardPart, ProjectFile } from './projectFile'

/*
 * The undo histories of the open project, pure: one of the whole (its name, its boards, the links, the broker) and one
 * of each board's part, so Undo on one board never takes back what was done on another. The project as it is now is the
 * present of the whole; a part's history has that part in it.
 *
 *   editWhole / undoWhole / redoWhole   the whole; moving through it leaves every part as it is now editPart / undoPart
 *   / redoPart      one board's part reportWhole / reportPart            a fact (what a board says of itself): in every
 *   state, so no Undo takes it back
 *   renumber                            a board has another id, in every state of every history
 *   openHistory                         another project: every history starts again
 */

export interface ProjectHistory {
  readonly whole: TrackedHistory<ProjectFile>
  readonly parts: ReadonlyMap<number, TrackedHistory<BoardPart>>
}

export const projectOf = (h: ProjectHistory): ProjectFile => h.whole.history.present

/** The user changed the project since it was opened: there is something to undo. */
export const isChanged = (h: ProjectHistory): boolean => [h.whole, ...h.parts.values()].some((t) => t.history.past.length > 0)

/**
 * `h` with a history of each board's part as the project has it now: one that is there stays while it is about that
 * part.
 */
const following = (whole: TrackedHistory<ProjectFile>, was: ReadonlyMap<number, TrackedHistory<BoardPart>>): ProjectHistory => {
  const { boards } = whole.history.present
  if (boards.length === was.size && boards.every((b) => was.get(b.id)?.history.present === b.part)) return { whole, parts: was }
  return {
    whole,
    parts: new Map(boards.map((b) => {
      const kept = was.get(b.id)
      return [b.id, !kept ? startTracked(b.part) : kept.history.present === b.part ? kept : resetTracked(kept, b.part)]
    })),
  }
}

export const startProject = (project: ProjectFile): ProjectHistory => following(startTracked(project), new Map())

export const openHistory = (h: ProjectHistory, project: ProjectFile): ProjectHistory => ({
  whole: resetTracked(h.whole, project),
  parts: new Map(project.boards.map((b) => {
    const was = h.parts.get(b.id)
    return [b.id, was ? resetTracked(was, b.part) : startTracked(b.part)]
  })),
})

const withPresent = (whole: TrackedHistory<ProjectFile>, present: ProjectFile): TrackedHistory<ProjectFile> =>
  present === whole.history.present ? whole : { ...whole, history: { ...whole.history, present } }

/* ---- the whole ---- */

const withWhole = (h: ProjectHistory, whole: TrackedHistory<ProjectFile>): ProjectHistory => (whole === h.whole ? h : following(whole, h.parts))

export const editWhole = (h: ProjectHistory, change: (project: ProjectFile) => ProjectFile, key?: string, now = Date.now()): ProjectHistory =>
  withWhole(h, editTracked(h.whole, change, key, now))

/**
 * A move through the whole's history: a board that is there now keeps its part; one that comes back has the part it
 * had.
 */
const moveWhole = (move: (t: TrackedHistory<ProjectFile>) => TrackedHistory<ProjectFile>) => (h: ProjectHistory): ProjectHistory => {
  const moved = move(h.whole)
  if (moved === h.whole) return h
  const now = projectOf(h)
  const present = now.boards.reduce((p, b) => withPart(p, b.id, () => b.part), moved.history.present)
  return withWhole(h, withPresent(moved, present))
}
export const undoWhole = moveWhole(undoTracked)
export const redoWhole = moveWhole(redoTracked)

export const reportWhole = (h: ProjectHistory, change: (project: ProjectFile) => ProjectFile): ProjectHistory =>
  withWhole(h, editEverywhere(h.whole, change))

/* ---- one board's part ---- */

const movePart = (h: ProjectHistory, id: number, move: (t: TrackedHistory<BoardPart>) => TrackedHistory<BoardPart>): ProjectHistory => {
  const was = h.parts.get(id)
  if (!was) return h
  const part = move(was)
  if (part === was) return h
  return {
    whole: withPresent(h.whole, withPart(projectOf(h), id, () => part.history.present)),
    parts: new Map(h.parts).set(id, part),
  }
}

export const editPart = (h: ProjectHistory, id: number, change: (part: BoardPart) => BoardPart, key?: string, now = Date.now()): ProjectHistory =>
  movePart(h, id, (t) => editTracked(t, change, key, now))
export const undoPart = (h: ProjectHistory, id: number): ProjectHistory => movePart(h, id, undoTracked)
export const redoPart = (h: ProjectHistory, id: number): ProjectHistory => movePart(h, id, redoTracked)
export const reportPart = (h: ProjectHistory, id: number, change: (part: BoardPart) => BoardPart): ProjectHistory =>
  movePart(h, id, (t) => editEverywhere(t, change))

/* ---- ids ---- */

/** Board `from` has the id `to`; nothing when a board of the project has it. */
export const renumber = (h: ProjectHistory, from: number, to: number): ProjectHistory => {
  if (renumberBoard(projectOf(h), from, to) === projectOf(h)) return h
  const parts = new Map([...h.parts].map(([id, t]) => [id === from ? to : id, editEverywhere(t, (part) => renumberInPart(part, from, to))]))
  const whole = editEverywhere(h.whole, (p) => renumberBoard(p, from, to))
  return { whole: withPresent(whole, [...parts].reduce((p, [id, t]) => withPart(p, id, () => t.history.present), whole.history.present)), parts }
}
