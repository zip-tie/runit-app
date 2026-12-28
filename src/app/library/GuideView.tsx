import { useEffect, useMemo, useRef, useState } from 'react'
import { openPage } from '../pages/pages'
import { rootLook } from '../appSettings/look'
import { pressKey } from '../shell/keys'
import { guideDocument, readGuideMessage } from './guideDocument'

/* A package's guide in its frame (guideDocument.ts): as tall as its page, so the app's page scrolls and the frame does not. */


export function GuideView({ title, html, pictures, drawing }: { title: string; html: string; pictures?: Readonly<Record<string, Uint8Array>> | undefined; drawing?: string | undefined }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(0)
  const page = useMemo(() => guideDocument(html, pictures, rootLook(), drawing), [html, pictures, drawing])

  useEffect(() => {
    const told = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const message = readGuideMessage(event.data)
      if (!message) return
      if ('height' in message) setHeight(message.height)
      // Only for a click or a key of the user: a script cannot open a page or press a key by itself.
      else if (navigator.userActivation?.isActive === false) return
      else if ('chord' in message) pressKey(message)
      else openPage(message.open)
    }
    const theme = new MutationObserver(() => frame.current?.contentWindow?.postMessage({ look: rootLook() }, '*'))
    window.addEventListener('message', told)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => {
      window.removeEventListener('message', told)
      theme.disconnect()
    }
  }, [])

  return <iframe ref={frame} className="library-guide" title={title} sandbox="allow-scripts" srcDoc={page} style={{ height }} />
}
