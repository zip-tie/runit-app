import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import { errorText, BoardLinks, isBoardPeer, ProxyPlatform, REMOTE_BOARD, RunitLink, Sessions, UART_PROVIDER_BASE } from '@backend'
import type { LinkState, LinkStatus, LinkTarget, RemoteTarget, SessionPeer } from '@backend'
import { linksOf } from '../project/projectFile'
import type { BoardLink, ProjectFile } from '../project/projectFile'
import { farEnd, linkKey, linkMet, remoteReason, targetFrom } from './linkedBoards'

/*
 * The connected board's links to the project's other boards (`ProjectFile.links`), over which the app reaches them. The
 * session of a link is the same for both its ends, so each other board is reached the same way, whichever of the two
 * makes the link:
 *
 *   - Each link has a `RunitLink` on a `ProxyPlatform`: that board's view sends its commands through `SESSION FORWARD`
 *     and gets its relayed `errors` / `events` / `watches` / `vm` streams; switching views never tears a link down.
 *   - A link the connected board makes (a UART of its own, its BLE central) is made and kept here (`BoardLinks`), and
 *     stored in its record, so it makes it itself after either side resets. One the other board makes is only looked
 *     for.
 *   - One PEERS poll tracks every link's session (`session`): one of its own that is lost is made again, one that was
 *     opened again opens the proxied link again (`ProxyPlatform.seen`: the watches are added anew).
 *   - What the connected board is asked to do (make, release) goes one at a time, whichever link asks.
 *
 * A link of two other boards is a part of the project alone: it is made by the Write of the board that makes it.
 */

const OPEN_TIMEOUT_MS = 10_000
const PEERS_POLL_MS = 2500
const RETRY_MS = 10_000

/** One link of the connected board as the app shows it. */
export interface RemoteBoard {
  readonly key: string
  /** The link in the project. */
  readonly made: BoardLink
  /** The board on the other end, once it is known which one it is. */
  readonly board?: number
  /** That board's own link (its view's), through the connected board. */
  readonly link: RunitLink
  readonly state: LinkState
  readonly reason?: string
  /** The connected board's session with it (PEERS). */
  readonly session?: SessionPeer
  /** Why the connected board could not make the link. */
  readonly linkError?: string
  /** Connected by the user, its board not detected yet. */
  readonly detecting: boolean
}

interface Held {
  readonly key: string
  target: RemoteTarget
  readonly platform: ProxyPlatform
  readonly link: RunitLink
  state: LinkState
  reason?: string
  peer?: SessionPeer
  error?: string
  failed: boolean
  failedAt: number
  detecting: boolean
  /** Made by the user's Connect in this run: made anew (a BLE central may still hold another board). */
  fresh: boolean
  off?: () => void
}

const samePeer = (a: SessionPeer | undefined, b: SessionPeer | undefined): boolean =>
  a === b || (!!a && !!b && a.provider === b.provider && a.open === b.open && a.peerId === b.peerId && a.buildId === b.buildId && a.deadmanMs === b.deadmanMs && a.openSeq === b.openSeq)

const isUp = (link: RunitLink): boolean => link.state !== 'idle' && link.state !== 'closed'
const letGo = (link: RunitLink): Promise<void> => (isUp(link) ? link.disconnect().catch(() => undefined) : Promise.resolve())

/**
 * `own`: which board of the project the app is connected to; undefined while it is not known (nothing is linked then).
 * `onMet`: board `own` is found on the other end of link `key`, which another board makes.
 */
