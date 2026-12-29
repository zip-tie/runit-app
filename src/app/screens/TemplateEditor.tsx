import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarClock, Hash, Plus, Shapes, X } from 'lucide-react'
import { compactTemplate, templateBytes, templateRuns } from '@engine'
import type { SlotFormat, SlotLook, SlotOf, TemplateOf, ValueType } from '@engine'
import { MenuOption, OptionMenu, TextField, ToggleChip, searchScore } from '@ui/components'
import { defaultSlotDecimals, formatSlotSeconds } from './screenBindings'
import type { BindMode } from './screenBindings'
import { LVGL_SYMBOLS } from './lvglSymbols'
import { textBytes } from './screens'
import './Screens.css'

/*
 * The editor of a text with values in it: a label of a screen, the Text block (modeled on ExpressionEditor). `S` is what a value is
 * read from there; `TemplateValues` says what can be chosen and what each is called.
 * - Plain text while no value is in it, else a template (`{0}`, `{1}` internally, shown as named chips). A value goes in via
 *   `+ <picked>`, a drop from the VM tree, or by typing its name and choosing from the suggestions.
 * - The icon on a number's chip opens how it can be shown, each with an example: a float's decimals, then, for any number of
 *   seconds, a time, a date or a duration. While the text is typed the chips stand under it. `{}` is never sent to the board.
 */

/** The values a text can show, and how the editor names them. */
export interface TemplateValues<S> {
  readonly sources: readonly { readonly source: S; readonly key: string; readonly name: string; readonly label: string }[]
  readonly labelOf: (source: S) => string
  readonly typeOf: (source: S) => ValueType | undefined
  readonly takesDrop: (data: DataTransfer) => boolean
  readonly dropped: (data: DataTransfer) => S | undefined
  /** The one chosen elsewhere: a button puts it in. */
  readonly picked?: S
}

/** The most the board takes: values in one text, bytes of a template, bytes of a text with no value in it. `per`: what the text is. */
export interface TemplateLimits {
  readonly slots: number
  readonly template: number
  readonly text: number
  readonly per: string
}

/** A template and, for a label, when it is sent. */
interface EditedTemplate<S> extends TemplateOf<S> {
  readonly mode?: BindMode
}

const WORD_BEFORE = /[\p{L}_][\p{L}\p{N}_.[\]]*$/u
const MAX_SUGGESTIONS = 6
const PRECISION_STEPS = [0, 1, 2, 3] as const

/** The formats of seconds in the order of the menu: how a chip writes each, and its name there. */
const SECONDS: readonly { readonly format: Exclude<SlotFormat, 'number'>; readonly token: string; readonly name: string }[] = [
  { format: 'time', token: 'hh:mm:ss', name: 'Time' },
  { format: 'time_short', token: 'hh:mm', name: 'Time, no seconds' },
  { format: 'date', token: 'dd.mm.yyyy', name: 'Date' },
  { format: 'date_time', token: 'dd.mm.yyyy hh:mm', name: 'Date and time' },
  { format: 'duration', token: 'h:mm:ss', name: 'Duration' },
]
/** What the menu's examples show: a number, a moment (29 December 2026, 14:05:09) and a length of time. */
const EXAMPLE = { number: 21.4567, moment: 1798553109, duration: 93785 } as const

/** One way to show a value. */
export interface LookChoice {
  readonly look: SlotLook
  readonly name: string
  readonly example: string
}

/** The ways to show a value of `type`: none for a text or a bool, which have one. */
export const lookChoices = (type: ValueType | undefined): readonly LookChoice[] => {
  if (type !== 'f32' && type !== 'u8' && type !== 'u32' && type !== 'i32') return []
  const numbers = type === 'f32'
    ? PRECISION_STEPS.map((decimals) => ({ look: { decimals }, name: decimals === 0 ? 'Whole number' : `${decimals} decimal${decimals > 1 ? 's' : ''}`, example: EXAMPLE.number.toFixed(decimals) }))
    : [{ look: {}, name: 'Number', example: EXAMPLE.number.toFixed(0) }]
  return [...numbers, ...SECONDS.map(({ format, name }) => ({ look: { format }, name, example: formatSlotSeconds(format === 'duration' ? EXAMPLE.duration : EXAMPLE.moment, format) }))]
}

