import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import './TabStrip.css'

export interface StripTab<T> {
  readonly id: T
  readonly name: string
  readonly icon?: ReactNode
  /** It belongs to the tab before it that is no `sub`: it stands close to it. */
  readonly sub?: boolean
  readonly title?: string
  /** It has a close button; the middle mouse button closes it too. */
  readonly closes?: boolean
  /** `other`: it shows another board than the connected one, in the colour of that view's frame. */
  readonly tone?: 'other'
  /** Something in it went wrong and is not seen yet: it is red, whatever its tone. */
  readonly alert?: boolean
}

/** A row of tabs, one of them on: open pages, which come and go. For a fixed choice there is SegmentedSwitch. */
export function TabStrip<T extends string | number>({ value, tabs, onChange, onClose, label }: {
  value: T
  tabs: readonly StripTab<T>[]
  onChange: (id: T) => void
  onClose: (id: T) => void
  label: string
}) {
  return (
    <div className="tab-strip" role="group" aria-label={label}>
      {tabs.map(({ id, name, icon, sub, title, closes, tone, alert }) => (
        <div key={id} className={`tab-strip-tab ${id === value ? 'is-on' : ''} ${tone ? `is-${tone}` : ''} ${alert ? 'is-alert' : ''} ${sub ? 'is-sub' : ''}`.trim()} onAuxClick={(event) => { if (closes && event.button === 1) onClose(id) }}>
          <button type="button" className="tab-strip-name" aria-pressed={id === value} title={title} onClick={() => onChange(id)}>{icon}<span>{name}</span></button>
          {closes && <button type="button" className="tab-strip-close" aria-label={`Close ${name}`} title="Close" onClick={() => onClose(id)}><X aria-hidden="true" /></button>}
        </div>
      ))}
    </div>
  )
}