export function useLinkedBoards(
  main: RunitLink,
  mainState: LinkState,
  own: number | undefined,
  { boards: projectBoards, links }: Pick<ProjectFile, 'boards' | 'links'>,
  editLinks: (change: (links: readonly BoardLink[]) => readonly BoardLink[]) => void,
  onMet: (key: string, own: number) => void,
) {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const helds = useRef(new Map<string, Held>())
  const fresh = useRef(new Set<string>())
  const list = own === undefined ? [] : linksOf(links, own)
  const keys = list.map(linkKey)
  const keysText = keys.join('|')
  const latest = useRef({ own, boards: projectBoards, links, onMet })
  latest.current = { own, boards: projectBoards, links, onMet }
  /** The links the connected board makes. */
  const made = useMemo(() => new BoardLinks(main, () => latest.current.links.filter((l) => l.from === latest.current.own)), [main])

  // Every link has its entry (made at once, so its proxied link is there to render with); a gone one is let go below.
  for (const l of list) {
    const key = linkKey(l)
    const held = helds.current.get(key)
    if (held) { held.target = targetFrom(l, own!); continue }
    const entry = { key, target: targetFrom(l, own!), state: 'idle', failed: false, failedAt: 0, detecting: fresh.current.has(key), fresh: fresh.current.has(key) } as Held & { platform: ProxyPlatform; link: RunitLink }
    entry.platform = new ProxyPlatform(main, () => entry.target, made)
    // 4 bytes for the outer SESSION FORWARD header ([dir][op][board_id][inner_key]) so storeRecord chunks fit.
    entry.link = new RunitLink(entry.platform, {
      defs: { ...main.defs, frameMax: main.defs.frameMax - 4 },
      reconnect: { delaysMs: [0, 500, 1000, 2000, 4000], openTimeoutMs: OPEN_TIMEOUT_MS },
      timeoutMs: 4500,
    })
    helds.current.set(key, entry)
  }

  // The connected board's work for the links, one at a time.
  const chain = useRef<Promise<void>>(Promise.resolve())
  const enqueue = useCallback((fn: () => Promise<void>) => {
    const next = chain.current.then(fn, fn)
    chain.current = next.catch(() => undefined)
    return next
  }, [])
  const busy = useRef(0)
  const writing = useRef(false)

  /**
   * Makes `held`'s link when it is the connected board's (`anew`: also when it is there) and opens its proxied link.
   */
  const attach = useCallback((held: Held, anew: boolean) => enqueue(async () => {
    if (main.state !== 'connected' || !helds.current.has(held.key)) return
    busy.current++
    try {
      const { target } = held
      if (target.kind !== 'peer') {
        if (anew || held.fresh) {
          await letGo(held.link)
          await made.attach(target)
          held.fresh = false
        } else await made.ensure(target)
      }
      held.failed = false
      held.error = undefined
      if (held.link.state === 'idle') void held.link.connect(REMOTE_BOARD, { retry: true }).catch(() => undefined)
    } catch (e) {
      held.failed = true
      held.failedAt = Date.now()
      held.error = errorText(e)
    } finally {
      busy.current--
      rerender()
    }
  }), [enqueue, main, made])

  // A link gone from the project, or no more of the connected board, is let go (its proxied link closed); one there
  // hears its link's status. With the board up every link is made; without it, every link is down.
  useEffect(() => {
    for (const [key, held] of helds.current) {
      if (keys.includes(key)) continue
      held.off?.()
      void letGo(held.link)
      helds.current.delete(key)
    }
    for (const held of helds.current.values()) {
      if (held.off) continue
      held.off = held.link.onStatus((next: LinkStatus) => {
        const reason = next.state === 'connected' ? undefined : remoteReason(next.reason, held.platform.heard, main.state === 'connected')
        if (held.state === next.state && held.reason === reason) return
        held.state = next.state
        held.reason = reason
        rerender()
      })
    }
    if (mainState !== 'connected') {
      for (const held of helds.current.values()) {
        held.peer = undefined
        held.error = undefined
        held.failed = false
        void letGo(held.link)
      }
      rerender()
      return
    }
    for (const held of helds.current.values()) void attach(held, false)
    // `keys` is `keysText`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mainState, keysText, main, attach])

  // Every link let go when the app closes (or React mounts it again: the status is heard again then).
  useEffect(() => () => {
    for (const held of helds.current.values()) {
      held.off?.()
      held.off = undefined
      void letGo(held.link)
    }
  }, [])

  // One PEERS poll while the connected board is up: each link's session, and who made the ones the project does not
  // know the end of.
  useEffect(() => {
    if (mainState !== 'connected' || own === undefined) return
    let alive = true
    const sessions = new Sessions(main)
    const poll = async () => {
      if (!alive || main.state !== 'connected' || busy.current > 0 || writing.current) return
      try {
        const peers = await sessions.peers({ timeoutMs: 1200 })
        if (!alive || busy.current > 0 || writing.current) return
        let changed = false
        for (const held of helds.current.values()) {
          const peer = held.platform.sessionOf(peers)
          held.platform.seen(peer)
          if (!samePeer(held.peer, peer)) { held.peer = peer; changed = true }
          const due = !held.failed || Date.now() - held.failedAt > RETRY_MS
          if (!peer && held.target.kind !== 'peer' && due) void attach(held, true)
        }
        const ownLinks = new Set([...helds.current.values()].flatMap((held) => (held.target.kind === 'peer' ? [] : [held.platform.sessionOf(peers)])))
        for (const peer of peers) {
          if (!isBoardPeer(peer, main.defs.src) || peer.peerId === undefined || peer.peerId === own || ownLinks.has(peer)) continue
          const key = linkMet(latest.current, peer.peerId, own, peer.provider >= UART_PROVIDER_BASE ? 'uart' : 'ble')
          if (key !== undefined) latest.current.onMet(key, own)
        }
        if (changed) rerender()
      } catch {
        // The next tick tries again.
      }
    }
    const start = setTimeout(() => void poll(), 400)
    const timer = setInterval(() => void poll(), PEERS_POLL_MS)
    return () => { alive = false; clearTimeout(start); clearInterval(timer) }
  }, [mainState, own, keysText, main, attach])

  /** Board `from` makes a link on `target` (another BLE link of it gives way: a board has one BLE central). */
  const connect = useCallback((from: number, target: LinkTarget) => {
    const link: BoardLink = { ...target, from }
    const key = linkKey(link)
    if (from === latest.current.own) {
      fresh.current.add(key)
      const held = helds.current.get(key)
      if (held) { held.fresh = true; held.detecting = true }
    }
    editLinks((ls) => [...ls.filter((l) => linkKey(l) !== key && !(target.kind === 'ble' && l.kind === 'ble' && l.from === from)), link])
  }, [editLinks])

  /** Its board detected: the link is no longer new. */
  const finishDetect = useCallback((key: string) => {
    fresh.current.delete(key)
    const held = helds.current.get(key)
    if (held?.detecting) { held.detecting = false; rerender() }
  }, [])

  /**
   * Takes link `key` out of the project, and off the connected board when it makes it: its session and its transport.
   */
  const disconnect = useCallback(async (key: string) => {
    const held = helds.current.get(key)
    fresh.current.delete(key)
    editLinks((ls) => ls.filter((l) => linkKey(l) !== key))
    if (!held) return
    await enqueue(async () => {
      await letGo(held.link)
      if (main.state === 'connected' && held.target.kind !== 'peer') await made.release(held.target).catch(() => undefined)
    })
  }, [editLinks, enqueue, main, made])

  /**
   * Changed settings of link `key` (the dead-man, safety): kept in the project, and the link made again when the
   * connected board makes it.
   */
  const apply = useCallback(async (key: string, target: LinkTarget) => {
    editLinks((ls) => ls.map((l) => (linkKey(l) === key ? { ...target, from: l.from, ...(l.to !== undefined ? { to: l.to } : {}) } : l)))
    const held = helds.current.get(key)
    if (!held || held.target.kind === 'peer') return
    held.target = target
    await attach(held, true)
  }, [editLinks, attach])

  /**
   * A Write of the connected board goes on: the poll waits (the Write settles the board's links itself, boardSync.ts).
   */
  const setWriting = useCallback((on: boolean) => { writing.current = on }, [])

  const boards: RemoteBoard[] = list.map((l) => {
    const held = helds.current.get(linkKey(l))!
    const board = farEnd(l, own!)
    return {
      key: held.key,
      made: l,
      ...(board !== undefined ? { board } : {}),
      link: held.link,
      state: held.state,
      ...(held.reason ? { reason: held.reason } : {}),
      ...(held.peer ? { session: held.peer } : {}),
      ...(held.error ? { linkError: held.error } : {}),
      detecting: held.detecting,
    }
  })
  return { own, boards, connect, disconnect, apply, finishDetect, setWriting }
}

export type LinkedBoardsState = ReturnType<typeof useLinkedBoards>
