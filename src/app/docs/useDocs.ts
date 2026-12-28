import { useEffect, useMemo, useState } from 'react'
import { openPage } from '../pages/pages'
import { docsIndex, driverAt, linkOf, samePlace } from './docs'
import type { Docs, DocsPart, DocsPlace } from './docs'
import type { SearchIndex } from '../library/search'

/* The docs the app came with, read when they are first needed, and where in them the user is. */

let reading: Promise<Docs> | undefined
const readDocs = (): Promise<Docs> => {
  reading ??= fetch('./docs/docs.json', { cache: 'no-store' }).then((answer) => {
    if (!answer.ok) throw new Error(String(answer.status))
    return answer.json() as Promise<Docs>
  })
  reading.catch(() => { reading = undefined })
  return reading
}

const START: DocsPlace = { page: 'index.html' }

export interface DocsState {
  /** Undefined while they are read; `missing`: this app was built without them. */
  readonly docs?: Docs
  readonly missing: boolean
  readonly index?: SearchIndex<DocsPart>
  readonly at: DocsPlace
  readonly query: string
  readonly look: (query: string) => void
  readonly open: (place: DocsPlace) => void
  /** Follows a link that stands on `page`. */
  readonly follow: (page: string, href: string) => void
  /** The places before and after this one; undefined: none. */
  readonly back?: () => void
  readonly forward?: () => void
}

/** `onDevice`: shows the page of a device type, which is the docs' page of its driver; false: it has none. `onDocs`: shows the docs. */
export function useDocs(onDevice: (type: string) => boolean, onDocs: () => void): DocsState {
  const [docs, setDocs] = useState<Docs>()
  const [missing, setMissing] = useState(false)
  const [{ places, now }, setHistory] = useState<{ readonly places: readonly DocsPlace[]; readonly now: number }>({ places: [START], now: 0 })
  const [query, look] = useState('')
  useEffect(() => {
    let active = true
    readDocs().then((read) => { if (active) setDocs(read) }, () => { if (active) setMissing(true) })
    return () => { active = false }
  }, [])
  const index = useMemo(() => docs && docsIndex(docs.index), [docs])

  const show = (place: DocsPlace) => {
    const type = docs && driverAt(docs, place)
    if (type === undefined || !onDevice(type)) onDocs()
  }
  const open = (place: DocsPlace) => {
    // The same place again is a new object: the page scrolls to it once more.
    setHistory({ places: samePlace(places[now]!, place) ? places.with(now, place) : [...places.slice(0, now + 1), place], now: samePlace(places[now]!, place) ? now : now + 1 })
    show(place)
  }
  const step = (by: number) => {
    const place = places[now + by]
    return place && (() => { setHistory({ places, now: now + by }); show(place) })
  }
  const [back, forward] = [step(-1), step(1)]
  return {
    ...(docs ? { docs } : {}), ...(index ? { index } : {}), missing, at: places[now]!, query, look, open,
    follow: (page, href) => {
      const to = docs && linkOf(docs, page, href)
      if (typeof to === 'string') openPage(to)
      else if (to) open(to)
    },
    ...(back ? { back } : {}), ...(forward ? { forward } : {}),
  }
}
