/*
 * One workspace per board of the project, each mounted all the time. Its key says it is the same one: it stays when the
 * board gets another id, and when another project opens the shown workspace becomes the one of the board shown there
 * (its console and panels stay, as on connecting to a board that opens its own project). Pure.
 */

export interface WorkspaceKeys {
  readonly project: string
  readonly shown: number
  readonly keys: ReadonlyMap<number, number>
  readonly next: number
}

/** The keys for `boards` of project `project`, `shown` the one on screen, from the keys before. */
export const workspaceKeys = (last: WorkspaceKeys | undefined, project: string, boards: readonly number[], shown: number): WorkspaceKeys => {
  const before = !last ? new Map<number, number>()
    : last.project === project ? last.keys
    : new Map(last.keys.has(last.shown) ? [[shown, last.keys.get(last.shown)!]] : [])
  let next = last?.next ?? 1
  const keys = new Map(boards.map((id) => [id, before.get(id) ?? next++]))
  return { project, shown, keys, next }
}

/** Board `from` has the id `to`: its workspace stays. */
export const renumberKeys = (last: WorkspaceKeys, from: number, to: number): WorkspaceKeys => ({
  ...last,
  shown: last.shown === from ? to : last.shown,
  keys: new Map([...last.keys].map(([id, key]) => [id === from ? to : id, key])),
})
