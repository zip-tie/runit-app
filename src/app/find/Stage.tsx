import type { ReactNode } from 'react'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { closeUp, whole } from './find'
import type { Box, Mark, Place } from './find'
import { locate, PICTURE } from './picture'
import type { Picture } from './picture'

/*
 * The picture of a place with a camera over it: from far it shows where in the place the found things are, and it goes near the one that
 * is chosen.
 */

/** The markup of a picture: drawn once, however the camera moves. */
const Markup = memo(function Markup({ html }: { html: string }) {
  return <div className="find-picture" inert dangerouslySetInnerHTML={{ __html: html }} />
})

/** Where an element is in the picture; undefined: a list it is in hides it. */
const boxOf = (el: Element, world: Element): Box | undefined => {
  const at = world.getBoundingClientRect()
  const scale = at.width / PICTURE.w
  let { left, top, right, bottom } = el.getBoundingClientRect()
  for (let up = el.parentElement; up && up !== world; up = up.parentElement) {
    if (getComputedStyle(up).overflowY === 'visible') continue
    const edge = up.getBoundingClientRect()
    left = Math.max(left, edge.left); right = Math.min(right, edge.right)
    top = Math.max(top, edge.top); bottom = Math.min(bottom, edge.bottom)
  }
  return right - left < 1 || bottom - top < 1 ? undefined : { x: (left - at.left) / scale, y: (top - at.top) / scale, w: (right - left) / scale, h: (bottom - top) / scale }
}

/** Turns the lists the element is in until it is in their middle; nothing outside the picture moves. */
const turnTo = (el: Element, world: Element): void => {
  for (let up = el.parentElement; up && up !== world; up = up.parentElement) {
    if (up.scrollHeight <= up.clientHeight || getComputedStyle(up).overflowY === 'visible') continue
    const scale = up.getBoundingClientRect().height / up.offsetHeight || 1
    const [row, list] = [el.getBoundingClientRect(), up.getBoundingClientRect()]
    up.scrollTop += (row.top + row.height / 2 - list.top - list.height / 2) / scale
  }
}

/** How long a stage is in sight before its picture is put there, ms: one that only flashes by while a word is typed never is. */
const STAYS_MS = 90

export const Stage = memo(function Stage({ place, draw, marks, chosen }: {
  place: Place
  draw: (place: Place) => Picture
  /** What was found in it, the best first. */
  marks: readonly { readonly id: string; readonly mark: Mark }[]
  /** The one the camera is on; none: it shows the whole. */
  chosen: string | undefined
}) {
  const stage = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [boxes, setBoxes] = useState<ReadonlyMap<string, Box>>(new Map())
  const [html, setHtml] = useState<string>()
  // Only what is seen, or about to be, is drawn.
  const latest = useRef({ place, draw })
  latest.current = { place, draw }
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(timer)
      if (entry!.isIntersecting) timer = setTimeout(() => { observer.disconnect(); setHtml(latest.current.draw(latest.current.place).html) }, STAYS_MS)
    }, { rootMargin: '120px 0px' })
    observer.observe(stage.current!)
    return () => { clearTimeout(timer); observer.disconnect() }
  }, [])
  const { alive } = place
  useLayoutEffect(() => {
    const el = stage.current!
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const [living, setLiving] = useState<ReactNode>()
  useLayoutEffect(() => { if (html && alive) setLiving(alive(world.current!)) }, [html]) // eslint-disable-line react-hooks/exhaustive-deps
  const wanted = marks.map((m) => m.id).join()
  useLayoutEffect(() => {
    const root = world.current
    if (!root || !html) return
    const lit = marks.flatMap(({ id, mark }) => { const el = locate(root, mark); return el ? [{ id, el }] : [] })
    const first = lit.find((l) => l.id === chosen) ?? lit[0]
    if (first) turnTo(first.el, root)
    setBoxes(new Map(lit.flatMap(({ id, el }) => { const box = boxOf(el, root); return box ? [[id, box] as const] : [] })))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, wanted, chosen])
  const near = chosen === undefined ? undefined : boxes.get(chosen)
  const camera = size.w === 0 ? { x: 0, y: 0, zoom: 1 } : near ? closeUp(size, PICTURE, near) : whole(size, PICTURE)
  return (
    <div ref={stage} className={`find-stage ${html ? 'is-drawn' : ''} ${near ? 'is-near' : ''}`.trim()} aria-hidden="true">
      <div ref={world} className="find-world" style={{ width: PICTURE.w, height: PICTURE.h, transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`, '--near': camera.zoom } as React.CSSProperties}>
        {html && <Markup html={html} />}
        {living}
        {[...boxes].map(([id, { x, y, w, h }]) => <i key={id} className={`find-light ${id === chosen ? 'is-chosen' : ''}`.trim()} style={{ left: x, top: y, width: w, height: h }} />)}
      </div>
    </div>
  )
})
