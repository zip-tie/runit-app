import { SVG_ATTRIBUTES, SVG_TAGS } from '@ui/markup'

/*
 * The guide of an element (guide.html of its package) as a tree the app draws itself. The file may come from anyone: nothing of it
 * reaches the page but the elements and attributes below, a link goes to https only, and a picture is one of the package's.
 */

export interface GuideElement {
  readonly tag: string
  readonly attributes: Readonly<Record<string, string>>
  readonly children: readonly GuideNode[]
}
export type GuideNode = string | GuideElement

const HTML_TAGS = ['h1', 'h2', 'h3', 'p', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'code', 'pre', 'strong', 'em', 'a', 'img', 'figure', 'figcaption', 'section', 'div', 'span', 'br', 'hr', 'details', 'summary', 'dl', 'dt', 'dd', 'kbd', 'sub', 'sup']
const TAGS = new Set<string>([...HTML_TAGS, ...SVG_TAGS])
const ATTRIBUTES = new Map<string, string>([...SVG_ATTRIBUTES, 'href', 'src', 'alt', 'title', 'colspan', 'rowspan', 'open', 'lang'].map((name) => [name.toLowerCase(), name]))
/** Those with nothing in them. */
const EMPTY = new Set(['br', 'hr', 'img'])
/** Where a line break between the elements is no text. */
const NO_TEXT = new Set(['table', 'thead', 'tbody', 'tr', 'ul', 'ol', 'dl', 'svg', 'g'])
/** The looks the app has for a guide; another class is left out. */
const CLASS = /^(note|warning|label|part-[a-z]+)$/

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', deg: '°', micro: 'µ', ohm: 'Ω', times: '×', plusmn: '±', ndash: '\u2013', mdash: '\u2014', hellip: '…', rarr: '→', larr: '←' }
const plain = (text: string): string => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
  if (!name.startsWith('#')) return ENTITIES[name] ?? whole
  const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
})

const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^"'<>]|"[^"]*"|'[^']*')*)>|[^<]+|</g
const ATTRIBUTE = /([a-zA-Z][a-zA-Z0-9-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g

const attributesOf = (text: string): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const [, raw, a, b, c] of text.matchAll(ATTRIBUTE)) {
    const name = ATTRIBUTES.get(raw!.toLowerCase())
    if (name === undefined) continue
    const value = plain(a ?? b ?? c ?? '')
    if (name === 'href' && !/^https:\/\//i.test(value)) continue
    if (name === 'class') {
      const known = value.split(/\s+/).filter((word) => CLASS.test(word))
      if (known.length > 0) out.class = known.join(' ')
    } else out[name] = value
  }
  return out
}

/** What is in a tag that is not allowed is read as if the tag were not there; what is in one of these goes with it. */
const DROPPED = new Set(['script', 'style', 'template', 'iframe', 'object', 'head', 'title'])

export const readGuide = (html: string): GuideNode[] => {
  interface Open { readonly tag: string; readonly attributes: Record<string, string>; readonly children: GuideNode[] }
  const root: Open = { tag: '', attributes: {}, children: [] }
  const open: Open[] = [root]
  let dropping: string | undefined
  for (const [text, end, rawTag, attributes = ''] of html.matchAll(TOKEN)) {
    const tag = rawTag?.toLowerCase()
    if (dropping !== undefined) {
      if (end === '/' && tag === dropping) dropping = undefined
      continue
    }
    const into = open.at(-1)!
    if (tag === undefined) {
      if (text.startsWith('<!--') || (NO_TEXT.has(into.tag) && text.trim() === '')) continue
      into.children.push(plain(text))
    } else if (DROPPED.has(tag)) {
      if (end !== '/' && !attributes.endsWith('/')) dropping = tag
    } else if (!TAGS.has(tag)) {
      continue
    } else if (end === '/') {
      const at = open.findLastIndex((o) => o.tag === tag)
      if (at > 0) open.length = at
    } else {
      const element: Open = { tag, attributes: attributesOf(attributes), children: [] }
      into.children.push(element)
      if (!EMPTY.has(tag) && !attributes.endsWith('/')) open.push(element)
    }
  }
  return root.children
}

/** The guide without its title, which the page has already. */
export const guideBody = (nodes: readonly GuideNode[]): GuideNode[] => nodes.filter((n) => typeof n === 'string' ? n.trim() !== '' : n.tag !== 'h1')
