import { useCallback, useMemo, useRef } from 'react'
import { bundledServiceCatalog } from '@backend'
import type { ServiceCatalog } from '@backend'
import { useTrackedHistory } from '../project/useTrackedHistory'
import { parseProfile } from '../project/projectFile'
import { chooseFile } from '../project/useProject'
import type { BoardPart, BoardProfile } from '../project/projectFile'
import { boardFromProfile, withBoard } from './boardEditor'
import { bundledBoard } from './boardDescriptor'
import type { BoardDescriptor } from './boardDescriptor'
import { bundledProfiles, chipLabel, defaultProfileId, entriesOf, entryOf, nameTaken, withAdded, withEntry, withLoaded, withoutEntry } from './profileLibrary'
import type { ProfileEntry } from './profileLibrary'
import { changeProfileLibrary, profileLibrary, useProfileLibrary } from './profileStore'
import { useAppPrefs } from '../appSettings/AppPrefs'

/*
 * The board's profile in the app (boardEditor.ts): the devices of the board and their boot packages, written to the
 * board (sys_board.md). It is the entry of the app's profile library (profileLibrary.ts, profileStore.ts) the board's
 * part of the project names (`BoardPart.profile`): a bundled board's (locked: unlocking one makes a copy of it, the
 * user's; with App settings: Edit built-in profiles it is changed in place, until Restore) or one of the user's (Create
 * profile, Open…, read from a board, or brought by an imported project). Choosing another is an edit of the project.
 * Edited like a project's devices, with its own undo; a locked profile takes no edit. `board` is the descriptor the
 * rest of the app uses.
 */

/** The extension of a board profile's file (devices/boardEditor.ts). */
const PROFILE_EXTENSION = '.runit-board.json'

/** What is edited as a board's part is: a part (`BoardView`), or a profile, which has a part's shape. */
export interface PartState {
  readonly project: BoardPart
  readonly edit: (change: (part: BoardPart) => BoardPart, key?: string) => void
}

/** The board descriptor of the profile `id` names (the default board's when it names none), as the library keeps it. */
export const storedBoard = (id: string | undefined, catalog: ServiceCatalog): BoardDescriptor => {
  const base = bundledBoard()
  return boardFromProfile(withBoard(entryOf(profileLibrary(), bundledProfiles(catalog), id).project, base), base, catalog)
}

/** Which bundled board that profile is of: what the board is drawn with. */
export const storedHardware = (id: string | undefined, catalog: ServiceCatalog): string | undefined => entryOf(profileLibrary(), bundledProfiles(catalog), id).project.hardware

