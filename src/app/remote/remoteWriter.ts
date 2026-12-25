import type { VariableWrite } from '@engine'
import type { WriteQueue } from './remoteApi'

/** A write that must not stay when who made it is gone: `rest` is written when nobody writes the variables again within `ms`. */
export interface Hold {
  readonly ms: number
  readonly rest: readonly VariableWrite[]
  /** Who holds them (`letGo`); undefined: nobody that can be known to be gone. */
  readonly owner?: string | undefined
}

/** How long a hold may be, ms: less than a few writes on their way is no hold, much more no watch. */
export const HOLD_MS = { min: 50, max: 60_000 }

interface Held { readonly rest: VariableWrite; readonly owner: string | undefined; readonly timer: ReturnType<typeof setTimeout> }

/**
 * The one way the panel and the remote API write the running program's variables: the newest write of a variable is what the
 * board gets, whoever made it. A held one goes to its rest in time, unless anyone writes the variable again first: that
 * write says how it goes on.
 */
export class RemoteWriter {
  private readonly held = new Map<string, Map<number | undefined, Held>>()

  constructor(private readonly queue: Pick<WriteQueue, 'write'>) {}

  write(writes: readonly VariableWrite[], hold?: Hold): Promise<void> {
    writes.forEach((w) => this.forget(w))
    for (const rest of hold?.rest ?? []) {
      const timer = setTimeout(() => this.toRest(rest), hold!.ms)
      const elements = this.held.get(rest.variable) ?? new Map<number | undefined, Held>()
      this.held.set(rest.variable, elements.set(rest.element, { rest, owner: hold!.owner, timer }))
    }
    return this.queue.write(writes)
  }

  /** `owner` is gone: what it holds goes to its rest now. */
  letGo(owner: string): void {
    for (const elements of [...this.held.values()]) for (const h of [...elements.values()]) if (h.owner === owner) this.toRest(h.rest)
  }

  /** The program ended or is another one: nothing is held any more. */
  clear(): void {
    for (const elements of this.held.values()) for (const { timer } of elements.values()) clearTimeout(timer)
    this.held.clear()
  }

  private toRest(rest: VariableWrite): void {
    this.forget(rest)
    // A board that does not take it is one the app lost: its dead-man is what stops it.
    this.queue.write([rest]).catch(() => undefined)
  }

  /** The variable's holds that this write replaces: an element's own, or all of them for the whole variable. */
  private forget({ variable, element }: VariableWrite): void {
    const elements = this.held.get(variable)
    if (!elements) return
    for (const [at, { timer }] of [...elements]) {
      if (element !== undefined && at !== element) continue
      clearTimeout(timer)
      elements.delete(at)
    }
    if (elements.size === 0) this.held.delete(variable)
  }
}
