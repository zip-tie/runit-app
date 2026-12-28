import { useEffect, useState } from 'react'
import { Copy, Minus, Square, X } from 'lucide-react'
import type { ReactNode } from 'react'
import './WindowBar.css'

/** How near the top edge the pointer brings the bar, px. */
const EDGE = 8
/** WindowBar.css has the same. */
const HEIGHT = 34

/** Whether the bar shows with the pointer at `y`: it comes at the edge and stays while the pointer is on it. */
export const barShown = (was: boolean, y: number): boolean => y <= (was ? HEIGHT : EDGE)

/**
 * The bar of a window without a title bar: hidden until the pointer is at the window's top edge, then over the page. It moves the
 * window and has its buttons. With `tabs` it stays, and shows them in the place of the title.
 */
export function WindowBar({ title, tabs, maximized, onMinimize, onMaximize, onClose }: { title: string; tabs?: ReactNode; maximized: boolean; onMinimize: () => void; onMaximize: () => void; onClose: () => void }) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    // With a button held something is dragged: the bar does not come in its way.
    const move = (event: PointerEvent) => setShown((was) => (event.buttons === 0 ? barShown(was, event.clientY) : was))
    const away = () => setShown(false)
    window.addEventListener('pointermove', move)
    window.addEventListener('blur', away)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('blur', away)
    }
  }, [])
  return (
    <div className={`window-bar ${tabs ? 'is-shown is-pinned' : shown ? 'is-shown' : ''}`.trim()}>
      {tabs}
      <span className="window-bar-title">{!tabs && title}</span>
      <button type="button" tabIndex={-1} className="window-bar-button" aria-label="Minimize" onClick={onMinimize}><Minus aria-hidden="true" /></button>
      <button type="button" tabIndex={-1} className="window-bar-button" aria-label={maximized ? 'Restore' : 'Maximize'} onClick={onMaximize}>{maximized ? <Copy aria-hidden="true" /> : <Square aria-hidden="true" />}</button>
      <button type="button" tabIndex={-1} className="window-bar-button is-close" aria-label="Close" onClick={onClose}><X aria-hidden="true" /></button>
    </div>
  )
}
