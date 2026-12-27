import { useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode, RefObject } from 'react'
import { Search, X } from 'lucide-react'
import { TextField } from '../FormField/FormField'
import './PaletteSearch.css'

export function PaletteSearch({ value, onChange, placeholder, label, autoFocus = false, className = '', size, hint, inputRef, onKey, onEnter }: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  label: string
  /** Focus the input as soon as it mounts (e.g. inside an opened dropdown menu). */
  autoFocus?: boolean
  className?: string
  /** `lg`: the search is the page's main thing. */
  size?: 'lg'
  /** Beside an empty field: the key that brings the user here. */
  hint?: ReactNode
  inputRef?: RefObject<HTMLInputElement | null>
  /** The keys that move through what was found; one it has used up has its default prevented. */
  onKey?: (event: KeyboardEvent<HTMLInputElement>) => void
  /** Enter in the field: picks the best match. */
  onEnter?: () => void
}) {
  const own = useRef<HTMLInputElement>(null)
  const input = inputRef ?? own
  useEffect(() => {
    if (autoFocus) input.current?.focus()
  }, [autoFocus, input])
  const clear = () => {
    onChange('')
    input.current?.focus()
  }

  return <div className={`palette-search ${size === 'lg' ? 'is-lg' : ''} ${className}`.trim()}>
    <Search className="palette-search-icon" aria-hidden="true" />
    <TextField ref={input} type="text" placeholder={placeholder} aria-label={label} value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        onKey?.(event)
        if (event.defaultPrevented) return
        if (event.key === 'Escape' && value) { event.preventDefault(); event.stopPropagation(); clear() }
        if (event.key === 'Enter' && value && onEnter) { event.preventDefault(); onEnter() }
      }} />
    {!value && hint && <span className="palette-search-hint" aria-hidden="true">{hint}</span>}
    {value && <button type="button" className="palette-search-clear" title="Clear search" aria-label="Clear search" onClick={clear}><X aria-hidden="true" /></button>}
  </div>
}
