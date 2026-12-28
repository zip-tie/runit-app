import { useEffect, useState } from 'react'
import { TabStrip } from '@ui/components'
import { WindowBar } from '@ui/layout/WindowBar'
import { desktop } from './desktop'
import { pages, usePages } from './pages/pages'

/** A board of the project with a tab (boards/boardTabs.ts); the first is the app's own and stays. */
export interface BoardTab {
  readonly id: number
  readonly name: string
  /** Another board is the connected one. */
  readonly behind: boolean
}

/** The bar of the desktop app's window, with a tab for each open board and each open page of the web; nothing in a browser. */
export function WindowControls({ boards, board, onBoard, onCloseBoard }: { boards: readonly BoardTab[]; board: number; onBoard: (id: number) => void; onCloseBoard: (id: number) => void }) {
  const bridge = desktop?.window
  const { open, shown } = usePages()
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    if (!bridge) return
    void bridge.isMaximized().then(setMaximized, () => undefined)
    return bridge.onMaximized(setMaximized)
  }, [bridge])
  if (!bridge) return null
  const pageOf = (tab: string) => open.find((p) => `page-${p.id}` === tab)
  const boardOf = (tab: string) => boards.find((b) => `board-${b.id}` === tab)
  // Called with nothing: a click's event does not pass the bridge.
  return (
    <WindowBar title="runIT" maximized={maximized} onMinimize={() => bridge.minimize()} onMaximize={() => bridge.maximize()} onClose={() => bridge.close()}
      tabs={open.length + boards.length > 1 && (
        <TabStrip label="Open boards and pages" value={shown === undefined ? `board-${board}` : `page-${shown}`}
          onChange={(tab) => { const page = pageOf(tab); if (page) pages.show(page.id); else onBoard(boardOf(tab)!.id) }}
          onClose={(tab) => { const page = pageOf(tab); if (page) pages.close(page.id); else onCloseBoard(boardOf(tab)!.id) }}
          tabs={[
            ...boards.map((b, i) => ({ id: `board-${b.id}`, name: b.name, closes: i > 0, ...(b.behind ? { tone: 'other' as const, title: `${b.name}: not the connected board` } : {}) })),
            ...open.map((p) => ({ id: `page-${p.id}`, name: p.title, title: p.about ?? p.url, closes: true })),
          ]} />
      )} />
  )
}
