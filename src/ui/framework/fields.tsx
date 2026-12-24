import { useState } from 'react'
import type { ReactNode } from 'react'
import { ChoiceField, ColorField, HexField, NumberField, Slider, Switch, TextField, ToggleChip } from '../components'
import type { Choice } from '../components'
import { parseBytesText, shownBytesText } from './bytesText'
import type { BytesDraft } from './bytesText'
import './framework.css'

/*
 * Consolidated reusable field primitives + declarative FieldRegistry.
 *
 * Eliminates duplicated input implementations (hex byte arrays, bitmask toggle chips, preset+custom numbers, color pickers)
 * and provides a single extensible registry so JSON-described forms render without duplicating `switch` chains.
 */

/** Reusable hex byte-array input (`00 01 ff`), replacing ad-hoc hex parsers. */
export function BytesField({ label, value, disabled = false, placeholder = '00 01 ff', onChange }: {
  label: string
  value: readonly number[] | undefined
  disabled?: boolean
  placeholder?: string
  onChange: (bytes: number[]) => void
}) {
  const [draft, setDraft] = useState<BytesDraft | undefined>()
  const bytes = value ?? []
  return (
    <TextField
      aria-label={`${label} (hex)`}
      className="fields-bytes"
      disabled={disabled}
      placeholder={placeholder}
      value={shownBytesText(bytes, draft)}
      onBlur={() => setDraft(undefined)}
      onChange={(event) => {
        const typed = parseBytesText(event.target.value)
        setDraft({ text: event.target.value, value: typed ?? bytes })
        if (typed) onChange(typed)
      }}
    />
  )
}

/** Reusable named bitmask field (`ToggleChip` per declared bit). */
export function BitmaskField({ bits, value, disabled = false, onChange }: {
  bits: readonly { readonly bit: number; readonly label: string }[]
  value: number | undefined
  disabled?: boolean
  onChange: (mask: number) => void
}) {
  const mask = Number(value ?? 0)
  return (
    <span className="fields-bits">
      {bits.map((b) => {
        const on = ((mask >> b.bit) & 1) === 1
        return (
          <ToggleChip key={b.bit} selected={on} disabled={disabled} onClick={() => onChange(mask ^ (1 << b.bit))}>
            {b.label}
          </ToggleChip>
        )
      })}
    </span>
  )
}

const OTHER_PRESET = -1

/** Reusable numeric preset selector with an `Other…` custom numeric input (generalizes `BaudField`). */
export function PresetNumberField({ label, presets, value, min, max, integer = true, disabled = false, placeholder = 'Choose value', format = (n) => n.toLocaleString('en-US'), onChange }: {
  label: string
  presets: readonly number[]
  value: number | undefined
  min?: number
  max?: number
  integer?: boolean
  disabled?: boolean
  placeholder?: string
  format?: (n: number) => string
  onChange: (value: number) => void
}) {
  const isPreset = value !== undefined && presets.includes(value)
  const [other, setOther] = useState(value !== undefined && !isPreset)
  const shown = other || (value !== undefined && !isPreset) ? OTHER_PRESET : value
  const choices: Choice<number>[] = [
    ...presets
      .filter((p) => (min === undefined || p >= min) && (max === undefined || p <= max))
      .map((p) => ({ value: p, label: format(p) })),
    { value: OTHER_PRESET, label: 'Other…' },
  ]
  return (
    <div className="fields-preset">
      <ChoiceField<number>
        aria-label={label}
        value={shown}
        choices={choices}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(next) => {
          if (next === undefined) return
          if (next === OTHER_PRESET) setOther(true)
          else { setOther(false); onChange(next) }
        }}
      />
      {shown === OTHER_PRESET && (
        <NumberField
          aria-label={`Custom ${label.toLowerCase()}`}
          integer={integer}
          min={min}
          max={max}
          value={value}
          disabled={disabled}
          onCommit={(n) => n !== undefined && onChange(n)}
        />
      )}
    </div>
  )
}

/** Declarative field descriptor accepted by `FieldRegistry` (subset compatible with JSON schemas). */
export interface RegistryFieldSpec {
  readonly id: string
  readonly type: string
  readonly label: string
  readonly unit?: string
  readonly description?: string
  readonly min?: number
  readonly max?: number
  readonly step?: number
  readonly integer?: boolean
  readonly display?: string
  readonly control?: string
  readonly choices?: readonly Choice<string>[]
  readonly bits?: readonly { readonly bit: number; readonly label: string }[]
  readonly presets?: readonly number[]
}

