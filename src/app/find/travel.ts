import { flushSync } from 'react-dom'
import type { Mark } from './find'
import { locate } from './picture'

/* The way from the search to what it found: its picture grows into the screen itself, and the thing is lit there for a moment. */

const NAME = 'find-place'
/** A screen comes up in a few frames; one that reads something first, later. */
const LOOK_FOR_MS = 1500
const still = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Lights the thing on the screen of `shell` once it is there, in sight. */
const light = (shell: Element, mark: Mark): void => {
  const until = performance.now() + LOOK_FOR_MS
  const look = () => {
    const el = locate(shell, mark)
    if (!el || el.getClientRects().length === 0) {
      if (performance.now() < until) requestAnimationFrame(look)
      return
    }
    el.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' })
    const ring = document.createElement('i')
    ring.className = 'find-ring'
    shell.append(ring)
    const follow = () => {
      if (!ring.isConnected) return
      const { left, top, width, height } = el.getBoundingClientRect()
      Object.assign(ring.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })
      requestAnimationFrame(follow)
    }
    follow()
    ring.addEventListener('animationend', () => ring.remove())
  }
  requestAnimationFrame(look)
}

/** `go` shows the place; `stage`: its picture, which it grows out of. */
export const travel = (shell: Element, stage: HTMLElement | undefined, go: () => void, mark: Mark | undefined): void => {
  const then = () => { if (mark) light(shell, mark) }
  if (!stage || still() || typeof document.startViewTransition !== 'function') {
    go()
    return then()
  }
  stage.style.viewTransitionName = NAME
  let screen: HTMLElement | null = null
  const way = document.startViewTransition(() => {
    stage.style.viewTransitionName = ''
    flushSync(go)
    screen = shell.querySelector<HTMLElement>('.center-column')
    if (screen) screen.style.viewTransitionName = NAME
  })
  void way.finished.finally(() => { if (screen) screen.style.viewTransitionName = '' })
  void way.updateCallbackDone.then(then, then)
}
