import { useCallback, useEffect, useMemo, useState } from 'react'
import { removePackage } from '@backend'
import type { LinkState, PackageSlot, RunitLink } from '@backend'
import { packageWork, placesOf } from './boardPackages'

/* The packages on the board this view shows, and putting one on it or taking one off. */

/** A package on the board: its driver's place and, on a simulated board, the one of its chip's model. */
export interface BoardPackage {
  readonly name: string
  readonly version: string
  readonly bytes: number
  /** The board does not take what is there (another firmware, damaged): it is as if it were not there, until it is installed again. */
  readonly refused: boolean
  /** In the order they go: the driver first, a device of it may still talk to the model. */
  readonly slots: readonly number[]
}

export const packagesOn = (slots: readonly PackageSlot[]): BoardPackage[] => {
  const byName = new Map<string, PackageSlot[]>()
  for (const slot of slots) if (slot.state === 'loaded' || slot.state === 'refused') byName.set(slot.name, [...(byName.get(slot.name) ?? []), slot])
  return [...byName].map(([name, own]) => {
    const ordered = [...own].sort((a, b) => Number(a.role === 'simulation') - Number(b.role === 'simulation'))
    return { name, version: ordered[0]!.version, bytes: own.reduce((sum, s) => sum + s.size, 0), refused: own.some((s) => s.state === 'refused'), slots: ordered.map((s) => s.slot) }
  }).sort((a, b) => a.name.localeCompare(b.name))
}

export interface BoardPackagesState {
  /** What the board has; undefined until it said, or while there is none. */
  readonly on?: ReadonlyMap<string, BoardPackage>
  /** The packages that devices on the board are made of: they cannot be removed. */
  readonly inUse: ReadonlySet<string>
  readonly places: { readonly used: number; readonly total: number }
  /** Why the board has no list to give. */
  readonly problem?: string
  /** What is done now: to which package, how much of it. */
  readonly work?: { readonly name: string; readonly share?: number }
  /** Installs these packages in the app's builds. */
  readonly install: (names: readonly string[]) => Promise<void>
  readonly remove: (name: string) => Promise<void>
}

export interface BoardPackagesOptions {
  readonly link: RunitLink
  readonly state: LinkState
  readonly chip: string
  readonly explain: (error: unknown) => string
  readonly onError: (text: string) => void
  /** The name of the board's error a failure comes from. */
  readonly causeOf: (error: unknown) => string | undefined
  /** The packages that devices on the board are made of. */
  readonly inUse: ReadonlySet<string>
  /** Installs such packages: it takes a restart. */
  readonly installInUse: (names: readonly string[], onProgress: (share: number) => void) => Promise<void>
  /** Another value when something else put packages on the board (a Write): it is asked again. */
  readonly changed: unknown
}

export function useBoardPackages({ link, state, chip, explain, onError, causeOf, inUse, installInUse, changed }: BoardPackagesOptions): BoardPackagesState {
  const [slots, setSlots] = useState<readonly PackageSlot[]>()
  const [problem, setProblem] = useState<string>()
  const [work, setWork] = useState<BoardPackagesState['work']>()

  const refresh = useCallback(async () => {
    try {
      setSlots(await placesOf(link))
      setProblem(undefined)
    } catch (error) {
      setSlots(undefined)
      setProblem(link.state === 'connected' ? explain(error) : undefined)
    }
  }, [link, explain])

  useEffect(() => {
    if (state === 'connected') void refresh()
    else if (state === 'idle') { setSlots(undefined); setProblem(undefined) }
    // Another name of a device does not ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, link, changed])

  const run = async (name: string, job: () => Promise<void>) => {
    setWork({ name })
    try {
      await job()
    } catch (error) {
      onError(explain(error))
    } finally {
      setWork(undefined)
      if (link.state === 'connected') await refresh()
    }
  }

  const on = useMemo(() => slots && new Map(packagesOn(slots).map((p) => [p.name, p])), [slots])
  return {
    ...(on ? { on } : {}),
    inUse,
    places: { used: slots?.filter((s) => s.state !== 'empty').length ?? 0, total: slots?.length ?? 0 },
    ...(problem ? { problem } : {}),
    ...(work ? { work } : {}),
    install: (names) => run(names[0]!, async () => {
      const held = names.filter((name) => inUse.has(name))
      for (const name of names.filter((n) => !inUse.has(n))) {
        try {
          await (await packageWork(link, { names: [name], chip }))?.run((share) => setWork({ name, share }))
        } catch (error) {
          if (causeOf(error) !== 'ERR_DEV_TYPE_IN_USE') throw error
          held.push(name)
        }
      }
      // All of them with one restart.
      if (held.length > 0) await installInUse(held, (share) => setWork({ name: held[0]!, share }))
    }),
    remove: (name) => run(name, async () => { for (const slot of on?.get(name)?.slots ?? []) await removePackage(link, slot) }),
  }
}
