import { CommandError } from './commands'
import type { RunitLink } from './link'

/*
 * A file for the board in parts, over any link: several parts are on the way at once (the board takes them in the order they
 * were sent), and a link that dropped in the middle goes on from what the board has.
 */

/** Parts on the way at once: over BLE a part is there long before its answer is back. */
const PARTS_AHEAD = 8
/** Times in a row that a transfer goes on after it broke with no byte taken in between. */
const TRIES = 5
const LINK_BACK_MS = 60_000

/** Whether the board may have the parts before the failed one: the link failed, the board did not refuse. */
const isLinkFailure = (error: unknown): boolean =>
  error instanceof CommandError && ['timeout', 'link-lost', 'send-failed', 'not-connected'].includes(error.code)

/** Resolves when `ready()` is true, asked at every change of the link; rejects after `ms`. */
export const whenLink = (link: RunitLink, ready: () => boolean, ms: number, message: string): Promise<void> =>
  new Promise((resolve, reject) => {
    let off: (() => void) | undefined
    let over = false
    const end = (then: () => void) => {
      over = true
      clearTimeout(timer)
      off?.()
      then()
    }
    const timer = setTimeout(() => end(() => reject(new CommandError(message, 'timeout'))), ms)
    const look = () => { if (!over && link.state === 'connected' && ready()) end(resolve) }
    off = link.onStatus(look)
    if (over) off()
    else look()
  })

export interface Transfer {
  readonly bytes: Uint8Array
  /** Bytes of one part. */
  readonly chunk: number
  readonly write: (at: number, part: Uint8Array) => Promise<unknown>
  /** How many bytes the board has, asked after the link failed; undefined: the transfer is over there. */
  readonly taken: () => Promise<number | undefined>
  readonly onProgress?: (sent: number) => void
  readonly signal?: AbortSignal
}

/** Sends from `start` until all is there or a part fails; the failure is the first failed part's. */
const run = async ({ bytes, chunk, write, onProgress, signal }: Transfer, start: number): Promise<void> => {
  const failures: { readonly at: number; readonly error: unknown }[] = []
  const onWay = new Set<Promise<void>>()
  let done = start
  for (let at = start; at < bytes.length && failures.length === 0; at += chunk) {
    signal?.throwIfAborted()
    const part = bytes.subarray(at, at + chunk)
    const sent: Promise<void> = write(at, part).then(
      () => { done += part.length; onProgress?.(done) },
      (error: unknown) => { failures.push({ at, error }) },
    ).finally(() => onWay.delete(sent))
    onWay.add(sent)
    if (onWay.size >= PARTS_AHEAD) await Promise.race(onWay)
  }
  await Promise.all(onWay)
  if (failures.length) throw failures.reduce((first, f) => (f.at < first.at ? f : first)).error
}

/** Every byte to the board, in order. */
export const sendParts = async (link: RunitLink, transfer: Transfer): Promise<void> => {
  for (let at = 0, tries = 0; ;) {
    try {
      return await run(transfer, at)
    } catch (error) {
      if (!isLinkFailure(error) || tries >= TRIES) throw error
      await whenLink(link, () => true, LINK_BACK_MS, 'The board did not come back while it was sent a file.')
      const taken = await transfer.taken()
      if (taken === undefined) throw error
      tries = taken > at ? 0 : tries + 1
      at = taken
    }
  }
}
