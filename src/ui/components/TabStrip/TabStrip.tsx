import { X } from 'lucide-react'
import './TabStrip.css'

export interface StripTab<T> {
  readonly id: T
  readonly name: string
  readonly title?: string
  /** It has a close button; the middle mouse button closes it too. */
  readonly closes?: boolean
  /** `other`: it shows another board than the connected one, in the colour of that view's frame. */
  readonly tone?: 'other'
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
      {tabs.map(({ id, name, title, closes, tone }) => (
        <div key={id} className={`tab-strip-tab ${id === value ? 'is-on' : ''} ${tone ? `is-${tone}` : ''}`.trim()} onAuxClick={(event) => { if (closes && event.button === 1) onClose(id) }}>
          <button type="button" className="tab-strip-name" aria-pressed={id === value} title={title} onClick={() => onChange(id)}>{name}</button>
          {closes && <button type="button" className="tab-strip-close" aria-label={`Close ${name}`} title="Close" onClick={() => onClose(id)}><X aria-hidden="true" /></button>}
        </div>
      ))}
    </div>
  )
}
