import { readStored, writeStored } from '@ui/hooks/useStorage'
import { emptyProject, parseProject, serializeProject } from './projectFile'
import type { ParseResult, ProjectFile } from './projectFile'

/*
 * The projects the app keeps (browser storage): an index of them (`runit.projects`: which one is open, each one's id, name and
 * when it last changed) and each project's text under its own key. The open project is written on every change, so a reload or
 * a restart of the app opens it again; Export and Import move a project to and from a file. A project that cannot be read
 * is never dropped nor written over: it stays in the list, as it is stored, until the user deletes it.
 */

/** One project of the list. */
export interface ProjectEntry {
  readonly id: string
  readonly name: string
  /** When it last changed (ms since the epoch). */
  readonly changed: number
}

export interface ProjectIndex {
  /** The open project's id. */
  readonly current: string
  readonly entries: readonly ProjectEntry[]
}

const INDEX_KEY = 'runit.projects'
const projectKey = (id: string) => `runit.project.${id}`

export const newProjectId = (): string => crypto.randomUUID()

const isEntry = (e: unknown): e is ProjectEntry => {
  const o = e as Record<string, unknown> | null
  return !!o && typeof o.id === 'string' && typeof o.name === 'string' && typeof o.changed === 'number'
}

/** The stored index; undefined when there is none (the first start). */
export const readIndex = (): ProjectIndex | undefined => readStored<ProjectIndex | undefined>(INDEX_KEY, (raw) => {
  const data = JSON.parse(raw) as { current?: unknown; entries?: unknown }
  if (typeof data.current !== 'string' || !Array.isArray(data.entries) || !data.entries.every(isEntry)) return undefined
  return { current: data.current, entries: data.entries }
}, undefined)

/** Whether it was stored: the storage can be full. */
export const writeIndex = (index: ProjectIndex): boolean => writeStored(INDEX_KEY, JSON.stringify(index))

/** A stored project, or why it cannot be read. */
export const readProjectText = (id: string): ParseResult =>
  readStored<ParseResult>(projectKey(id), parseProject, { ok: false, error: 'It is not in the storage of this app.' })

/** Whether it was stored: the storage can be full. */
export const writeProjectText = (id: string, text: string): boolean => writeStored(projectKey(id), text)

export const removeProjectText = (id: string): void => {
  try { localStorage.removeItem(projectKey(id)) } catch { /* storage is a convenience */ }
}

/** The projects the storage has whatever the index says: what the list is made of again when the index is not readable. */
const storedEntries = (): ProjectEntry[] => {
  try {
    const ids = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '').filter((k) => k.startsWith(projectKey(''))).map((k) => k.slice(projectKey('').length))
    return ids.map((id) => {
      const read = readProjectText(id)
      return { id, name: read.ok ? read.project.name : 'Not readable', changed: 0 }
    })
  } catch {
    return []
  }
}

/** The project of `entries` changed last that can be read. */
export const lastReadable = (entries: readonly ProjectEntry[]): { readonly id: string; readonly project: ProjectFile } | undefined => {
  for (const { id } of [...entries].sort((a, b) => b.changed - a.changed)) {
    const read = readProjectText(id)
    if (read.ok) return { id, project: read.project }
  }
  return undefined
}

/**
 * What the app starts with: the project that was open; when it cannot be read, the last changed one that can, or a new
 * empty one, and what to tell the user (`problem`).
 */
export const openStored = (now: number): { readonly index: ProjectIndex; readonly project: ProjectFile; readonly problem?: string } => {
  const stored = readIndex()
  const entries = stored?.entries ?? storedEntries()
  const open = stored && readProjectText(stored.current)
  if (stored && open?.ok) return { index: stored, project: open.project }
  const lost = stored?.entries.find((e) => e.id === stored.current)
  const problem = lost && open && !open.ok ? { problem: `The project "${lost.name}" could not be opened: ${open.error} It stays in the list as it is.` } : {}
  const other = lastReadable(entries)
  if (other) {
    const index = { current: other.id, entries }
    writeIndex(index)
    return { index, project: other.project, ...problem }
  }
  const project = emptyProject()
  const id = newProjectId()
  const index = { current: id, entries: [...entries, { id, name: project.name, changed: now }] }
  writeProjectText(id, serializeProject(project))
  writeIndex(index)
  return { index, project, ...problem }
}

/** The size of a stored project's text, in bytes. */
export const projectBytes = (text: string): number => new TextEncoder().encode(text).length
