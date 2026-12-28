import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, RefObject } from 'react'
import { CornerDownLeft } from 'lucide-react'
import { Button, PaletteSearch, ScreenNote } from '@ui/components'
import { marked } from '../library/search'
import { useAppKeys } from '../shell/keys'
import { viewLook } from '../shell/ViewTabs'
import { findIndexes, found, hitKey } from './find'
import type { Hit, Place, PlaceIndex, Thing } from './find'
import { pictureOf } from './picture'
import type { Picture } from './picture'
import { docsPages, findPlaces } from './places'
import type { FindSources } from './places'
import { Stage } from './Stage'
import { travel } from './travel'
import './Find.css'

/*
 * The search over the whole app, in the right panel. With nothing looked for it is a map: every place as it looks now. A word shows the
 * places it is in, lit in their pictures; the arrows move through what was found and the camera goes with them, Enter or a click goes
 * there. Everything is there from the keyboard, from anywhere (shell/keys.ts).
 */

/** Reading a page takes about so long, ms; one is read at the latest after this much waiting. */
const READ_MS = 12
const IDLE_MS = 400
const NONE: readonly Thing[] = []

const Marked = ({ text, words }: { text: string; words: readonly string[] }) => <>{marked(text, words).map((piece, i) => (piece.hit ? <mark key={i}>{piece.text}</mark> : piece.text))}</>

const Name = ({ place }: { place: Place }) => {
  const { icon: Icon } = viewLook(place.view)
  return <span className="find-name"><Icon aria-hidden="true" />{place.within && <span>{place.within}</span>}<b>{place.name}</b></span>
}

/** What outlives the panel: it opens on what was looked for last, and knows at once what stands on the pages. */
export interface FindKept {
  query: string
  read: ReadonlyMap<string, readonly Thing[]>
  indexes: ReadonlyMap<string, PlaceIndex>
}

const sameThings = (a: readonly Thing[] | undefined, b: readonly Thing[]): boolean => a?.length === b.length && a.every((t, i) => t.name === b[i]!.name && t.about === b[i]!.about)

