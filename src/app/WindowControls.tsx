import { useEffect, useState } from 'react'
import { TabStrip } from '@ui/components'
import { WindowBar } from '@ui/layout/WindowBar'
import { desktop } from './desktop'
import { pages, usePages } from './pages/pages'

/** The bar of the desktop app's window, with a tab for the app and each open page of the web; nothing in a browser. */
export function WindowControls() {
  const bridge = desktop?.window
  const { open, shown } = usePages()
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    if (!bridge) return
    void bridge.isMaximized().then(setMaximized, () => undefined)
    return bridge.onMaximized(setMaximized)
  }, [bridge])
  if (!bridge) return null
  // Called with nothing: a click's event does not pass the bridge.
  return (
    <WindowBar title="runIT" maximized={maximized} onMinimize={() => bridge.minimize()} onMaximize={() => bridge.maximize()} onClose={() => bridge.close()}
      tabs={open.length > 0 && (
        <TabStrip label="Open pages" value={shown ?? 0} onChange={(id) => pages.show(id === 0 ? undefined : id)} onClose={pages.close}
          tabs={[{ id: 0, name: 'runIT' }, ...open.map((p) => ({ id: p.id, name: p.title, title: p.about ?? p.url, closes: true }))]} />
      )} />
  )
}
