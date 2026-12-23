import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { bundledServiceCatalog } from '@backend'
import { bundledProfiles } from '../devices/profileLibrary'
import { changeProfileLibrary, profileLibrary } from '../devices/profileStore'
import { adoptProfiles, embeddedProfiles } from '../devices/projectProfiles'
import type { TrackedHistory } from './history'
import { boardView, emptyProject, keepView, parseProject, PROJECT_EXTENSION, projectFileName, serializeProject } from './projectFile'
import type { BoardPart, BoardView, ProjectFile } from './projectFile'
import { editPart, editWhole, openHistory, projectOf, redoPart, redoWhole, renumber, reportPart, reportWhole, startProject, undoPart, undoWhole } from './projectHistory'
import type { ProjectHistory } from './projectHistory'
import { newProjectId, readIndex, readProjectText, removeProjectText, writeIndex, writeProjectText } from './projectStore'
import type { ProjectIndex } from './projectStore'
import type { UndoStore } from './useUndoTimeline'

/*
 * The open project and the list of projects the app keeps (projectStore.ts): its undo histories (projectHistory.ts),
 * New, Import and Export, switching to another project of the list and deleting one. The open project is written to
 * storage on every change; a switch starts the histories again. One project holds every board, and each board's view is
 * the same thing (`useBoardView`): it edits that board's part, with an undo history of its own, and has the whole
 * project beside it.
 */

/** The index the app starts with: the stored one when its open project reads, else a new empty project is made and opened. */
const startIndex = (): { index: ProjectIndex; project: ProjectFile } => {
  const stored = readIndex()
  const open = stored && readProjectText(stored.current)
  if (stored && open) return { index: stored, project: open }
  const project = emptyProject()
  const id = newProjectId()
  const index = { current: id, entries: [...(stored?.entries ?? []).filter((e) => readProjectText(e.id)), { id, name: project.name, changed: Date.now() }] }
  writeProjectText(id, serializeProject(project))
  writeIndex(index)
  return { index, project }
}

/** The file chooser: a file the user picks, as text; undefined when the chooser is closed. */
export const chooseFile = (accept = `${PROJECT_EXTENSION},.json,application/json`): Promise<{ name: string; text: string } | undefined> =>
  new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) return resolve(undefined)
      file.text().then((text) => resolve({ name: file.name, text }), () => resolve(undefined))
    })
    input.addEventListener('cancel', () => resolve(undefined))
    input.click()
  })

