import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Mark, PlaceView, Thing } from './find'

/*
 * A picture of a place: the very screen of the app, with what the project has now, drawn once as markup. Nothing in it runs: no effect,
 * no question to the board, no listener. What a page writes on itself is read from there (`thingsIn`), so a new setting is found with
 * nothing said about it here.
 */

/** The frame round a place, as large as a window of the app usually is. */
export const PICTURE = { w: 1180, h: 720 }

function Frame({ left, centre, right }: PlaceView) {
  return (
    <div className="find-frame">
      {left && <div className="side-panel left-panel is-open">{left}</div>}
      {centre && <div className="center-column"><div className="main-panel"><div className="main-surface">{centre}</div></div></div>}
      {right && <div className="side-panel right-panel is-open"><div className="side-panel-body">{right}</div></div>}
    </div>
  )
}

/** What the picture must not share with the screen itself: names something is looked up or focused by, and notes for the pointer. */
const OWN = ['id', 'name', 'for', 'autofocus', 'title', 'tabindex', 'draggable']

/** The markup without them; the key of a row (`data-key`) goes by another name, so the screen's own is the one that is found. */
const still = (page: Document): string => {
  for (const el of page.body.querySelectorAll('*')) {
    // A gradient of a drawing goes by its id.
    for (const name of OWN) if (!(name === 'id' && el instanceof SVGElement)) el.removeAttribute(name)
    const key = el.getAttribute('data-key')
    if (key !== null) { el.removeAttribute('data-key'); el.setAttribute('data-was', key) }
  }
  return page.body.innerHTML
}

/** What a page calls its rows and cards. */
const NAMED = '.form-row > label, .ui-card h3, .switch-label'

/** The settings and the cards of a page, by what is written on it, with the note each has for the help mode. */
export const thingsIn = (page: ParentNode): Thing[] => {
  const seen = new Set<string>()
  return [...page.querySelectorAll<HTMLElement>(NAMED)].flatMap((el): Thing[] => {
    const name = el.textContent?.trim() ?? ''
    if (name === '' || seen.has(name)) return []
    seen.add(name)
    const card = el.closest('.ui-card')
    const about = el.closest('[data-help]')?.getAttribute('data-help') ?? card?.querySelector('.ui-card-subhead')?.textContent ?? ''
    return [{ id: `on:${name}`, name, kind: el.tagName === 'H3' ? 'Card' : 'Setting', about, minor: true, mark: { text: name, side: 'centre' } }]
  })
}

export interface Picture {
  readonly html: string
  readonly things: readonly Thing[]
}

/** `round`: the contexts the screens stand in. A screen that cannot be drawn apart has no picture; it is found all the same. */
export const pictureOf = (view: PlaceView, round: (node: ReactNode) => ReactNode, read: boolean): Picture => {
  try {
    const page = new DOMParser().parseFromString(renderToStaticMarkup(round(<Frame {...view} />)), 'text/html')
    return { things: read ? thingsIn(page) : [], html: still(page) }
  } catch (failure) {
    console.warn('No picture of a screen for the search', failure)
    return { html: '', things: [] }
  }
}

const SIDES = { left: '.left-panel', centre: '.center-column', right: '.right-panel' } as const
/** What is lit for a word that is found: all of the row or the card it names. */
const ROW = '.tree-slab-row, .form-row, .ui-card, button, .library-tile'

/** The element of a mark in a picture or on the screen; undefined: it is not there, or not open. */
export const locate = (root: Element, { selector, key, text, side }: Mark): HTMLElement | SVGElement | undefined => {
  const area = (side && root.querySelector(SIDES[side])) ?? root
  // On the screen itself the pictures are not where it is.
  const inPicture = root.closest('.find-stage') !== null
  const isOut = (el: Element) => !inPicture && el.closest('.find-panel') !== null
  const by = selector ?? (key !== undefined ? `[data-key="${CSS.escape(key)}"], [data-was="${CSS.escape(key)}"]` : undefined)
  if (by !== undefined) return [...area.querySelectorAll<HTMLElement>(by)].find((el) => !isOut(el))
  if (text === undefined) return undefined
  const walk = document.createTreeWalker(area, NodeFilter.SHOW_TEXT)
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const el = node.parentElement
    if (!el || node.textContent?.trim() !== text || isOut(el)) continue
    return el.closest<HTMLElement>(ROW) ?? el
  }
  return undefined
}
