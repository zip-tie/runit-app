import { useEffect, useMemo, useRef, useState } from 'react'
import { rootLook } from '../appSettings/look'
import { pressKey } from '../shell/keys'
import type { Docs } from './docs'
import { docsDocument, readDocsMessage } from './docsDocument'
import './Docs.css'

/**
 * HTML of the docs in a frame of its own. A whole page fills its place and scrolls in it, `show` is the heading it opens on; a `part`
 * is as tall as it needs. `onLink`: a link was clicked, as the page writes it.
 */
export function DocsFrame({ docs, html, title, part = false, show, onLink }: { docs: Docs; html: string; title: string; part?: boolean; show?: { readonly id?: string }; onLink: (href: string) => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(0)
  const page = useMemo(() => docsDocument(docs, html, { look: rootLook(), part }), [docs, html, part])
  const latest = useRef(onLink)
  latest.current = onLink
  const go = () => { if (show) frame.current?.contentWindow?.postMessage({ show: show.id ?? '' }, '*') }

  useEffect(() => {
    const told = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const message = readDocsMessage(event.data)
      if (!message) return
      if ('height' in message) setHeight(message.height)
      else if ('chord' in message) pressKey(message)
      else latest.current(message.link)
    }
    const theme = new MutationObserver(() => frame.current?.contentWindow?.postMessage({ look: rootLook() }, '*'))
    window.addEventListener('message', told)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => {
      window.removeEventListener('message', told)
      theme.disconnect()
    }
  }, [])
  // Another heading of the same page; a new page goes there once it is loaded.
  useEffect(go, [show]) // eslint-disable-line react-hooks/exhaustive-deps

  return <iframe ref={frame} className={`docs-frame ${part ? 'is-part' : ''}`.trim()} title={title} sandbox="allow-scripts" srcDoc={page} onLoad={go} {...(part ? { style: { height } } : {})} />
}
