import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '../Button/Button'
import './BindField.css'

/**
 * A key or another input that does something: a press on it waits for the one the user moves then (the caller listens while `waiting`,
 * and `ask` says what for), the cross takes it off.
 */
export function BindField({ label, value, icon, ask, waiting, onPress, onClear }: { label: string; value: string | undefined; icon: ReactNode; ask: string; waiting: boolean; onPress: () => void; onClear: () => void }) {
  return (
    <span className="bind-field">
      <Button size="sm" aria-pressed={waiting} variant={waiting ? 'primary' : 'default'} title={ask} aria-label={`${label}: ${value ?? 'None'}`} onClick={onPress}>
        {icon}<span className="bind-field-name">{waiting ? ask : value ?? 'None'}</span>
      </Button>
      <Button size="sm" aria-label={`Clear ${label}`} title="Clear" disabled={value === undefined} onClick={onClear}><X aria-hidden="true" /></Button>
    </span>
  )
}
