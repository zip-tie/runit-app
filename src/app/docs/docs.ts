import { searchIndex } from '../library/search'
import type { SearchIndex } from '../library/search'

/*
 * The docs of the project inside the app: the same pages the website shows (docs/architecture of runit-project, put together by
 * tools/sync-docs.mjs). A place in them is a page and a heading of it.
 */

export interface DocsNode {
  readonly title: string
  /** `firmware/router.html`, or a heading of it: `firmware/sensors.html#climate`. */
  readonly href: string
  readonly note?: string
  readonly planned?: boolean
  readonly children?: readonly DocsNode[]
}

export interface DocsPlace {
  readonly page: string
  readonly id?: string
}

export interface Docs {
  readonly tree: DocsNode
  /** What each page says, as HTML, by its path. */
  readonly pages: Readonly<Record<string, string>>
  /** Of each page its parts, for the search: the heading, its id, the text. */
  readonly index: readonly (readonly [string, ...(readonly [string, string, string])[]])[]
  /** Where the driver of a device type is described, by the type's id. */
  readonly drivers: Readonly<Record<string, DocsPlace>>
  readonly contracts: Readonly<Record<string, DocsPlace>>
  /** The page of each block of a program, by its id. */
  readonly blocks: Readonly<Record<string, DocsPlace>>
  readonly css: string
  readonly scripts: readonly string[]
  /** What runs the simulation of a block, for the pages that have one. */
  readonly simulation: readonly string[]
}

export const placeOf = (href: string): DocsPlace => {
  const [page, id] = href.split('#')
  return { page: page!, ...(id ? { id } : {}) }
}

export const samePlace = (a: DocsPlace, b: DocsPlace): boolean => a.page === b.page && a.id === b.id

/** The places the user has been to, and which of them is shown. */
export interface DocsHistory {
  readonly places: readonly DocsPlace[]
  readonly now: number
}

/** `place` shown after the present one. `from`: where the user came from, when that is not it (a device's page opened in the library). */
export const visited = ({ places, now }: DocsHistory, place: DocsPlace, from?: DocsPlace): DocsHistory => {
  const before = places.slice(0, now + 1)
  if (from && !samePlace(before.at(-1)!, from)) before.push(from)
  // The same place again is a new object: the page scrolls to it once more.
  if (samePlace(before.at(-1)!, place)) return before.length === now + 1 ? { places: places.with(now, place), now } : { places: before, now: before.length - 1 }
  return { places: [...before, place], now: before.length }
}

/** Where a link on `page` leads: a place in the docs, or an address of the web; undefined: nowhere the app shows. */
export const linkOf = (docs: Pick<Docs, 'pages'>, page: string, href: string): DocsPlace | string | undefined => {
  if (/^https:\/\//i.test(href)) return href
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return undefined
  const url = new URL(href, `https://docs.invalid/${page}`)
  const to = decodeURIComponent(url.pathname.slice(1))
  return docs.pages[to] === undefined ? undefined : placeOf(to + decodeURIComponent(url.hash))
}

/** A page nobody has written yet. */
export const isEmptyPage = (docs: Pick<Docs, 'pages'>, page: string): boolean => /<p class="empty">/.test(docs.pages[page] ?? '')

/** The device type a place describes, where that is one alone. */
export const driverAt = ({ drivers }: Pick<Docs, 'drivers'>, place: DocsPlace): string | undefined => {
  const here = Object.entries(drivers).filter(([, at]) => at.id !== undefined && samePlace(at, place))
  return here.length === 1 ? here[0]![0] : undefined
}

/** The entries from the top of the tree to the one that is this place; to its page when the heading has none. */
export const pathTo = (tree: DocsNode, place: DocsPlace): readonly DocsNode[] => {
  const find = (node: DocsNode, wanted: string): readonly DocsNode[] => {
    if (node.href === wanted) return [node]
    for (const child of node.children ?? []) {
      const rest = find(child, wanted)
      if (rest.length > 0) return [node, ...rest]
    }
    return []
  }
  const exact = place.id === undefined ? [] : find(tree, `${place.page}#${place.id}`)
  return exact.length > 0 ? exact : find(tree, place.page)
}

/** The guides on the website's pages: in the app a device's page shows the guide itself, with its drawing. */
const GUIDE = /<!-- guide \w+ -->[\s\S]*?<!-- \/guide -->\n?/g

/** What the page of a driver says of it: the text and drawings, and its settings and commands apart. */
export interface DriverText {
  readonly about: string
  readonly reference: string
}

export const driverText = (docs: Pick<Docs, 'pages' | 'drivers'>, type: string): DriverText | undefined => {
  const place = docs.drivers[type]
  const page = place && docs.pages[place.page]
  if (!page || place.id === undefined) return undefined
  const heading = page.indexOf(`<h2 id="${place.id}"`)
  if (heading < 0) return undefined
  const from = page.indexOf('</h2>', heading) + '</h2>'.length
  const next = page.indexOf('<h2', from)
  const text = page.slice(from, next < 0 ? undefined : next).replace(GUIDE, '')
  // The arrow heads are drawn once a page, in its first drawing.
  const heads = /<defs>[\s\S]*?<\/defs>/.exec(page)?.[0]
  const shared = heads && text.includes('url(#') && !text.includes('<defs>') ? `<svg class="heads" aria-hidden="true">${heads}</svg>` : ''
  const marker = text.search(new RegExp(`<!-- driver (?:\\w+ )*${type}(?: \\w+)* -->`))
  const fold = marker < 0 ? -1 : text.lastIndexOf('<details', marker)
  const end = fold < 0 ? -1 : text.indexOf('</details>', text.indexOf('<!-- /driver -->', marker))
  if (end < 0) return { about: shared + text, reference: '' }
  const after = end + '</details>'.length
  return { about: shared + text.slice(0, fold) + text.slice(after), reference: text.slice(fold, after) }
}

const escaped = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** The page as it is shown: the map of the first one, which the website draws with a script (tree.js, two levels of a layer), is made here. */
export const pageHtml = ({ pages, tree }: Pick<Docs, 'pages' | 'tree'>, page: string): string => {
  const list = (nodes: readonly DocsNode[], levels = 2): string => `<ul>${nodes.map((n) => `<li><a href="${escaped(n.href)}">${escaped(n.title)}</a>${n.children && levels > 1 ? list(n.children, levels - 1) : ''}</li>`).join('')}</ul>`
  const map = (): string => `<div class="box root"><strong>${escaped(tree.title)}</strong></div><ul class="layers">${(tree.children ?? []).map((n) =>
    `<li class="layer"><a class="box" href="${escaped(n.href)}"><strong>${escaped(n.title)}</strong><span>${escaped(n.note ?? '')}</span></a>${list(n.children ?? [])}</li>`).join('')}</ul>`
  return (pages[page] ?? '').replace('<div id="map"></div>', () => `<div id="map">${map()}</div>`)
}

/** A part of a page, as the search finds it. */
export interface DocsPart extends DocsPlace {
  readonly title: string
  readonly pageTitle: string
  readonly text: string
}

export const docsIndex = (index: Docs['index']): SearchIndex<DocsPart> => searchIndex(
  index.flatMap(([page, ...parts]) => parts.map(([title, id, text]): DocsPart => ({ page, ...(id ? { id } : {}), title, pageTitle: parts[0]![0], text }))),
  (part) => [{ text: part.title, weight: part.id === undefined ? 12 : 10 }, { text: part.pageTitle, weight: 3 }, { text: part.text, weight: 2 }],
)
