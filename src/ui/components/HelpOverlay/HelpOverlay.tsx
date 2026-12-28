import { useEffect, useState } from 'react'
import { inSight } from '../../inSight'
import './HelpOverlay.css'

/** An element marked for help: where it is on the screen now, and the text it carries (`data-help`). */
interface Mark { readonly text: string; readonly top: number; readonly left: number; readonly width: number; readonly height: number }

/** What has help: an element with a `data-help` text, and a button with a title (the Help button itself is left out). */
const HELPED = '.shell [data-help], .shell button[title]'

/** The elements that have help and are on the screen now, as much of each as its panel shows, in the order of the page. */
const measure = (): Mark[] =>
  [...document.querySelectorAll<HTMLElement>(HELPED)].flatMap((el) => {
    // What takes no clicks (a picture of a screen) is not explained: the screen itself is.
    if (el.classList.contains('help-toggle') || el.closest('.help-overlay, [inert]')) return []
    // A control inside a form row is explained by that row.
    if (!el.hasAttribute('data-help') && el.closest('.form-row[data-help]')) return []
    const text = (el.dataset.help ?? el.getAttribute('title') ?? '').trim()
    const r = text ? inSight(el) : undefined
    const shown = r && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
    return shown ? [{ text, top: r.top, left: r.left, width: r.right - r.left, height: r.bottom - r.top }] : []
  })

/**
 * Help mode: each element of the shell that has help is outlined. A click on an outline shows its text beside it, and
 * a click elsewhere (or Escape) hides it. While help mode is on, the screen does not take clicks: an outline or the text is the
 * only thing a click reaches, and the Help button itself (`.help-toggle`) still turns it off.
 */
export function HelpOverlay({ on }: { on: boolean }) {
  const [marks, setMarks] = useState<readonly Mark[]>([])
  const [open, setOpen] = useState<string | undefined>()
  useEffect(() => {
    if (!on) return
    // Measured on a timer as well: a screen can change without a resize, and an unchanged list is not set again.
    let last = ''
    const update = () => {
      const next = measure()
      const key = JSON.stringify(next)
      if (key !== last) { last = key; setMarks(next) }
    }
    update()
    const timer = window.setInterval(update, 250)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [on])
  useEffect(() => {
    if (!on) return
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(undefined) }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [on])
  if (!on) return null
  const shown = marks.find((mark) => mark.text === open)
  return (
    <div className="help-overlay">
      <div className="help-catch" onClick={() => setOpen(undefined)} />
      {marks.map((mark, i) => (
        <button key={`${i}:${mark.text}`} type="button" className={`help-box ${mark.text === open ? 'is-open' : ''}`} aria-label={mark.text} aria-expanded={mark.text === open}
          style={{ top: mark.top, left: mark.left, width: mark.width, height: mark.height }}
          onClick={() => setOpen(mark.text === open ? undefined : mark.text)} />
      ))}
      {shown && <HelpCard mark={shown} />}
    </div>
  )
}

/** The room the text needs above or below its element, px. */
const CARD_ROOM = 200

/** The text of a marked element, beside it: on the side with more room, or in it when it takes most of the window (a canvas). */
function HelpCard({ mark }: { mark: Mark }) {
  const above = mark.top
  const below = innerHeight - mark.top - mark.height
  const at = Math.max(above, below) < CARD_ROOM ? { top: Math.max(8, mark.top + 8) } : above > below ? { bottom: innerHeight - mark.top + 8 } : { top: mark.top + mark.height + 8 }
  return <div className="help-card" role="note" style={{ left: Math.max(8, Math.min(mark.left, innerWidth - 316)), ...at }}>{mark.text}</div>
}
