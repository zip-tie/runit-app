import { useCallback, useEffect, useRef, useState } from 'react'
import type { LinkState, RunitLink, ServiceCatalog } from '@backend'
import { normalAddress } from '../connection/board'
import { bundledBoard } from '../devices/boardDescriptor'
import { withBoard } from '../devices/boardEditor'
import { readBoardProfile } from '../devices/boardProfile'
import { readPowerRunning, readProjectTag } from '../devices/boardSync'
import type { ProjectTag } from '../devices/boardSync'
import { bundledProfiles, withLoaded } from '../devices/profileLibrary'
import { changeProfileLibrary, profileLibrary } from '../devices/profileStore'
import { emptyProject, isBoardId, linkBetween, renumberBoard } from '../project/projectFile'
import type { BoardLink, ProjectFile } from '../project/projectFile'
import { isChanged } from '../project/projectHistory'
import type { ProjectState } from '../project/useProject'
import { boardFound, projectOfTag } from './boards'

/*
 * Which board of the project the app is connected to. The board says what it was written with (its tag, boardSync.ts):
 * its project opens the first time it is seen (boards.ts `projectOfTag`; the user is asked first when this app does not have
 * it or the open one was changed, `question`), and it is the board of it the tag names, else the one its address, its id or
 * the shown view tells (`boardFound`). It is found once for each connection and each open project. Until then the
 * connection is no board's: nothing is linked through it nor remembered of it.
 */

/**
 * What the app has read of the board it is connected to. `seq`: a new one for every connection, and for every Write
 * over it.
 */
export interface BoardRead {
  readonly seq: number
  readonly tag?: ProjectTag
  /** It runs a power manager. */
  readonly power: boolean
  /** It runs another project, and the user has not said yet which one is to be open. */
  readonly ask?: boolean
}

interface FoundAs {
  readonly seq: number
  readonly project: string
  readonly board: number
}

/**
 * The view shown once the connected board is found to be `board`: its own, but the shown one stays when that board was
 * connected before (`last`: the link dropped, or it was written), or is linked with it. `opened`: its project was
 * opened just now, so the shown one was another project's.
 */
export const viewOnFound = (shown: number, board: number, last: number | undefined, opened: boolean, links: readonly BoardLink[]): number =>
  (!opened && (last === board || linkBetween(links, shown, board)) ? shown : board)

/**
 * A new project for the board a tag names, in place of one this app does not have: its name, and that board under its
 * id, on `profile`.
 */
export const projectFromTag = (tag: ProjectTag, profile: string | undefined): ProjectFile => {
  const empty = emptyProject(tag.name)
  const own = isBoardId(tag.board) ? renumberBoard(empty, empty.boards[0]!.id, tag.board) : empty
  return profile === undefined ? own : { ...own, boards: own.boards.map((b) => ({ ...b, part: { ...b.part, profile } })) }
}

/**
 * `connection`: the app's own (useLink.ts), with the BLE address of the board on it; `shown`: the board whose view is
 * open.
 */