/** How a slot is shown, as its chip and its token write it: `.1`, `hh:mm:ss`, `dd.mm.yyyy`, or nothing for a plain value. */
export const shownAs = (slot: SlotLook, type: ValueType | undefined): string =>
  SECONDS.find((s) => s.format === slot.format)?.token ?? (type === 'f32' ? `.${slot.decimals ?? defaultSlotDecimals(type)}` : '')

/** What is kept of a draft: its template when it shows a value. */
const templateOfDraft = <S,>(draft: string, slots: readonly SlotOf<S>[], mode?: BindMode): EditedTemplate<S> | undefined => {
  const kept = compactTemplate(draft, slots)
  return kept.slots.length === 0 ? undefined : { ...kept, ...(mode && mode !== 'latest' ? { mode } : {}) }
}

/** The slots of a plain text: one list for every render, since a new one is a change of the label (the editor's effect). */
const NO_SLOTS: readonly never[] = []

/** What the project keeps of a text: its template's text, slots and mode, else its plain text. Nothing changed: the same `slots` list. */
export const storedLabel = <S,>(text: string, template: EditedTemplate<S> | undefined): Required<EditedTemplate<S>> =>
  template ? { text: template.text, slots: template.slots, mode: template.mode ?? 'latest' } : { text, slots: NO_SLOTS, mode: 'latest' }

