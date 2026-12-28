import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft, ArrowRight, ExternalLink, RotateCw } from 'lucide-react'
import { ScreenNote } from '@ui/components'
import { desktop } from '../desktop'
import { ToolbarButton } from '../shell/ToolbarButton'
import { hostOf, pages, usePages } from './pages'
import type { WebPage } from './pages'
import './Pages.css'

/* The main screen with the open pages of the web over it, the one whose tab is on (WindowControls.tsx) in sight. A page takes the whole of it: its
 * own bar is in the place of the screen's. */

/** What the app uses of Electron's <webview>. */
interface WebView extends HTMLElement {
  canGoBack(): boolean
  canGoForward(): boolean
  goBack(): void
  goForward(): void
  reload(): void
  getURL(): string
}
interface Place { readonly url: string; readonly back: boolean; readonly forward: boolean }
/** A load the user or the page itself broke off is no failure (net::ERR_ABORTED). */
const ABORTED = -3

function PageView({ page, shown }: { page: WebPage; shown: boolean }) {
  const view = useRef<WebView>(null)
  const [at, setAt] = useState<Place>({ url: page.url, back: false, forward: false })
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState<string>()

  useEffect(() => {
    const frame = view.current!
    const moved = () => setAt({ url: frame.getURL(), back: frame.canGoBack(), forward: frame.canGoForward() })
    const events: Readonly<Record<string, (event: Event) => void>> = {
      'did-start-loading': () => { setLoading(true); setFailed(undefined) },
      'did-stop-loading': () => { setLoading(false); moved() },
      'did-navigate': moved,
      'did-navigate-in-page': moved,
      'page-title-updated': (event) => pages.describe(page.id, (event as Event & { title: string }).title),
      'did-fail-load': (event) => {
        const { errorCode, errorDescription, isMainFrame } = event as Event & { errorCode: number; errorDescription: string; isMainFrame: boolean }
        if (isMainFrame && errorCode !== ABORTED) setFailed(errorDescription)
      },
    }
    for (const [name, handler] of Object.entries(events)) frame.addEventListener(name, handler)
    return () => { for (const [name, handler] of Object.entries(events)) frame.removeEventListener(name, handler) }
  }, [page.id])

  return (
    <div className={`main-panel web-page ${shown ? '' : 'is-away'}`.trim()}>
      <div className="main-action-bar" role="toolbar" aria-label="Page actions">
        <ToolbarButton label="Back" title="Back" disabled={!at.back} onClick={() => view.current?.goBack()}><ArrowLeft aria-hidden="true" /></ToolbarButton>
        <ToolbarButton label="Forward" title="Forward" disabled={!at.forward} onClick={() => view.current?.goForward()}><ArrowRight aria-hidden="true" /></ToolbarButton>
        <ToolbarButton label="Load again" title="Load again" onClick={() => view.current?.reload()}><RotateCw aria-hidden="true" /></ToolbarButton>
        <span className="web-page-address" title={at.url}>{at.url}</span>
        <ToolbarButton label="Open in the browser" title="Open in your browser" onClick={() => desktop?.pages?.outside(at.url)}><ExternalLink aria-hidden="true" /></ToolbarButton>
      </div>
      <div className={`web-page-load ${loading ? 'is-loading' : ''}`.trim()} />
      <div className="web-page-body">
        <webview ref={view as never} src={page.url} />
        {failed && <div className="web-page-failed"><ScreenNote>{hostOf(at.url)} did not open ({failed}).</ScreenNote></div>}
      </div>
    </div>
  )
}

/** `place`: where in the app the user is; going elsewhere shows the app. `active`: this board's workspace is the one shown. */
export function PagesFrame({ active, place, children }: { active: boolean; place: string; children: ReactNode }) {
  const { open, shown } = usePages()
  const before = useRef(place)
  useEffect(() => {
    if (before.current === place) return
    before.current = place
    if (active) pages.show(undefined)
  }, [place, active])
  useEffect(() => {
    if (!active || !desktop?.pages) return
    const stop = [desktop.pages.onOpen((url) => pages.open(url)), desktop.pages.onClose(() => pages.close())]
    return () => { for (const end of stop) end() }
  }, [active])

  const here = active && open.length > 0
  return (
    <div className="pages-frame">
      <div className={`pages-app ${here && shown !== undefined ? 'is-away' : ''}`.trim()}>{children}</div>
      {here && open.map((p) => <PageView key={p.id} page={p} shown={p.id === shown} />)}
    </div>
  )
}
