import type { ScreenSource } from './screenBindings'
import type { TwinValues } from './twin'

/*
 * The values of other boards' programs on a board's twin. A screen may show values of another linked board's program
 * (`ScreenSource.board`): its own board's telemetry has none, that board's has. The view on screen asks for them
 * (`ask`: by board, the program's sources on the screen its display shows, as that program names them, and the charts'
 * points), the view of each board asked subscribes to them with its own twin's and shows what comes (`show`); the
 * asking view's twin reads them under the key `sourceLiveKey` gives such a source (`withBoards`). One per app.
 *
 * A store outside React (`useSyncExternalStore`), so another board's telemetry redraws the asking view alone, not the
 * app.
 */

/** What a twin asks of another board's program. */
export interface TwinAsk {
  readonly sources: readonly ScreenSource[]
  readonly trails: ReadonlyMap<string, number>
}

/** The key prefix of a value of board `board`'s program on another board's twin (`sourceLiveKey`). */
export const boardKey = (board: number): string => `board:${board}:`
const BOARD_KEY = /^board:(\d+):/

export class BoardTwins {
  private readonly asks = new Map<number, ReadonlyMap<number, TwinAsk>>()
  private values: ReadonlyMap<number, TwinValues> = new Map()
  private readonly askers = new Set<() => void>()
  private readonly viewers = new Set<() => void>()

  /** The view of board `asker` asks other boards (undefined: nothing more). */
  ask(asker: number, requests: ReadonlyMap<number, TwinAsk> | undefined): void {
    if (this.asks.get(asker) === requests) return
    if (requests) this.asks.set(asker, requests)
    else this.asks.delete(asker)
    for (const l of this.askers) l()
  }
  /** What board `board`'s program is asked for. */
  asked(board: number): TwinAsk | undefined {
    for (const requests of this.asks.values()) {
      const request = requests.get(board)
      if (request) return request
    }
    return undefined
  }
  readonly onAsk = (listener: () => void): (() => void) => {
    this.askers.add(listener)
    return () => this.askers.delete(listener)
  }

  /** The view of board `board` shows what came (undefined: nothing). */
  show(board: number, values: TwinValues | undefined): void {
    if (values === this.values.get(board)) return
    const next = new Map(this.values)
    if (values) next.set(board, values)
    else next.delete(board)
    this.values = next
    for (const l of this.viewers) l()
  }
  readonly shown = (): ReadonlyMap<number, TwinValues> => this.values
  readonly onShown = (listener: () => void): (() => void) => {
    this.viewers.add(listener)
    return () => this.viewers.delete(listener)
  }
}

/** A twin's values with the other boards' under their keys (`boardKey`): undefined when there is none at all. */
export const withBoards = (own: TwinValues | undefined, others: ReadonlyMap<number, TwinValues>): TwinValues | undefined => {
  if (others.size === 0) return own
  const of = (key: string): { readonly values: TwinValues | undefined; readonly key: string } => {
    const board = BOARD_KEY.exec(key)
    return board ? { values: others.get(Number(board[1])), key: key.slice(board[0].length) } : { values: own, key }
  }
  return {
    value: (key) => { const at = of(key); return at.values?.value(at.key) },
    history: (key) => { const at = of(key); return at.values?.history(at.key) ?? [] },
  }
}
