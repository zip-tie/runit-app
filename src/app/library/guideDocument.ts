import theme from '@ui/styles/theme.css?inline'
import parts from '../wiring/Wiring.css?inline'
import { FOLLOW_LOOK } from '../appSettings/look'
import { readKeyMessage, tellKeys } from '../shell/keys'
import type { KeyMessage } from '../shell/keys'
import frame from './guideFrame.css?inline'

/*
 * The page an element's guide (guide.html of its package) runs in. The file may come from anyone, so the page is shown in a
 * sandboxed frame with an origin of its own (GuideView.tsx): its styles and scripts reach nothing of the app, and the page's policy
 * lets it load nothing but itself. It gets the theme's colours, the classes of the parts, and these of guideFrame.css: note, warning,
 * tool, flow, label. Its `<figure data-part>` gets the drawing of the part, and what has `data-pin` (a row of a table, a pin of the
 * drawing) lights every other with one of its names (is-lit).
 */

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:"

/** What a guide's page tells the app: how tall it is, a link the user clicked, and the app's keys (tellKeys). */
const BRIDGE = `
addEventListener('DOMContentLoaded', () => {
  new ResizeObserver(() => parent.postMessage({ height: document.body.getBoundingClientRect().height }, '*')).observe(document.body)
})
addEventListener('click', (event) => {
  const href = event.target.closest && event.target.closest('a[href]')?.getAttribute('href')
  if (!href) return
  event.preventDefault()
  if (href.startsWith('#')) document.getElementById(href.slice(1))?.scrollIntoView()
  else parent.postMessage({ open: href }, '*')
})
const light = (names) => {
  for (const el of document.querySelectorAll('[data-pin]')) el.classList.toggle('is-lit', el.getAttribute('data-pin').split(' ').some((name) => names.includes(name)))
}
for (const type of ['mouseover', 'focusin']) addEventListener(type, (event) => light(event.target.closest?.('[data-pin]')?.getAttribute('data-pin').split(' ') ?? []))
addEventListener('DOMContentLoaded', () => { for (const row of document.querySelectorAll('tr[data-pin]')) row.tabIndex = 0 })
for (const type of ['dragover', 'drop']) addEventListener(type, (event) => event.preventDefault())
`

/** No page is taller: a script of a guide cannot stretch the app's page without end. */
const TALLEST = 20000

export type GuideMessage = { readonly height: number } | { readonly open: string } | KeyMessage

/** What came from a guide's page, held to what it may ask: a height, a link to https, or a key of the app. */
export const readGuideMessage = (data: unknown): GuideMessage | undefined => {
  if (typeof data !== 'object' || data === null) return undefined
  const { height, open } = data as { height?: unknown; open?: unknown }
  if (typeof height === 'number' && Number.isFinite(height) && height > 0) return { height: Math.min(Math.ceil(height), TALLEST) }
  if (typeof open === 'string' && /^https:\/\//i.test(open)) return { open }
  return readKeyMessage(data)
}

/** Where a guide asks for the drawing of its part. */
const PART_FIGURE = /<figure\s+data-part\s*>/i

/** Whether the guide shows the part itself, so the page beside it has no need to. */
export const showsPart = (html: string): boolean => PART_FIGURE.test(html)

const dataUrl = (name: string, bytes: Uint8Array): string => {
  const kind = name.endsWith('.svg') ? 'svg+xml' : name.endsWith('.jpg') ? 'jpeg' : name.slice(name.lastIndexOf('.') + 1)
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return `data:image/${kind};base64,${btoa(text)}`
}

/** The whole page of a guide, with the package's pictures inside it. */
export const guideDocument = (html: string, pictures: Readonly<Record<string, Uint8Array>> | undefined, look: string, drawing = ''): string => {
  const body = html.replace(/(\ssrc\s*=\s*)(["'])(.*?)\2/gi, (whole, attribute: string, quote: string, name: string) => {
    const bytes = pictures?.[name]
    return bytes ? `${attribute}${quote}${dataUrl(name, bytes)}${quote}` : whole
  }).replace(PART_FIGURE, (figure) => figure + drawing)
  return `<!doctype html><html${look ? ` class="${look}"` : ''}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><style>${theme}${parts}${frame}</style><script>${BRIDGE}${FOLLOW_LOOK}${tellKeys()}</script></head><body>${body}</body></html>`
}
