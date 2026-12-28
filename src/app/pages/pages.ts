import { useSyncExternalStore } from 'react'
import { desktop } from '../desktop'

/*
 * The pages of the web open in the app: a tab each in the window's bar (WindowControls.tsx), the app itself the first one, and the page over the main screen (PagesFrame.tsx). They are the
 * window's, whatever board is shown.
 */

export interface WebPage {
  readonly id: number
  /** What it was opened with; where its links led since is the tab's own (PagesFrame.tsx). */
  readonly url: string
  readonly title: string
  /** The title the page gives itself, once it has. */
  readonly about?: string
}

export interface Pages {
  readonly open: readonly WebPage[]
  /** The page shown; absent: the app. */
  readonly shown?: number
}

export const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export const pagesStore = () => {
  let state: Pages = { open: [] }
  let next = 1
  const listeners = new Set<() => void>()
  const change = (open: readonly WebPage[], shown: number | undefined) => {
    state = { open, ...(shown !== undefined ? { shown } : {}) }
    for (const listener of listeners) listener()
  }
  return {
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    /** Shows the address: the tab opened with it, else a new one. */
    open: (url: string, title = hostOf(url)) => {
      const there = state.open.find((p) => p.url === url)
      if (there) return change(state.open, there.id)
      const page = { id: next++, url, title }
      change([...state.open, page], page.id)
    },
    describe: (id: number, about: string) => change(state.open.map((p) => (p.id === id ? { ...p, about } : p)), state.shown),
    /** `undefined` shows the app. */
    show: (id: number | undefined) => { if (id !== state.shown) change(state.open, id) },
    /** The tab at its place is shown next, the app after the last one. */
    close: (id: number | undefined = state.shown) => {
      const at = state.open.findIndex((p) => p.id === id)
      if (at < 0) return
      const open = state.open.filter((p) => p.id !== id)
      change(open, state.shown === id ? (open[at] ?? open[at - 1])?.id : state.shown)
    },
  }
}

export const pages = pagesStore()
export const usePages = (): Pages => useSyncExternalStore(pages.subscribe, pages.state)

/** Opens an address for the user: in a tab of the desktop app; in a browser, in its own. */
export const openPage = (url: string, title?: string): void => {
  if (desktop?.pages) pages.open(url, title)
  else window.open(url, '_blank', 'noopener,noreferrer')
}
