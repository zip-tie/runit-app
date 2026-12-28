import theme from '@ui/styles/theme.css?inline'
import frame from './docsFrame.css?inline'
import { FOLLOW_LOOK } from '../appSettings/look'
import { readKeyMessage, tellKeys } from '../shell/keys'
import type { KeyMessage } from '../shell/keys'
import type { Docs } from './docs'

/*
 * The page of the docs in its frame (DocsFrame.tsx), sandboxed as a guide's is (library/guideDocument.ts): the styles and scripts of
 * the docs are the website's, and docsFrame.css gives them the app's colours. A link is the app's to follow.
 */

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:"

/** The headings get their ids by the same rule as on the website (tree.js, nameHeadings); a link into a fold opens it. */
const BRIDGE = `
addEventListener('DOMContentLoaded', () => {
  const main = document.querySelector('main')
  for (const heading of main.querySelectorAll('h2, h3, h4, summary')) {
    if (heading.id || heading.parentElement.id) continue
    const name = heading.textContent.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    let id = name
    for (let number = 2; document.getElementById(id); number++) id = name + '-' + number
    heading.id = id
  }
  new ResizeObserver(() => parent.postMessage({ height: document.body.getBoundingClientRect().height }, '*')).observe(document.body)
})
const show = (id) => {
  const target = id && document.getElementById(id)
  if (!target) return scrollTo(0, 0)
  for (let fold = target.closest('details'); fold; fold = fold.parentElement.closest('details')) fold.open = true
  target.scrollIntoView()
}
addEventListener('click', (event) => {
  const href = event.target.closest && event.target.closest('a[href]')?.getAttribute('href')
  if (!href) return
  event.preventDefault()
  parent.postMessage({ link: href }, '*')
})
addEventListener('message', (event) => {
  if (event.source !== parent) return
  if (typeof event.data?.show === 'string') show(event.data.show)
})
for (const type of ['dragover', 'drop']) addEventListener(type, (event) => event.preventDefault())
`

const TALLEST = 60000

export type DocsMessage = { readonly height: number } | { readonly link: string } | KeyMessage

export const readDocsMessage = (data: unknown): DocsMessage | undefined => {
  if (typeof data !== 'object' || data === null) return undefined
  const { height, link } = data as { height?: unknown; link?: unknown }
  if (typeof height === 'number' && Number.isFinite(height) && height > 0) return { height: Math.min(Math.ceil(height), TALLEST) }
  return typeof link === 'string' ? { link } : readKeyMessage(data)
}

/** `part`: a piece of a page inside a page of the app, as wide as there is room. */
export const docsDocument = ({ css, scripts, simulation }: Pick<Docs, 'css' | 'scripts' | 'simulation'>, html: string, { look, part = false }: { look: string; part?: boolean }): string => {
  const classes = [look, part ? 'is-part' : ''].filter(Boolean).join(' ')
  return `<!doctype html><html${classes ? ` class="${classes}"` : ''}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><style>${css}</style><style>${theme}</style><style>${frame}</style>${[BRIDGE, FOLLOW_LOOK, tellKeys(), ...scripts, ...(html.includes('<figure class="sim"') ? simulation : [])].map((s) => `<script>${s}</script>`).join('')}</head><body><main>${html}</main></body></html>`
}
