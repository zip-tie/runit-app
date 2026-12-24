import { useEffect, useRef, useState } from 'react'
import type { InputHTMLAttributes } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { TextField } from './FormField'
import { isRefusedNumberText, numberRangeText, parseNumberText, takesNumberText } from './numberText'
import './NumberField.css'

/**
 * A number field you can type in freely. The text is the field's own while it has focus: a value is committed to the
 * owner as soon as it is a number inside `min` / `max`, and a half-typed one ("1" on the way to "60", an empty box, a
 * lone "-") is left alone, red while the field would drop it, instead of being clamped under your fingers. On blur the box shows the committed value again. An
 * undefined value is a field not set yet: the box is empty (its placeholder shows).
 */
export function NumberField({ value, onCommit, min, max, step: stepProp, integer, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max' | 'step'> & {
  value: number | undefined
  onCommit: (value: number) => void
  min?: number
  max?: number
  /** Increment used by the up / down buttons and ArrowUp / ArrowDown keys (defaults to 1). */
  step?: number
  /** Only whole numbers are committed ("1.5" waits until it is a whole number). */
  integer?: boolean
}) {
  const shown = value === undefined ? '' : String(value)
  const [text, setText] = useState(shown)
  const [editing, setEditing] = useState(false)
  const lastCommitted = useRef<number | undefined>(value)
  useEffect(() => {
    // External value changes (e.g. Undo/Redo, Defaults or Preset) sync immediately even while focused.
    if (value !== lastCommitted.current) {
      lastCommitted.current = value
      setText(shown)
    } else if (!editing) {
      setText(shown)
    }
  }, [value, shown, editing])

  const commit = (n: number) => {
    lastCommitted.current = n
    onCommit(n)
  }

  const stepSize = stepProp !== undefined && stepProp > 0 ? stepProp : 1
  const range = { min, max, integer }
  const refused = editing && isRefusedNumberText(text, range)

  const roundStep = (n: number): number => (integer ? Math.round(n) : Number(n.toFixed(6)))

  const nudge = (direction: 1 | -1) => {
    const base = takesNumberText(text, range) ? parseNumberText(text, integer) : value ?? (min ?? 0) - direction * stepSize
    const next = roundStep(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, base + direction * stepSize)))
    setText(String(next))
    commit(next)
  }

  return (
    <div className="number-field">
      <TextField
        {...rest}
        type="text"
        inputMode={integer ? 'numeric' : 'decimal'}
        value={text}
        aria-invalid={refused || rest['aria-invalid']}
        title={refused ? numberRangeText(range) : rest.title}
        onFocus={(event) => {
          setEditing(true)
          rest.onFocus?.(event)
        }}
        onChange={(event) => {
          const next = event.target.value
          setText(next)
          if (takesNumberText(next, range)) commit(parseNumberText(next, integer))
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' && !rest.disabled && !rest.readOnly) {
            event.preventDefault()
            nudge(1)
          } else if (event.key === 'ArrowDown' && !rest.disabled && !rest.readOnly) {
            event.preventDefault()
            nudge(-1)
          }
          rest.onKeyDown?.(event)
        }}
        onBlur={(event) => {
          setEditing(false)
          setText(shown)
          rest.onBlur?.(event)
        }}
      />
      <button type="button" tabIndex={-1} className="number-field-step is-up" aria-label="Increase" disabled={rest.disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => nudge(1)}>
        <ChevronUp aria-hidden="true" />
      </button>
      <button type="button" tabIndex={-1} className="number-field-step is-down" aria-label="Decrease" disabled={rest.disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => nudge(-1)}>
        <ChevronDown aria-hidden="true" />
      </button>
    </div>
  )
}
