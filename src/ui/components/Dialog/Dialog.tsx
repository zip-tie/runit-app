import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { nextFocus } from './focusTrap'
import './Dialog.css'

const CONTROLS = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'

/**
 * A question the screen waits on: its content (a Card) over everything, which takes no click until it is answered. The focus is
 * moved into it (on the box, so a key typed elsewhere answers nothing), Tab stays in it, and it goes back when the dialog closes.
 * `onCancel`: the way out that changes nothing, which Escape takes; without it the content offers every way out.
 */
export function Dialog({ label, onCancel, children }: { label: string; onCancel?: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const cancel = useRef(onCancel)
  cancel.current = onCancel
  useEffect(() => {
    const before = document.activeElement
    box.current?.focus()
    // On the document: a click on the backdrop leaves the focus nowhere. A control that takes the key itself (a menu's Escape) prevents it.
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape' && cancel.current) { event.preventDefault(); cancel.current() }
      if (event.key !== 'Tab') return
      event.preventDefault()
      const controls = [...(box.current?.querySelectorAll<HTMLElement>(CONTROLS) ?? [])].filter((c) => c.tabIndex >= 0 && c.getClientRects().length > 0)
      const next = nextFocus(controls.length, controls.indexOf(document.activeElement as HTMLElement), event.shiftKey)
      if (next !== undefined) controls[next]!.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [])
  return (
    <div className="dialog-backdrop">
      <div className="dialog-box" role="dialog" aria-modal="true" aria-label={label} ref={box} tabIndex={-1}>{children}</div>
    </div>
  )
}