/** `owner`: the board's part, which names the profile. */
export function useBoardProfile(owner: PartState, onError?: (text: string) => void) {
  const base = useMemo(() => bundledBoard(), [])
  const catalog = bundledServiceCatalog()
  const bundled = useMemo(() => bundledProfiles(catalog), [catalog])
  const library = useProfileLibrary()
  const { builtInEdits } = useAppPrefs()
  const entry = entryOf(library, bundled, owner.project.profile)
  // A bundled profile is locked while built-in edits are off, whatever its entry keeps.
  const current = useMemo(() => (entry.bundled && !builtInEdits && !entry.locked ? { ...entry, locked: true } : entry), [entry, builtInEdits])
  const project = entry.project

  // The profile's own undo: its states as edited here; another profile chosen, or the entry changed elsewhere, starts it again.
  const history = useTrackedHistory(project, (present) => changeProfileLibrary((l) => withEntry(l, { ...entryOf(l, bundled, entry.id), project: present })), entry.id)

  const latest = useRef({ current, entry, onError, builtInEdits })
  latest.current = { current, entry, onError, builtInEdits }
  const { edit: editHistory, undo: undoHistory, redo: redoHistory } = history
  const edit = useCallback((change: (profile: BoardProfile) => BoardProfile, editKey?: string) => {
    const { current: now, onError: tell } = latest.current
    if (now.locked) return tell?.(`The profile ${now.project.name} is locked: unlock it in Project: Board profile to change it${now.bundled && !latest.current.builtInEdits ? ' (a built-in one: unlocking makes a copy)' : ''}.`)
    editHistory(change, editKey)
  }, [editHistory])
  /** The profile edited as a board's part (`PartState`): its name stays. */
  const editPart = useCallback((change: (part: BoardPart) => BoardPart, editKey?: string) => edit((p) => {
    const next = change(p)
    return next === p ? p : { ...next, name: p.name }
  }, editKey), [edit])
  const undo = useCallback(() => { if (!latest.current.current.locked) undoHistory() }, [undoHistory])
  const redo = useCallback(() => { if (!latest.current.current.locked) redoHistory() }, [redoHistory])

  /** Makes profile `id` the one the project runs (an edit of the project). */
  const { edit: editOwner } = owner
  const select = useCallback((id: string) => editOwner((p) => (p.profile === id ? p : { ...p, profile: id }), 'profile'), [editOwner])
  /** Adds `profile` to the library as the user's own and makes it the project's. */
  const adopt = useCallback((profile: BoardProfile) => {
    const added = withAdded(profileLibrary(), bundled, profile)
    changeProfileLibrary(() => added.library)
    select(added.id)
  }, [bundled, select])
  /** A new profile of the user's, unlocked and chosen, from the profile `from` (the chosen one by default). */
  const create = useCallback((from?: string) => {
    const source = from === undefined || from === current.id ? project : entriesOf(library, bundled).find((e) => e.id === from)?.project ?? project
    adopt({ ...source, name: `${source.name} (copy)` })
  }, [adopt, library, bundled, current.id, project])
  /** Locks or unlocks the chosen profile; a bundled one, while built-in edits are off, stays as it ships: unlocking it makes a copy. */
  const setLocked = useCallback((locked: boolean) => {
    if (current.bundled && !builtInEdits) { if (!locked) create() } else changeProfileLibrary((l) => withEntry(l, { ...entryOf(l, bundled, entry.id), locked }))
  }, [current.bundled, builtInEdits, create, bundled, entry.id])
  /** Renames the chosen profile; false (nothing changed) when the name is empty or another profile's. */
  const rename = useCallback((name: string): boolean => {
    if (!name.trim() || nameTaken(entriesOf(library, bundled), name, current.id)) return false
    edit((p) => ({ ...p, name }), 'profile-name')
    return true
  }, [edit, library, bundled, current.id])
  /** A bundled profile changed (unlocked or edited): Restore has something to take back. */
  const changed = current.bundled && library.own.some((e) => e.id === current.id)
  /**
   * Not on a locked profile: deletes one of the user's (the board runs the default one), or restores a changed bundled
   * one.
   */
  const remove = useCallback(() => {
    if (current.locked || (current.bundled && !changed)) return
    changeProfileLibrary((l) => withoutEntry(l, current.id))
    if (!current.bundled) select(defaultProfileId())
  }, [current, changed, select])
  /** The profile a board holds, made the project's (profileLibrary.ts `withLoaded`: the entry that is it, else a new one). */
  const load = useCallback((loaded: BoardProfile) => {
    const found = withLoaded(profileLibrary(), bundled, withBoard(loaded, base))
    changeProfileLibrary(() => found.library)
    select(found.id)
  }, [bundled, base, select])

  /** Opens a profile file (`runit-app/profiles/` has the bundled boards'): it is added as the user's own and chosen. */
  const open = useCallback(async () => {
    const file = await chooseFile(`${PROFILE_EXTENSION},.json,application/json`)
    if (!file) return
    const read = parseProfile(file.text)
    if (!read.ok) return onError?.(`${file.name}: ${read.error}`)
    adopt(withBoard(read.profile, base))
  }, [adopt, base, onError])

  /** The descriptor the app works with: the bundled board's static parts and the profile's devices. */
  const board = useMemo(() => boardFromProfile(project, base, catalog), [project, base, catalog])
  /** The board without any device: the static parts alone (the editor's own view of the board). */
  const bare = useMemo(() => ({ ...board, devices: [] }), [board])
  const entries: ProfileEntry[] = useMemo(() => entriesOf(library, bundled), [library, bundled])
  return {
    project, edit, editPart, load, entries, current, changed, select,
    /** The name of a profile's chip (`chipLabel`). */
    chipOf: (p: BoardProfile) => chipLabel(catalog, p.platform), create, setLocked, rename, remove, open: () => void open(),
    undo, redo, undoAt: current.locked ? undefined : history.undoAt, redoAt: current.locked ? undefined : history.redoAt, board, bare, base,
  }
}

export type BoardProfileState = ReturnType<typeof useBoardProfile>
