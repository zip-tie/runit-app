import { useSyncExternalStore } from 'react'
import { conflictOf, errorText, getRuntimeBundle, onRuntimeBundleChange, readPackage, setRuntimeBundle, withPackages } from '@backend'
import type { ActiveBundle, PackageFile } from '@backend'
import { ownFiles } from './ownFiles'
import type { OwnFiles } from './ownFiles'

/*
 * The packages the app has: those it came with (`public/library/`, from runit-esp by `npm run sync`), whose descriptors are in the
 * bundle already, and the user's own files, which join the bundle here (`withPackages`). So the rest of the app knows one set of
 * device types, wherever each is from.
 */

export interface LibraryState {
  /** The user's own packages, by name. */
  readonly own: ReadonlyMap<string, PackageFile>
  /** Own files that could not be read or joined, each in words for the user. */
  readonly problems: readonly string[]
}

export interface LibraryStore {
  readonly state: () => LibraryState
  readonly subscribe: (listener: () => void) => () => void
  /** Reads the own files; before the first screen, so that no project meets a type it does not know. */
  readonly start: () => Promise<void>
  /** Adds the user's file, or takes it in the place of the package of that name. Throws, in words for the user, what is wrong with it. */
  readonly add: (file: Uint8Array) => Promise<PackageFile>
  readonly remove: (name: string) => Promise<void>
  /** The package with its images: the user's own, else the one the app came with. */
  readonly file: (name: string) => Promise<PackageFile>
  /** The C of a device type's driver in the firmware, by file name; none for a type it does not have. */
  readonly driver: (type: string) => Promise<Readonly<Record<string, string>>>
}

const cameWith = async (path: string): Promise<Uint8Array> => {
  const answer = await fetch(`./library/${path}`, { cache: 'no-store' }).catch(() => undefined)
  if (!answer?.ok) throw new Error(`The app could not read its file library/${path}${answer ? ` (${answer.status})` : ''}. Start the app again.`)
  return new Uint8Array(await answer.arrayBuffer())
}

export const libraryStore = (files: OwnFiles = ownFiles, load: (path: string) => Promise<Uint8Array> = cameWith): LibraryStore => {
  let base: ActiveBundle = getRuntimeBundle()
  let state: LibraryState = { own: new Map(), problems: [] }
  let joining = false
  const listeners = new Set<() => void>()
  const read = new Map<string, Promise<PackageFile>>()
  let drivers: Promise<Readonly<Record<string, Readonly<Record<string, string>>>>> | undefined

  const change = (own: ReadonlyMap<string, PackageFile>, problems: readonly string[] = state.problems) => {
    state = { own, problems }
    joining = true
    setRuntimeBundle(withPackages(base, [...own.values()]))
    joining = false
    for (const listener of listeners) listener()
  }
  // Other descriptors than the app's own were loaded: the packages join those.
  onRuntimeBundleChange(() => {
    if (joining) return
    base = getRuntimeBundle()
    if (state.own.size > 0) change(state.own)
  })

  const joined = async (bytes: Uint8Array): Promise<PackageFile> => {
    const file = await readPackage(bytes)
    const conflict = conflictOf({ ...base, ...withPackages(base, [...state.own.values()]) }, file)
    if (conflict) throw new Error(conflict)
    return file
  }

  return {
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    start: async () => {
      const own = new Map<string, PackageFile>()
      const problems: string[] = []
      for (const bytes of await files.all().catch(() => [])) {
        try {
          const file = await readPackage(bytes)
          const conflict = conflictOf({ ...base, ...withPackages(base, [...own.values()]) }, file)
          if (conflict) problems.push(`${file.about.name} is left out. ${conflict}`)
          else own.set(file.about.name, file)
        } catch (error) {
          problems.push(`A package you added is left out. ${errorText(error)}`)
        }
      }
      if (own.size > 0 || problems.length > 0) change(own, problems)
    },
    add: async (bytes) => {
      const file = await joined(bytes)
      await files.put(file.about.name, bytes)
      change(new Map(state.own).set(file.about.name, file))
      return file
    },
    remove: async (name) => {
      await files.remove(name)
      const own = new Map(state.own)
      own.delete(name)
      change(own)
    },
    file: (name) => {
      const own = state.own.get(name)
      if (own) return Promise.resolve(own)
      let known = read.get(name)
      if (!known) {
        known = (async () => {
          const { packages } = JSON.parse(new TextDecoder().decode(await load('library.json'))) as { packages: readonly { name: string; file: string }[] }
          const entry = packages.find((p) => p.name === name)
          if (!entry) throw new Error(`The package ${name} is not in this app: add its file in the Library.`)
          return readPackage(await load(entry.file))
        })()
        known.catch(() => read.delete(name))
        read.set(name, known)
      }
      return known
    },
    driver: async (type) => {
      drivers ??= load('drivers.json').then((bytes) => JSON.parse(new TextDecoder().decode(bytes)) as Readonly<Record<string, Readonly<Record<string, string>>>>)
      drivers.catch(() => { drivers = undefined })
      return (await drivers)[type] ?? {}
    },
  }
}

export const library = libraryStore()
export const useLibraryState = (): LibraryState => useSyncExternalStore(library.subscribe, library.state, library.state)
