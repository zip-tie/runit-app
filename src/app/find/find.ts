import type { ReactNode } from 'react'
import { search, searchIndex } from '../library/search'
import type { SearchIndex } from '../library/search'
import type { ViewName } from '../shell/ViewTabs'

/*
 * The search over the whole app, pure. A place is a screen the user can go to, a thing is what is found in it: a block of the palette, a
 * page of the project, a setting on it, a device. Nobody lists them for the search: the places come from what the views themselves are
 * made of (places.tsx), and the settings of a page from the page as it is drawn (`thingsIn`).
 */

/** Where a thing is in its place: what a selector finds, or what is written there; `side`: in the list on the left or on the screen beside it. */
export interface Mark {
  readonly selector?: string
  /** The key of its row (`data-key`). */
  readonly key?: string
  readonly text?: string
  readonly side?: 'left' | 'centre' | 'right'
}

export interface Thing {
  /** Its own in the place. */
  readonly id: string
  readonly name: string
  /** What it is, in a word: `Block`, `Setting`. */
  readonly kind: string
  /** Other words it goes by, and what is said of it. */
  readonly tags?: string
  readonly about?: string
  /** What it is called counts less than the name of a block or a page. */
  readonly minor?: true
  readonly mark: Mark
  /** What more is done to get to it, once its place is shown. */
  readonly go?: () => void
}

/** The columns of the frame a place is seen in. */
export interface PlaceView {
  readonly left?: ReactNode
  readonly centre?: ReactNode
  readonly right?: ReactNode
}

export interface Place {
  readonly id: string
  readonly name: string
  /** What it is a part of. */
  readonly within?: string
  /** The view whose icon it has. */
  readonly view: ViewName
  readonly draw: () => PlaceView
  /** What draws itself only while it runs (a widget of the Remote): it is put into the picture alive. */
  readonly alive?: (picture: Element) => ReactNode
  readonly go: () => void
  readonly things: readonly Thing[]
  /** What stands on it is found too: its settings, its cards. */
  readonly read?: boolean
}

/** A thing in its place. */
export interface Hit {
  readonly place: Place
  readonly thing: Thing
}
export const hitKey = ({ place, thing }: Hit): string => `${place.id}/${thing.id}`

/** What is known of a place in the search: made anew only when something else is in it, so most of it is made once. */
export interface PlaceIndex {
  readonly things: readonly Thing[]
  readonly index: SearchIndex<Entry>
}
interface Entry { readonly place: string; readonly thing: Thing }

const same = (a: readonly Thing[], b: readonly Thing[]): boolean =>
  a.length === b.length && a.every((t, i) => { const o = b[i]!; return t === o || (t.id === o.id && t.name === o.name && t.kind === o.kind && t.tags === o.tags && t.about === o.about) })

/** The index of each place, by its id; one of `known` whose things are the same stays. `read`: what stands on the pages. */
export const findIndexes = (places: readonly Place[], read: ReadonlyMap<string, readonly Thing[]>, known: ReadonlyMap<string, PlaceIndex> = new Map()): ReadonlyMap<string, PlaceIndex> =>
  new Map(places.map((place) => {
    const things = [...place.things, ...(read.get(place.id) ?? [])]
    const before = known.get(place.id)
    if (before && same(before.things, things)) return [place.id, before]
    return [place.id, { things, index: searchIndex(things.map((thing): Entry => ({ place: place.id, thing })), ({ thing }) => [
      { text: thing.name, weight: thing.minor ? 7 : 10 },
      { text: thing.tags ?? '', weight: 8 },
      { text: `${place.name} ${place.within ?? ''}`, weight: 2 },
      { text: `${thing.kind} ${thing.about ?? ''}`, weight: 3 },
    ]) }]
  }))

export interface FoundPlace {
  readonly place: Place
  readonly things: readonly Thing[]
}

/** Below this share of the best one a hit is there by chance: `ble` in `variable`. */
const LEAST_SHARE = 0.65
/** The most places and things of one that are shown: the best ones. */
const PLACES_MAX = 8
const THINGS_MAX = 5

/** What was found, by the places it is in, the best place first. */
export const found = (places: readonly Place[], indexes: ReadonlyMap<string, PlaceIndex>, query: string): { readonly places: readonly FoundPlace[]; readonly words: readonly string[] } => {
  const { items, words } = search([...indexes.values()].map((i) => i.index), query, LEAST_SHARE)
  if (words.length === 0) return { places: [], words }
  const by = new Map<Place, Thing[]>()
  const placeOf = new Map(places.map((p) => [p.id, p]))
  for (const { place: id, thing } of items) {
    const place = placeOf.get(id)!
    const things = by.get(place)
    if (!things) { if (by.size < PLACES_MAX) by.set(place, [thing]) } else if (things.length < THINGS_MAX) things.push(thing)
  }
  return { places: [...by].map(([place, things]) => ({ place, things })), words }
}

/* ---- the camera over a picture of a place ---- */

export interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export interface Camera { readonly x: number; readonly y: number; readonly zoom: number }

/** The room round what the camera goes to, in the measure of the place, and how near it goes: what is round it says where it is. */
const ROOM = 60
const NEAREST = 0.8

/** The whole of the place across the picture, from its top. */
export const whole = (stage: { readonly w: number; readonly h: number }, place: { readonly w: number; readonly h: number }): Camera => ({ x: 0, y: 0, zoom: Math.max(stage.w / place.w, stage.h / place.h) })

/** On `box`, in the middle as far as the place reaches. */
export const closeUp = (stage: { readonly w: number; readonly h: number }, place: { readonly w: number; readonly h: number }, box: Box): Camera => {
  const { zoom: least } = whole(stage, place)
  const zoom = Math.max(least, Math.min(NEAREST, stage.w / (box.w + 2 * ROOM), stage.h / (box.h + 2 * ROOM)))
  const inside = (at: number, size: number, all: number) => Math.min(0, Math.max(size - all * zoom, size / 2 - at * zoom))
  return { zoom, x: inside(box.x + box.w / 2, stage.w, place.w), y: inside(box.y + box.h / 2, stage.h, place.h) }
}
