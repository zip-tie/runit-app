import type { HTMLAttributes } from 'react'
import { Folder, Link2, ToggleLeft, ToggleRight } from 'lucide-react'
import { Badge } from '../Badge/Badge'
import type { BadgeTone } from '../Badge/Badge'
import './TypeBadge.css'

/*
 * What a variable or a pin holds, at a glance. The engine's element types (`VALUE_TYPES`: bool, u8, u32, i32, f32, str) are the
 * names; a folder and a reference have a lead of their own. The UI kit (design/ui-kit.html) shows every case.
 */

/** The badge colour of an element type: bool and str have their own, every number type shares one. */
export const typeTone = (type: string): BadgeTone => (type === 'bool' ? 'boolean' : type === 'str' ? 'text' : 'number')

/** The element type as a monospace badge (`f32`), with the element count before it when there is one. */
export function TypeBadge({ type, count, title }: { type: string; count?: number; title?: string }) {
  return (
    <span className="type-badge-group" title={title ?? type}>
      {count !== undefined && <Badge tone="count">{count}</Badge>}
      <Badge tone={typeTone(type)} className="is-mono">{type}</Badge>
    </span>
  )
}

export type LeadKind = 'number' | 'bool' | 'text' | 'folder' | 'reference' | 'array'

/** The lead kind of an element type. */
export const leadOf = (type: string): LeadKind => (type === 'bool' ? 'bool' : type === 'str' ? 'text' : 'number')

/** What makes a lead a button of its own inside the row's: the press does not reach the row. */
const pressable = (onPress: ((lead: HTMLElement) => void) | undefined): HTMLAttributes<HTMLSpanElement> => (onPress ? {
  role: 'button',
  tabIndex: 0,
  style: { cursor: 'pointer' },
  onClick: (event) => { event.stopPropagation(); onPress(event.currentTarget) },
  onDoubleClick: (event) => event.stopPropagation(),
  onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onPress(event.currentTarget) } },
} : {})

/**
 * The square at the start of a variable's row: `123` a number, `abc` text (a click on either calls `onOpen` with the square, for a
 * list under it; `open` while that shows), a toggle a boolean (green / red with `value`, a click on it flips it when `onToggle` is given), a
 * folder, a link a reference, `[123]` a whole array of numbers.
 */
export function TypeLead({ kind, value, title, onToggle, onOpen, open }: { kind: LeadKind; value?: boolean; title?: string; onToggle?: () => void; onOpen?: (lead: HTMLElement) => void; open?: boolean }) {
  if (kind === 'number' || kind === 'text') {
    return (
      <span className={`object-type-icon ${kind}`} title={title} aria-label={onOpen && title} {...pressable(onOpen)} {...(onOpen ? { 'aria-haspopup': 'listbox', 'aria-expanded': open === true } : {})}>
        <span className={`object-${kind}-glyph`}>{kind === 'number' ? '123' : 'abc'}</span>
      </span>
    )
  }
  if (kind === 'folder') return <span className="object-type-icon folder" title={title}><Folder aria-hidden="true" /></span>
  if (kind === 'reference') return <span className="object-type-icon reference" title={title}><Link2 aria-hidden="true" /></span>
  if (kind === 'array') return <span className="object-type-icon number" title={title}><span className="object-array-glyph">[123]</span></span>
  const state = value === undefined ? '' : value ? ' is-true' : ' is-false'
  const Icon = value ? ToggleRight : ToggleLeft
  return (
    <span className={`object-type-icon bool${state}`} title={title ?? (value === undefined ? undefined : String(value))} {...pressable(onToggle)}>
      <Icon aria-hidden="true" />
    </span>
  )
}