export const FindPanel = memo(function FindPanel({ sources, kept, asked }: {
  /** What the app is made of now; undefined only while the panel is closed. */
  sources: RefObject<FindSources | undefined>
  kept: RefObject<FindKept>
  /** Another number: the search was asked for again. */
  asked: number
}) {
  const panel = useRef<HTMLDivElement>(null)
  const findKeys = useAppKeys().find
  const input = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState(kept.current.query)
  // The letters come first, what is found by them right after.
  const query = useDeferredValue(typed)
  // The places as they were when the search was opened: what changes on the screens meanwhile does not redraw the pictures.
  const [shown] = useState(() => findPlaces(sources.current!))
  // A picture is made when it is first seen, or when its page is read, and is there until the panel closes.
  const pictures = useRef(new Map<string, Picture>())
  const draw = useCallback((place: Place): Picture => {
    const made = pictures.current.get(place.id) ?? pictureOf(place.draw(), sources.current!.round, place.read === true)
    pictures.current.set(place.id, made)
    return made
  }, [sources])
  // What stands on the pages, read one by one while nothing else is to do; what was read before is searched meanwhile.
  const [read, setRead] = useState(kept.current.read)
  useEffect(() => {
    const left = shown.filter((p) => p.read)
    const found = new Map(kept.current.read)
    let changed = false
    let idle = requestIdleCallback(function next(time) {
      do {
        const place = left.shift()
        if (!place) break
        const { things } = draw(place)
        if (!sameThings(found.get(place.id), things)) { found.set(place.id, things); changed = true }
      } while (time.timeRemaining() > READ_MS)
      if (left.length > 0) { idle = requestIdleCallback(next, { timeout: IDLE_MS }); return }
      if (!changed) return
      kept.current.read = found
      setRead(found)
    }, { timeout: IDLE_MS })
    return () => cancelIdleCallback(idle)
  }, [shown, draw, kept])
  const indexes = useMemo(() => (kept.current.indexes = findIndexes(shown, read, kept.current.indexes)), [shown, read, kept])
  const result = useMemo(() => {
    const { places, words } = found(shown, indexes, query)
    // What the app does comes before what is written of it.
    return { words, places: [...places, ...docsPages(sources.current!, query)] }
  }, [shown, indexes, query, sources])
  const hits = result.places.flatMap(({ place, things }) => things.map((thing): Hit => ({ place, thing })))
  const [picked, setPicked] = useState<string>()
  const chosen = hits.find((h) => hitKey(h) === picked) ?? hits[0]
  useEffect(() => { input.current?.focus(); input.current?.select() }, [asked])
  const looking = query.trim() !== ''
  // Other letters find other things: the best of them is at the top.
  useLayoutEffect(() => { panel.current?.closest('.side-panel-body')?.scrollTo(0, 0) }, [query])

  const go = (place: Place, thing?: Thing) => {
    const shell = panel.current?.closest('.shell')
    if (!shell) return
    // The way there is that of the project as it is now.
    const now = findPlaces(sources.current!).find((p) => p.id === place.id) ?? place
    const what = thing && (now.things.find((t) => t.id === thing.id) ?? thing)
    const stage = panel.current!.querySelector<HTMLElement>(`[data-place="${CSS.escape(place.id)}"] .find-stage.is-drawn`)
    travel(shell, stage ?? undefined, () => { now.go(); what?.go?.() }, what?.mark)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && chosen && looking) { event.preventDefault(); return go(chosen.place, chosen.thing) }
    const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (by === 0 || !chosen) return
    event.preventDefault()
    const at = hits.findIndex((h) => hitKey(h) === hitKey(chosen))
    const next = hits[(at + by + hits.length) % hits.length]!
    setPicked(hitKey(next))
    panel.current?.querySelector(`[data-hit="${CSS.escape(hitKey(next))}"]`)?.closest('[data-place]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  return (
    <div ref={panel} className="find-panel">
      <div className="find-head">
        <PaletteSearch size="lg" autoFocus inputRef={input} value={typed} onChange={(next) => { kept.current.query = next; setTyped(next); setPicked(undefined) }} onKey={onKey} label="Search the app" placeholder="Find anything" hint={(findKeys.find(Boolean) ?? '').replaceAll('+', ' ')} />
      </div>
      {!looking
        ? (
          <div className="find-map">
            {shown.map((place) => (
              <Button key={place.id} className="find-card" data-place={place.id} title={`Go to ${place.name}`} onClick={() => go(place)}>
                <Stage place={place} draw={draw} marks={NONE} chosen={undefined} />
                <Name place={place} />
              </Button>
            ))}
          </div>
        )
        : hits.length === 0
        ? <ScreenNote>{`Nothing here for “${query.trim()}”.`}</ScreenNote>
        : result.places.map(({ place, things }) => (
          <section key={place.id} className={`find-place ${chosen?.place === place ? 'is-chosen' : ''}`.trim()} data-place={place.id}>
            <Button className="find-card" title={`Go to ${place.name}`} onClick={() => go(place, chosen?.place === place ? chosen.thing : things[0])}>
              <Stage place={place} draw={draw} marks={things} chosen={chosen?.place === place ? chosen.thing.id : undefined} />
              <Name place={place} />
            </Button>
            <div className="find-things">
              {things.map((thing) => {
                const key = hitKey({ place, thing })
                const on = chosen !== undefined && key === hitKey(chosen)
                return (
                  <Button key={thing.id} className={`find-thing ${on ? 'is-on' : ''}`.trim()} data-hit={key} title={thing.about} onPointerMove={() => { if (!on) setPicked(key) }} onClick={() => go(place, thing)}>
                    <span><Marked text={thing.name} words={result.words} /></span><small>{thing.kind}</small><CornerDownLeft aria-hidden="true" />
                  </Button>
                )
              })}
            </div>
          </section>
        ))}
    </div>
  )
})