export function useConnectedBoard(
  connection: { readonly link: RunitLink; readonly state: LinkState; readonly address: string | undefined },
  project: ProjectState,
  catalog: ServiceCatalog,
  shown: number,
  show: (board: number) => void,
) {
  const { link, state } = connection
  const address = connection.address === undefined ? undefined : normalAddress(connection.address)
  const [read, setRead] = useState<BoardRead | undefined>()
  const [found, setFound] = useState<FoundAs | undefined>()
  const seq = useRef(0)
  const latest = useRef(project)
  latest.current = project
  /** The board found last, and in which project. */
  const last = useRef<{ readonly project: string; readonly board?: number }>({ project: project.current })
  /** The project of a tag that needs nothing more (`projectOfTag`). */
  const settled = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (state !== 'connected') { setRead(undefined); return }
    let alive = true
    void (async () => {
      const tag = await readProjectTag(link, catalog)
      const power = await readPowerRunning(link, catalog)
      if (!alive) return
      const { projects, current, histories, switchTo } = latest.current
      const step = projectOfTag(tag, { current, settled: settled.current, changed: isChanged(histories), has: (id) => projects.some((e) => e.id === id) })
      if (tag && step === 'open') switchTo(tag.project)
      if (tag && step !== 'ask') settled.current = tag.project
      setRead({ seq: ++seq.current, ...(tag ? { tag } : {}), power, ...(step === 'ask' ? { ask: true } : {}) })
    })()
    return () => { alive = false }
  }, [state, link, catalog])

  const asking = read?.ask === true && read.tag?.project !== project.current
  const known = read && !asking && found?.seq === read.seq && found.project === project.current && project.project.boards.some((b) => b.id === found.board)
    ? found.board
    : undefined
  useEffect(() => {
    if (!read || asking || known !== undefined) return
    const { project: open, current } = project
    const { id } = boardFound(open, current, { id: link.session?.boardId ?? 0, ...(address ? { address } : {}), ...(read.tag ? { tag: read.tag } : {}) }, { shown })
    setFound({ seq: read.seq, project: current, board: id })
    const opened = last.current.project !== current
    const view = viewOnFound(shown, id, last.current.board, opened, open.links)
    last.current = { project: current, board: id }
    if (view !== shown) show(view)
  }, [read, asking, known, project, link, address, shown, show])

  /** Board `from` of the open project has the id `to`: the connected one stays it, and its tag names it so. */
  const renumbered = useCallback((from: number, to: number) => {
    const { current } = latest.current
    setFound((f) => (f?.project === current && f.board === from ? { ...f, board: to } : f))
    setRead((r) => (r?.tag?.project === current && r.tag.board === from ? { ...r, tag: { ...r.tag, board: to } } : r))
    if (last.current.project === current && last.current.board === from) last.current = { project: current, board: to }
  }, [])
  /** A Write over this connection: the board is the one that tag names and runs that project now. */
  const onWritten = useCallback((tag: ProjectTag, power: boolean) => {
    const next = ++seq.current
    settled.current = tag.project
    setRead({ seq: next, tag, power })
    setFound({ seq: next, project: tag.project, board: tag.board })
  }, [])
  const onPowerRuns = useCallback((power: boolean) => setRead((r) => (r ? { ...r, power } : r)), [])
  /** The answer to `question`: the open project stays. */
  const keepOpen = useCallback(() => {
    settled.current = read?.tag?.project
    setRead((r) => (r ? { ...r, ask: false } : r))
  }, [read?.tag])
  /**
   * The other answer: the board's project opens; one this app does not have is a new one under the id and name of the tag, with
   * the board's profile.
   */
  const openTagged = useCallback(async () => {
    const tag = read?.tag
    if (!tag) return
    settled.current = tag.project
    if (latest.current.projects.some((e) => e.id === tag.project)) return latest.current.switchTo(tag.project)
    const stored = await readBoardProfile(link, catalog).catch(() => undefined)
    let profile: string | undefined
    if (stored) {
      const loaded = withLoaded(profileLibrary(), bundledProfiles(catalog), withBoard(stored, bundledBoard()))
      changeProfileLibrary(() => loaded.library)
      profile = loaded.id
    }
    latest.current.add(projectFromTag(tag, profile), tag.project)
  }, [read?.tag, link, catalog])

  const before = last.current.project === project.current ? last.current.board : undefined
  return {
    /** The board of the project; undefined while none is connected, or it is not known yet. */
    board: state === 'connected' ? known : undefined,
    /** That one, and while it is not known the one connected last in this project. */
    last: known ?? (project.project.boards.some((b) => b.id === before) ? before : undefined),
    address,
    read,
    /** It runs another project than the open one. */
    foreign: read?.tag !== undefined && read.tag.project !== project.current,
    /** Which project is to be open: the user is asked. `known`: the app has the one the board runs. */
    question: asking && read?.tag ? { name: read.tag.name, known: project.projects.some((e) => e.id === read.tag!.project) } : undefined,
    renumbered,
    onWritten,
    onPowerRuns,
    keepOpen,
    openTagged,
  }
}

export type ConnectedBoard = ReturnType<typeof useConnectedBoard>