/** Hands the text to the user as a file (the browser's download; the desktop app asks where to save it). */
const download = (name: string, text: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function useProject(onError?: (text: string) => void) {
  const [start] = useState(startIndex)
  const [index, setIndex] = useState<ProjectIndex>(start.index)
  const [histories, setHistories] = useState<ProjectHistory>(() => startProject(start.project))
  const reportError = useCallback((text: string, problems?: readonly string[]) => {
    onError?.(problems && problems.length > 0 ? `${text} ${problems[0]}` : text)
  }, [onError])
  const project = projectOf(histories)
  const text = serializeProject(project)

  /* The text the open project had when it was opened: storing it again is no change (its time stays). */
  const opened = useRef(text)
  useEffect(() => {
    if (text === opened.current) return
    opened.current = text
    writeProjectText(index.current, text)
    setIndex((i) => {
      const next = { ...i, entries: i.entries.map((e) => (e.id === i.current ? { ...e, name: project.name, changed: Date.now() } : e)) }
      writeIndex(next)
      return next
    })
  }, [text, index.current, project.name])

  /**
   * An edit of the whole (its name, boards, links or broker; never a board's part), undone with Undo. Edits with the
   * same `key` in quick succession are undone together.
   */
  const edit = useCallback((change: (project: ProjectFile) => ProjectFile, key?: string) => {
    const now = Date.now()
    setHistories((h) => editWhole(h, change, key, now))
  }, [])
  /**
   * What a board says of itself (its address, its name, who is on a link): in every state, so Undo never takes it back.
   */
  const editReported = useCallback((change: (project: ProjectFile) => ProjectFile) => setHistories((h) => reportWhole(h, change)), [])
  /** Board `from` has the id `to`, wherever the project names it. */
  const renumberTo = useCallback((from: number, to: number) => setHistories((h) => renumber(h, from, to)), [])
  /** The same for the part of one board (`useBoardView`). */
  const parts = useMemo(() => ({
    edit: (id: number, change: (part: BoardPart) => BoardPart, key?: string) => {
      const now = Date.now()
      setHistories((h) => editPart(h, id, change, key, now))
    },
    editReported: (id: number, change: (part: BoardPart) => BoardPart) => setHistories((h) => reportPart(h, id, change)),
    undo: (id: number) => setHistories((h) => undoPart(h, id)),
    redo: (id: number) => setHistories((h) => redoPart(h, id)),
  }), [])
  const rename = useCallback((name: string) => edit((p) => (p.name === name ? p : { ...p, name }), 'name'), [edit])
  const undo = useCallback(() => setHistories(undoWhole), [])
  const redo = useCallback(() => setHistories(redoWhole), [])

  /** Opens project `id` of `next` (the index with it in), `opened` its contents: a new undo history starts. */
  const show = (next: ProjectIndex, id: string, contents: ProjectFile) => {
    const shown = { ...next, current: id }
    opened.current = serializeProject(contents)
    writeIndex(shown)
    setIndex(shown)
    setHistories((h) => openHistory(h, contents))
  }

  /** Adds `contents` to the list as a new project (`id`: the one a board names) and opens it. */
  const add = (contents: ProjectFile, id = newProjectId()) => {
    writeProjectText(id, serializeProject(contents))
    show({ ...index, entries: [...index.entries, { id, name: contents.name, changed: Date.now() }] }, id, contents)
  }

  const newProject = () => {
    add(emptyProject())
  }

  const switchTo = (id: string) => {
    if (id === index.current) return
    const contents = readProjectText(id)
    if (!contents) return reportError('That project is no longer readable.')
    show(index, id, contents)
  }

  /** Deletes project `id`; deleting the open one opens the last changed other one, or a new empty one when it was the only one. */
  const remove = (id: string) => {
    removeProjectText(id)
    const entries = index.entries.filter((e) => e.id !== id)
    if (id !== index.current) {
      const next = { ...index, entries }
      writeIndex(next)
      setIndex(next)
      return
    }
    const other = [...entries].sort((a, b) => b.changed - a.changed).map((e) => ({ id: e.id, contents: readProjectText(e.id) })).find((e) => e.contents)
    if (other) show({ ...index, entries }, other.id, other.contents!)
    else {
      const contents = emptyProject()
      const fresh = newProjectId()
      writeProjectText(fresh, serializeProject(contents))
      show({ ...index, entries: [{ id: fresh, name: contents.name, changed: Date.now() }] }, fresh, contents)
    }
  }

  const importFile = async () => {
    const file = await chooseFile()
    if (!file) return
    const read = parseProject(file.text)
    if (!read.ok) return reportError(`${file.name}: ${read.error}`)
    // The board profiles the file brings go into the library (the entry that is each, else a new one of the user's).
    const adopted = adoptProfiles(read.project, read.profiles ?? [], profileLibrary(), bundledProfiles(bundledServiceCatalog()))
    changeProfileLibrary(() => adopted.library)
    add(adopted.project)
    if (read.problems.length) reportError(`${file.name} imported with ${read.problems.length} issue(s):`, read.problems)
  }

  const exportFile = () => {
    const name = projectFileName(project.name)
    // The file carries the board profiles it names that another app may not have.
    download(name, serializeProject(project, embeddedProfiles(project, profileLibrary(), bundledProfiles(bundledServiceCatalog()))))
  }

  return {
    project,
    edit,
    editReported,
    renumber: renumberTo,
    parts,
    histories,
    rename,
    undo,
    redo,
    ...storeOf(histories.whole),
    /** The open project's text as it is stored (its size is shown). */
    text,
    /** The projects of the list and the open one's id. */
    projects: index.entries,
    current: index.current,
    newProject,
    add,
    switchTo,
    remove,
    importFile: () => void importFile(),
    exportFile,
  }
}

export type ProjectState = ReturnType<typeof useProject>

/** What the undo timeline needs of a history (useUndoTimeline.ts). */
const storeOf = (tracked: TrackedHistory<unknown> | undefined): Omit<UndoStore, 'undo' | 'redo'> => ({
  canUndo: !!tracked && tracked.history.past.length > 0,
  canRedo: !!tracked && tracked.history.future.length > 0,
  recordSeq: tracked?.recordSeq ?? 0,
  resetSeq: tracked?.resetSeq ?? 0,
})

/**
 * One board of the project as its view works on it: what it sees (`BoardView`), the edits of its part and their undo,
 * and the whole project.
 */
export interface BoardProject extends UndoStore {
  readonly project: BoardView
  readonly edit: (change: (part: BoardPart) => BoardPart, key?: string) => void
  /** What the board says of itself: in every state, so Undo never takes it back. */
  readonly editReported: (change: (part: BoardPart) => BoardPart) => void
  readonly whole: ProjectState
}

/** The project as the view of board `id` works on it. */
export function useBoardView(whole: ProjectState, id: number): BoardProject {
  const { project, parts, histories } = whole
  const next = useMemo(() => boardView(project, id), [project, id])
  const last = useRef(next)
  last.current = keepView(last.current, next)
  const edits = useMemo(() => ({
    edit: (change: (part: BoardPart) => BoardPart, key?: string) => parts.edit(id, change, key),
    editReported: (change: (part: BoardPart) => BoardPart) => parts.editReported(id, change),
    undo: () => parts.undo(id),
    redo: () => parts.redo(id),
  }), [parts, id])
  return { project: last.current, ...edits, ...storeOf(histories.parts.get(id)), whole }
}
