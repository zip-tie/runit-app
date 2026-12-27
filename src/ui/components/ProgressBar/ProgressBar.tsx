import type { ReactNode } from 'react'
import './ProgressBar.css'

/** How far a piece of work is: what it does now, a bar and its share. `fraction` left out: under way, with no share to tell. */
export function ProgressBar({ label, fraction }: { label: ReactNode; fraction?: number }) {
  const share = fraction === undefined ? undefined : Math.round(Math.min(1, Math.max(0, fraction)) * 100)
  return (
    <div className="ui-progress">
      <div className="ui-progress-head">
        <span role="status">{label}</span>
        <span>{share === undefined || !label ? '' : `${share} %`}</span>
      </div>
      <div className={`ui-progress-bar ${share === undefined ? 'is-open' : ''}`.trim()} role="progressbar" aria-valuemin={0} aria-valuemax={100} {...(share === undefined ? {} : { 'aria-valuenow': share })}>
        <div style={share === undefined ? undefined : { width: `${share}%` }} />
      </div>
    </div>
  )
}