export interface FieldRenderContext {
  readonly field: RegistryFieldSpec
  readonly value: unknown
  readonly disabled: boolean
  readonly missing: boolean
  readonly onChange: (value: unknown) => void
}

export type FieldRenderer = (ctx: FieldRenderContext) => ReactNode
export type FieldRegistry = Readonly<Record<string, FieldRenderer>>

/** Default registry of JSON-driven field renderers. Extend via `createFieldRegistry(...)`. */
export const defaultFieldRegistry: FieldRegistry = {
  boolean: ({ value, disabled, onChange }) => (
    <Switch label={value ? 'On' : 'Off'} checked={Boolean(value)} disabled={disabled} onChange={onChange} />
  ),
  string: ({ field, value, disabled, onChange }) => (
    <TextField aria-label={field.label} disabled={disabled} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} />
  ),
  bytes: ({ field, value, disabled, onChange }) => (
    <BytesField label={field.label} disabled={disabled} value={Array.isArray(value) ? (value as number[]) : []} onChange={onChange} />
  ),
  bitmask: ({ field, value, disabled, onChange }) => (
    <BitmaskField bits={field.bits ?? []} value={typeof value === 'number' ? value : 0} disabled={disabled} onChange={onChange} />
  ),
  color: ({ field, value, disabled, onChange }) => (
    <ColorField aria-label={field.label} value={typeof value === 'string' ? value : undefined} inherited="#000000" disabled={disabled} onChange={onChange} />
  ),
  choice: ({ field, value, disabled, missing, onChange }) => (
    <ChoiceField<string>
      aria-label={field.label}
      error={missing}
      disabled={disabled}
      value={value === undefined ? undefined : String(value)}
      choices={field.choices ?? []}
      onChange={(next) => next !== undefined && onChange(next)}
    />
  ),
  hex: ({ field, value, disabled, missing, onChange }) => (
    <HexField
      aria-label={field.label}
      disabled={disabled}
      error={missing}
      value={typeof value === 'number' ? value : undefined}
      min={field.min ?? 0}
      max={field.max ?? 0xff}
      onCommit={onChange}
    />
  ),
  slider: ({ field, value, disabled, missing, onChange }) => (
    <Slider
      label={field.label}
      disabled={disabled}
      error={missing}
      value={typeof value === 'number' ? value : field.min ?? 0}
      min={field.min ?? 0}
      max={field.max ?? 100}
      step={field.step ?? 1}
      format={(n) => `${n}${field.unit ? ` ${field.unit}` : ''}`}
      onChange={onChange}
    />
  ),
  'preset-number': ({ field, value, disabled, onChange }) => (
    <PresetNumberField
      label={field.label}
      presets={field.presets ?? []}
      value={typeof value === 'number' ? value : undefined}
      min={field.min}
      max={field.max}
      integer={field.integer ?? true}
      disabled={disabled}
      onChange={onChange}
    />
  ),
  number: ({ field, value, disabled, onChange }) => (
    <NumberField
      aria-label={field.label}
      disabled={disabled}
      value={typeof value === 'number' ? value : undefined}
      min={field.min}
      max={field.max}
      step={field.step}
      integer={field.integer ?? field.type === 'integer'}
      onCommit={onChange}
    />
  ),
}

/** Merges custom domain field renderers on top of `defaultFieldRegistry`. */
export const createFieldRegistry = (extra: FieldRegistry): FieldRegistry => ({ ...defaultFieldRegistry, ...extra })

/** Renders one field using `registry`, resolving `control` / `display` overrides before falling back to `field.type`. */
export const renderRegisteredField = (registry: FieldRegistry, ctx: FieldRenderContext): ReactNode => {
  const { field } = ctx
  const key =
    (field.control && registry[field.control] ? field.control : undefined)
    ?? (field.display && registry[field.display] ? field.display : undefined)
    ?? (field.presets?.length ? 'preset-number' : undefined)
    ?? (field.bits?.length ? 'bitmask' : undefined)
    ?? (field.choices?.length ? 'choice' : undefined)
    ?? (registry[field.type] ? field.type : 'number')
  return registry[key]!(ctx)
}
