import { useMemo, useState } from 'react'
import { compareVersions, getRuntimeBundle } from '@backend'
import type { ServiceCatalog } from '@backend'
import type { DeviceInfo } from '../devices/devices'
import { connectionOf, elementIndex, libraryElements } from './elements'
import type { ElementConnection, LibraryElement } from './elements'
import { useLibraryState } from './libraryStore'
import { search } from './search'
import type { BoardPackagesState } from './useBoardPackages'

/* What the Library view shows: a shelf of elements through the search, or the page of one, or the packages on the board. */

/** The rows of the left panel that are lists of elements; a category is its descriptor's own word. */
export type Shelf = 'all' | 'project' | 'own' | `category:${string}`
export type LibraryPage = { readonly kind: 'shelf' } | { readonly kind: 'element'; readonly id: string } | { readonly kind: 'board' }

/** How an element stands on the board: `built-in` needs nothing there; `unknown`: no board has said. */
export type ElementState = 'built-in' | 'unknown' | 'absent' | 'installed' | 'update' | 'refused'

export const stateOf = ({ pack }: Pick<LibraryElement, 'pack'>, on: BoardPackagesState['on']): ElementState => {
  if (!pack) return 'built-in'
  if (!on) return 'unknown'
  const there = on.get(pack.name)
  if (!there) return 'absent'
  if (there.refused) return 'refused'
  return compareVersions(there.version, pack.version) < 0 ? 'update' : 'installed'
}

export interface LibraryState {
  readonly catalog: ServiceCatalog
  readonly elements: readonly LibraryElement[]
  readonly categories: readonly { readonly id: string; readonly count: number }[]
  readonly shelf: Shelf
  readonly page: LibraryPage
  readonly query: string
  readonly connection?: ElementConnection
  /** The elements to show, the best first while something is looked for, and the words to mark in them. */
  readonly found: readonly LibraryElement[]
  readonly words: readonly string[]
  /** The devices of an element's type in the project. */
  readonly devicesOf: (id: string) => readonly DeviceInfo[]
  readonly count: (shelf: Shelf) => number
  readonly open: (page: LibraryPage) => void
  readonly show: (shelf: Shelf) => void
  readonly look: (query: string) => void
  readonly setConnection: (connection: ElementConnection | undefined) => void
}

export function useLibrary(catalog: ServiceCatalog, devices: readonly DeviceInfo[], platform: string | undefined): LibraryState {
  const { own } = useLibraryState()
  const [page, open] = useState<LibraryPage>({ kind: 'shelf' })
  const [shelf, setShelf] = useState<Shelf>('all')
  const [query, setQuery] = useState('')
  const [connection, setConnection] = useState<ElementConnection>()

  // The catalog is another one when a package came or went.
  const elements = useMemo(() => libraryElements(catalog, getRuntimeBundle(), platform), [catalog, platform])
  const index = useMemo(() => elementIndex(elements), [elements])
  const used = useMemo(() => new Map(elements.map((e) => [e.id, devices.filter((d) => d.board === undefined && d.type?.id === e.id)])), [elements, devices])
  const isOn = (e: LibraryElement, at: Shelf): boolean =>
    at === 'all' || (at === 'project' ? used.get(e.id)!.length > 0 : at === 'own' ? e.pack !== undefined && own.has(e.pack.name) : at === `category:${e.category}`)
  const result = useMemo(() => search(index, query), [index, query])

  return {
    catalog,
    elements,
    categories: [...new Set(elements.map((e) => e.category))].map((id) => ({ id, count: elements.filter((e) => e.category === id).length })),
    shelf, page, query,
    ...(connection ? { connection } : {}),
    found: result.items.filter((e) => isOn(e, shelf) && (connection === undefined || connectionOf(e) === connection)),
    words: result.words,
    devicesOf: (id) => used.get(id) ?? [],
    count: (at) => elements.filter((e) => isOn(e, at)).length,
    open,
    show: (at) => { setShelf(at); open({ kind: 'shelf' }) },
    // What is looked for is looked for everywhere the user is: the page of one element makes way.
    look: (next) => { setQuery(next); open({ kind: 'shelf' }) },
    setConnection,
  }
}
