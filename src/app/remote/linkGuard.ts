import type { SessionInfo } from '@backend'

/** The board waits this long for a sign of the app while the user drives, ms; then it stops everything (its safe state). */
export const LINK_LOSS_MS = 1000

/** What the guard needs of the link to the board (`RunitLink`). */
export interface GuardedLink {
  readonly session: Pick<SessionInfo, 'deadmanMs' | 'safety'> | undefined
  readonly setDeadman: (ms: number) => Promise<void>
}

/**
 * The board's dead-man while the user drives: `on` sets it (a shorter one that is there already stays), `off` puts back the one
 * there was. One that only ends the session (no safe state) cannot be set by a client, so that session has none after the drive. One
 * change at a time, in the order they were asked for: an `off` that came late would else leave the next drive without it.
 */
export class LinkGuard {
  private last: Promise<unknown> = Promise.resolve()
  private before: number | undefined

  constructor(private readonly link: GuardedLink) {}

  on(): Promise<void> {
    return this.next(async () => {
      const { session } = this.link
      const own = session?.safety ? session.deadmanMs : 0
      if (own > 0 && own <= LINK_LOSS_MS) return
      await this.link.setDeadman(LINK_LOSS_MS)
      this.before = own
    })
  }

  off(): Promise<void> {
    return this.next(async () => {
      const { before } = this
      this.before = undefined
      // A session that is gone took its dead-man with it.
      if (before !== undefined && this.link.session) await this.link.setDeadman(before)
    })
  }

  private next(change: () => Promise<void>): Promise<void> {
    const done = this.last.then(change)
    this.last = done.catch(() => undefined)
    return done
  }
}
