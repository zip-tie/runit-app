import { useEffect, useRef, useState } from 'react'
import { TabStrip } from '@ui/components'
import { WindowBar } from '@ui/layout/WindowBar'
import { desktop } from './desktop'
import type { ViewTab } from './boards/boardTabs'
import { watchTabs } from './shell/keys'
import { errorsNotRead, viewLook } from './shell/ViewTabs'
import { pages, usePages } from './pages/pages'

/** A board of the project with a tab (boards/boardTabs.ts); the first is the app's own and stays. */
export interface BoardTab {
  readonly id: number
  readonly name: string
  /** Another board is the connected one. */
  readonly behind: boolean
  /** Its errors that are not read. */
  readonly unread: number
  /** Its views with a tab of their own. */
  readonly views: readonly ViewTab[]
}

/** The bar of the desktop app's window, with a tab for each open board, its views opened apart, and each open page of the web; nothing in a browser. */
export function WindowControls({ boards, board, view, onBoard, onCloseBoard, onView, onCloseView }: {
  boards: readonly BoardTab[]
  /** The board shown, and the tab of its view when that is on. */
  board: number
  view?: number | undefined
  onBoard: (id: number) => void
  onCloseBoard: (id: number) => void
  onView: (tab: ViewTab) => void
  onCloseView: (id: number) => void
}) {
  const bridge = desktop?.window
  const { open, shown } = usePages()
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    if (!bridge) return
    void bridge.isMaximized().then(setMaximized, () => undefined)
    return bridge.onMaximized(setMaximized)
  }, [bridge])
  const step = useRef<(by: 1 | -1) => boolean>(() => false)
  useEffect(() => watchTabs((by) => step.current(by)), [])
  if (!bridge) return null
  const tabs = [
    ...boards.flatMap((b, i) => {
      const tone = b.behind ? { tone: 'other' as const } : {}
      const alert = b.unread > 0 ? { alert: true } : {}
      const about = [...(b.behind ? ['not the connected board'] : []), ...(b.unread > 0 ? [errorsNotRead(b.unread)] : [])].join(', ')
      return [
        { id: `board-${b.id}`, name: b.name, closes: i > 0, ...tone, ...alert, ...(about ? { title: `${b.name}: ${about}` } : {}), onChange: () => onBoard(b.id), onClose: () => onCloseBoard(b.id) },
        ...b.views.map((v) => {
          const { icon: Icon, title } = viewLook(v.view)
          const name = v.profile ? `${title}, profile` : title
          return { id: `view-${v.id}`, name, icon: <Icon aria-hidden="true" />, sub: true, closes: true, ...tone, ...(v.view === 'Console' ? alert : {}), title: `${b.name}: ${name}`, onChange: () => onView(v), onClose: () => onCloseView(v.id) }
        }),
      ]
    }),
    ...open.map((p) => ({ id: `page-${p.id}`, name: p.title, title: p.about ?? p.url, closes: true, onChange: () => pages.show(p.id), onClose: () => pages.close(p.id) })),
  ]
  const at = (id: string) => tabs.find((t) => t.id === id)
  const value = shown !== undefined ? `page-${shown}` : view !== undefined ? `view-${view}` : `board-${board}`
  step.current = (by) => {
    if (tabs.length < 2) return false
    tabs[(tabs.findIndex((t) => t.id === value) + by + tabs.length) % tabs.length]!.onChange()
    return true
  }
  // Called with nothing: a click's event does not pass the bridge.
  return (
    <WindowBar title="runIT" maximized={maximized} onMinimize={() => bridge.minimize()} onMaximize={() => bridge.maximize()} onClose={() => bridge.close()}
      tabs={tabs.length > 1 && (
        <TabStrip label="Open boards, views and pages" value={value}
          tabs={tabs} onChange={(id) => at(id)?.onChange()} onClose={(id) => at(id)?.onClose()} />
      )} />
  )
}