/** `template`: with the same `slots` list while nothing changed. `modes`: the text says when it is sent (a label); a program's block does not. */
export function TemplateEditor<S>({ text, template, values, limits, modes = false, onCommit }: {
  readonly text: string
  readonly template: EditedTemplate<S> | undefined
  readonly values: TemplateValues<S>
  readonly limits: TemplateLimits
  readonly modes?: boolean
  readonly onCommit: (nextText: string, nextTemplate: EditedTemplate<S> | undefined) => void
}) {
  const { sources, picked, labelOf, typeOf } = values
  const { text: storedText, slots: storedSlots, mode: storedMode } = storedLabel(text, template)

  const [draft, setDraft] = useState(storedText)
  const [slots, setSlots] = useState<readonly SlotOf<S>[]>(storedSlots)
  const [editing, setEditing] = useState(false)
  const [over, setOver] = useState(false)
  const [caret, setCaret] = useState(0)
  const [note, setNote] = useState('')
  const [symbols, setSymbols] = useState(false)
  /** The slot whose ways to be shown are listed. */
  const [looks, setLooks] = useState<number>()
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) {
      setDraft(storedText)
      setSlots(storedSlots)
    }
  }, [storedText, storedSlots, editing])

  const tokenText = (slotIndex: number): string => {
    const s = slots[slotIndex]
    if (!s) return '{?}'
    const shown = shownAs(s, typeOf(s.source))
    return `{${labelOf(s.source)}${shown ? `:${shown}` : ''}}`
  }

  /** Converts internal `{0}` draft to display text `{sensor.temp:.1}` and maps caret positions. */
  const segments = useMemo(() => templateRuns(draft), [draft])
  const shown = useMemo(
    () => segments.map((s) => (s.kind === 'slot' ? tokenText(s.slot) : s.text)).join(''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [segments, slots, values],
  )

  /** Converts user-edited display text back to internal `{k}` form using current slot tokens. */
  const fromShown = (display: string, curSlots: readonly SlotOf<S>[]): string => {
    if (curSlots.length === 0) return display
    let out = display
    // Replace longest exact display tokens first.
    const pairs = curSlots.map((_, i) => [tokenText(i), `{${i}}`] as const).sort((a, b) => b[0].length - a[0].length)
    for (const [disp, internal] of pairs) {
      if (disp !== internal && out.includes(disp)) out = out.split(disp).join(internal)
    }
    return out
  }

  const commit = (nextDraft: string, nextSlots: readonly SlotOf<S>[], nextMode: BindMode = storedMode) => {
    const compacted = templateOfDraft(nextDraft, nextSlots, nextMode)
    if (!compacted) {
      if (textBytes(nextDraft) <= limits.text) {
        setNote('')
        onCommit(nextDraft, undefined)
      } else {
        setNote(`At most ${limits.text} bytes (UTF-8).`)
      }
      return
    }
    if (compacted.slots.length > limits.slots) {
      setNote(`At most ${limits.slots} values per ${limits.per}.`)
      return
    }
    if (templateBytes(compacted.text).length > limits.template) {
      setNote(`At most ${limits.template} bytes (UTF-8).`)
      return
    }
    setNote('')
    onCommit(text, compacted)
  }

  const insertSource = (source: S, replaceLen = 0) => {
    const curCompacted = templateOfDraft(draft, slots, storedMode)
    const usedCount = curCompacted?.slots.length ?? 0
    if (usedCount >= limits.slots) {
      setNote(`At most ${limits.slots} values per ${limits.per}.`)
      return
    }
    const type = typeOf(source)
    const newSlot: SlotOf<S> = type === 'f32' ? { source, decimals: 1 } : { source }
    const nextSlots = [...slots, newSlot]
    const slotIdx = slots.length

    const at = editing && field.current ? (field.current.selectionStart ?? shown.length) : shown.length
    const before = shown.slice(0, Math.max(0, at - replaceLen))
    const after = shown.slice(at)
    const nextInternal = `${fromShown(before, slots)}{${slotIdx}}${fromShown(after, slots)}`
    const compacted = templateOfDraft(nextInternal, nextSlots, storedMode)
    if (compacted && templateBytes(compacted.text).length > limits.template) {
      setNote(`At most ${limits.template} bytes (UTF-8).`)
      return
    }
    setNote('')
    const finalDraft = compacted ? compacted.text : nextInternal
    const finalSlots = compacted ? compacted.slots : nextSlots
    setDraft(finalDraft)
    setSlots(finalSlots)
    onCommit(text, compacted)

    const insertedLabel = `{${labelOf(source)}${type === 'f32' ? ':.1' : ''}}`
    const nextCaret = before.length + insertedLabel.length
    setCaret(nextCaret)
    if (editing) {
      requestAnimationFrame(() => {
        field.current?.focus()
        field.current?.setSelectionRange(nextCaret, nextCaret)
      })
    }
  }

  /** Puts a symbol of the board's fonts at the caret (at the end when not editing). */
  const insertSymbol = (char: string) => {
    const at = editing && field.current ? (field.current.selectionStart ?? shown.length) : shown.length
    const nextDraft = fromShown(shown.slice(0, at) + char + shown.slice(at), slots)
    setSymbols(false)
    setDraft(nextDraft)
    commit(nextDraft, slots)
    const nextCaret = at + char.length
    setCaret(nextCaret)
    if (editing) {
      requestAnimationFrame(() => {
        field.current?.focus()
        field.current?.setSelectionRange(nextCaret, nextCaret)
      })
    }
  }

  const removeSlot = (slotIndex: number) => {
    const nextDraft = draft.replace(`{${slotIndex}}`, '')
    setLooks(undefined)
    const compacted = templateOfDraft(nextDraft, slots, storedMode)
    setDraft(compacted ? compacted.text : nextDraft)
    setSlots(compacted ? compacted.slots : [])
    onCommit(compacted ? text : nextDraft, compacted)
  }

  const setLook = (slotIndex: number, look: SlotLook) => {
    const nextSlots = slots.map((it, i) => (i === slotIndex ? { source: it.source, ...look } : it))
    setLooks(undefined)
    setSlots(nextSlots)
    commit(draft, nextSlots)
  }

  /** A value of the text: its name, how it is shown with the button that changes it, and in the text itself its cross. */
  const chip = (slotIndex: number, key: number) => {
    const slot = slots[slotIndex]
    if (!slot) return null
    const type = typeOf(slot.source)
    const name = labelOf(slot.source)
    const as = shownAs(slot, type)
    const Icon = slot.format && slot.format !== 'number' ? CalendarClock : Hash
    return (
      <span key={key} className="tpl-chip" onClick={(event) => event.stopPropagation()}>
        <button // ui-raw: a part of the chip in the text, the template's own look
          type="button" className="tpl-chip-label" title={name} disabled={editing} onClick={() => setEditing(true)}>{name}</button>
        {lookChoices(type).length > 0 && (
          <button // ui-raw: a part of the chip in the text, the template's own look
            type="button"
            className="tpl-chip-look"
            aria-haspopup="listbox"
            aria-expanded={looks === slotIndex}
            aria-label={`Format of ${name}`}
            title={`Format of ${name}`}
            // The text keeps the caret while it is typed
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => { setSymbols(false); setLooks(looks === slotIndex ? undefined : slotIndex) }}
          >
            <Icon aria-hidden="true" />
            {as}
          </button>
        )}
        {!editing && (
          <button // ui-raw: a part of the chip in the text, the template's own look
            type="button" className="tpl-chip-remove" aria-label={`Remove ${name}`} title="Remove variable from template" onClick={() => removeSlot(slotIndex)}>
            <X aria-hidden="true" />
          </button>
        )}
      </span>
    )
  }

  // Autocomplete suggestions matching the word before the caret (same UX as ExpressionEditor).
  const fragment = editing ? WORD_BEFORE.exec(shown.slice(0, caret))?.[0] ?? '' : ''
  const suggestions = useMemo(() => {
    if (!fragment) return []
    return sources
      .map((s) => ({ s, score: Math.max(searchScore(s.name, fragment), searchScore(s.label, fragment)) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || a.s.label.localeCompare(b.s.label))
      .map(({ s }) => s)
      .slice(0, MAX_SUGGESTIONS)
  }, [fragment, sources])

  const looksOf = looks === undefined ? undefined : slots[looks]
  const pickedLabel = picked === undefined ? undefined : labelOf(picked)
  const activeTemplate = templateOfDraft(draft, slots, storedMode)
  const usedBytes = activeTemplate ? templateBytes(activeTemplate.text).length : textBytes(draft)
  const maxBytes = activeTemplate ? limits.template : limits.text

  const dropHandlers = {
    onDragOver: (event: React.DragEvent) => {
      if (!values.takesDrop(event.dataTransfer)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      setOver(true)
    },
    onDragLeave: () => setOver(false),
    onDrop: (event: React.DragEvent) => {
      setOver(false)
      const src = values.dropped(event.dataTransfer)
      if (src === undefined) return
      event.preventDefault()
      event.stopPropagation()
      insertSource(src)
    },
  }

  return (
    <div className="tpl-editor">
      <div className="tpl-toolbar">
        <span className="tpl-meta">
          {usedBytes} / {maxBytes} B
          {activeTemplate ? ` · ${activeTemplate.slots.length}/${limits.slots} values` : ''}
        </span>
        {picked !== undefined && pickedLabel && (
          <button
            type="button"
            className="expr-use-selected"
            title={`Insert ${pickedLabel} into text`}
            onClick={() => insertSource(picked)}
          >
            <Plus aria-hidden="true" />
            {pickedLabel}
          </button>
        )}
      </div>

      <div className="bind-static-wrap">
        <div className="bind-static-control">
          {!editing ? (
            <div
              role="button"
              tabIndex={0}
              className={`tpl-view ${over ? 'is-over' : ''}`}
              title="Click to edit text, or drop a VM variable here"
              onClick={() => setEditing(true)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  setEditing(true)
                }
              }}
              {...dropHandlers}
            >
              {segments.length === 0 && <span className="expr-placeholder">Type text or drop a VM variable…</span>}
              {segments.map((seg, i) => (seg.kind === 'text' ? <span key={i}>{seg.text}</span> : chip(seg.slot, i)))}
            </div>
          ) : (
            <TextField
              ref={field}
              className={`tpl-input ${over ? 'is-over' : ''}`}
              aria-label="Text"
              value={shown}
              autoFocus
              spellCheck={false}
              placeholder="Temp: … (type a variable name or drop one)"
              onChange={(event) => {
                const nextRaw = fromShown(event.target.value, slots)
                setDraft(nextRaw)
                setLooks(undefined)
                setCaret(event.target.selectionStart ?? 0)
              }}
              onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
              onKeyDown={(event) => {
                if ((event.key === 'Tab' || event.key === 'Enter') && suggestions.length > 0) {
                  event.preventDefault()
                  insertSource(suggestions[0]!.source, fragment.length)
                } else if (event.key === 'Enter') {
                  event.preventDefault()
                  commit(draft, slots)
                  setEditing(false)
                } else if (event.key === 'Escape') {
                  setDraft(storedText)
                  setSlots(storedSlots)
                  setNote('')
                  setEditing(false)
                }
              }}
              onBlur={(event) => {
                if (event.currentTarget.closest('.tpl-editor')?.contains(event.relatedTarget as Node | null)) return
                commit(draft, slots)
                setEditing(false)
              }}
              {...dropHandlers}
            />
          )}
        </div>
        <button
          type="button"
          className="bind-trigger"
          aria-expanded={symbols}
          aria-label="Insert a symbol"
          title="Insert a symbol of the board's fonts (Wi-Fi, battery, arrows…)"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => { setLooks(undefined); setSymbols((v) => !v) }}
        >
          <Shapes aria-hidden="true" />
        </button>
      </div>
      {editing && activeTemplate && <div className="tpl-values">{segments.map((seg, i) => (seg.kind === 'slot' ? chip(seg.slot, i) : null))}</div>}
      {looksOf && looks !== undefined && (
        <OptionMenu className="tpl-looks" aria-label={`Format of ${labelOf(looksOf.source)}`} onCancel={() => setLooks(undefined)}>
          {lookChoices(typeOf(looksOf.source)).map(({ look, name, example }) => (
            <MenuOption key={name} selected={shownAs(look, typeOf(looksOf.source)) === shownAs(looksOf, typeOf(looksOf.source))} keepInputFocus onChoose={() => setLook(looks, look)}>
              <span>{name}</span>
              <span className="tpl-look-example">{example}</span>
            </MenuOption>
          ))}
        </OptionMenu>
      )}
      {symbols && (
        <OptionMenu className="tpl-symbols" aria-label="Symbols" onCancel={() => setSymbols(false)}>
          {LVGL_SYMBOLS.map((sym) => (
            <MenuOption key={sym.char} title={sym.name} keepInputFocus onChoose={() => insertSymbol(sym.char)}>
              <span className="lvgl-symbol">{sym.char}</span>
            </MenuOption>
          ))}
        </OptionMenu>
      )}

      {editing && suggestions.length > 0 && (
        <div className="expr-suggestions" role="listbox" aria-label="VM variables" onPointerDown={(event) => event.preventDefault()}>
          {suggestions.map((s, i) => (
            <button
              key={s.key}
              type="button"
              role="option"
              aria-selected={i === 0}
              className={`expr-suggestion ${i === 0 ? 'is-first' : ''}`}
              title={i === 0 ? `${s.label} (Tab or Enter)` : s.label}
              onClick={() => insertSource(s.source, fragment.length)}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      {modes && activeTemplate && (
        <div className="tpl-mode-row">
          <span className="tpl-meta">Update</span>
          <span className="bind-mode-group" role="group" aria-label="Template update mode">
            <ToggleChip
              selected={storedMode === 'latest'}
              title="Latest: coalesce intermediate changes while the UI draws"
              onClick={() => commit(draft, slots, 'latest')}
            >
              Latest
            </ToggleChip>
            <ToggleChip
              selected={storedMode === 'every'}
              title="Every: send every changed VM pass"
              onClick={() => commit(draft, slots, 'every')}
            >
              Every
            </ToggleChip>
          </span>
        </div>
      )}

      {note && <p className="expr-note is-warning">{note}</p>}
    </div>
  )
}
