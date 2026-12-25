import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { decodeErrorRecord, errorCatalog } from '@backend'
import type { RunitLink, ServiceCatalog } from '@backend'
import { readProjectText } from '../project/projectStore'
import type { ProjectState } from '../project/useProject'
import { targetFrom } from '../linkedBoards/linkedBoards'
import type { LinkedBoardsState } from '../linkedBoards/useLinkedBoards'
import { withLinkEnd } from './boards'
import { meetLinked, meetOwn, OWN_PLACE } from './meet'
import type { LinkedBoard, MeetContext } from './meet'
import type { ConnectedBoard } from './useConnectedBoard'

/*
 * The app meets every board it reaches, whichever view is open (meet.ts): the connected one once it is known which
 * board of the project it is, and the one on each of its links when the link opens. Each is met again when its link
 * opens anew, and on `refreshKey`.
 *
 * Two boards with one id never open a session: the connected one refuses the other (`ERR_SESSION_ID_TAKEN` on its
 * errors stream), so that one is not reached. The connected board takes another id then, and the project's board
 * follows it.
 */

/** An id waiting for the user's yes: giving it now touches a running program. */
export interface IdQuestion {
  readonly id: number
  readonly give: () => void
  readonly later: () => void
}

/**
 * `renumber`: a board of the project has another id, wherever the app names it. `refreshKey`: a change meets every
 * board again.
 */
export function useBoards(
  project: ProjectState,
  main: RunitLink,
  connected: ConnectedBoard,
  remotes: LinkedBoardsState,
  catalog: ServiceCatalog,
  renumber: (from: number, to: number) => void,
  refreshKey = 0,
) {
  const latest = useRef({ project, renumber, remotes })
  latest.current = { project, renumber, remotes }

  // One question at a time; one whose board is gone is answered with no.
  const [asks, setAsks] = useState<readonly (IdQuestion & { readonly link: RunitLink })[]>([])
  const ask = useCallback((link: RunitLink, id: number) => new Promise<boolean>((resolve) => {
    let off = () => {}
    const answer = (yes: boolean) => {
      off()
      setAsks((list) => list.filter((q) => q !== question))
      resolve(yes)
    }
    const question = { id, link, give: () => answer(true), later: () => answer(false) }
    setAsks((list) => [...list, question])
    off = link.onStatus((status) => { if (status.state !== 'connected') answer(false) })
  }), [])
  const context = useMemo<MeetContext>(() => ({
    catalog,
    now: () => latest.current.project,
    renumber: (from, to) => latest.current.renumber(from, to),
    ask,
    readProject: (id) => {
      const read = readProjectText(id)
      return read.ok ? read.project : undefined
    },
    given: new Map(),
  }), [catalog, ask])

  // The id a board on one of the connected board's links says when that one refuses its hello as its own.
  const [heard, setHeard] = useState<number | undefined>()
  const errors = useMemo(() => errorCatalog(), [])
  useEffect(() => {
    setHeard(undefined)
    return main.on('errors', (data) => {
      const record = decodeErrorRecord(main.defs, data, errors)
      const board = record?.cause?.info?.name === 'ERR_SESSION_ID_TAKEN' ? record.cause.fields?.board : undefined
      if (typeof board === 'number' && board === main.session?.boardId) setHeard(board)
    })
  }, [main, errors])

  // The connected board, once for each connection and open project, and again when its id is refused.
  const { board: own, address, read: ownRead } = connected
  const ownSeq = ownRead?.seq
  const refused = heard !== undefined && heard === main.session?.boardId
  const linked = remotes.boards.length > 0
  const place = useRef({ own, linked, tag: ownRead?.tag })
  place.current = { own, linked, tag: ownRead?.tag }
  const { current } = project
  const known = own !== undefined
  useEffect(() => { context.given.delete(OWN_PLACE) }, [context, ownSeq])
  useEffect(() => {
    const { own: board, linked: hasLinks, tag } = place.current
    if (!known || board === undefined) return
    void meetOwn(context, { link: main, board, ...(address ? { address } : {}), ...(tag ? { tag } : {}), linked: hasLinks, refused })
  }, [context, main, known, ownSeq, current, address, refused, refreshKey])

  // The board on each link, once for each opening of its session. One at a time: two boards never met are not taken for
  // the same one.
  const [read, setRead] = useState<ReadonlyMap<string, LinkedBoard>>(new Map())
  const meeting = useRef(new Set<string>())
  const chain = useRef<Promise<void>>(Promise.resolve())
  const open = remotes.boards.filter((r) => own !== undefined && r.state === 'connected' && r.session !== undefined && r.link.session?.boardId !== undefined)
  const openings = open.map((r) => ({ remote: r, opening: `${current}/${r.key}#${r.session!.openSeq}#${refreshKey}` }))
  const wanted = openings.map((o) => o.opening).join('|')
  const { finishDetect } = remotes
  useEffect(() => {
    const live = new Set(open.map((r) => r.key))
    setRead((m) => ([...m.keys()].every((k) => live.has(k)) ? m : new Map([...m].filter(([k]) => live.has(k)))))
    for (const done of meeting.current) if (!openings.some((o) => o.opening === done)) meeting.current.delete(done)
    for (const { remote, opening } of openings) {
      if (meeting.current.has(opening)) continue
      meeting.current.add(opening)
      const target = targetFrom(remote.made, own!)
      const present = () => new Set([own!, ...latest.current.remotes.boards.flatMap((r) => (r.key !== remote.key && r.state === 'connected' && r.board !== undefined ? [r.board] : []))])
      chain.current = chain.current.then(async () => {
        const board = await meetLinked(context, { key: remote.key, target, link: remote.link, present })
        if (!board) return
        setRead((m) => new Map(m).set(remote.key, board))
        latest.current.project.editReported((p) => withLinkEnd(p, remote.key, board.id))
        finishDetect(remote.key)
      }).catch(() => undefined)
    }
    // `open` and `openings` are `wanted`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, context, finishDetect])

  return { read, ask: asks[0] as IdQuestion | undefined }
}
