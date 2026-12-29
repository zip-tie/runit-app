import { firmwareConst, getFirmware } from '../../generated/firmware'
import { utf8Length } from '../../wire/format/bytes'
import type { ValueType } from '../variables/variables'

/*
 * A text with values in it, as a label of a screen and the Text block keep it: `Temp: {0} °C`, where `{n}` is slot n and the slots
 * say how each value is shown. On the wire each `{n}` is one mark byte (`vm_text.h`): the board parses no braces.
 */

/** The editor id of a block that writes a text (`BlockType.editor`). */
export const TEXT_EDITOR = 'text-template'

/** The byte that stands for a slot in a compiled template (`VM_TEXT_SLOT_MARK`). */
export const TEMPLATE_SLOT_MARK = firmwareConst('VM_TEXT_SLOT_MARK')

/** The most decimal places the board shows (`VM_TEXT_DECIMALS_MAX`). */
export const TEMPLATE_DECIMALS_MAX = firmwareConst('VM_TEXT_DECIMALS_MAX')

/** The most bytes of a Text block's template, and of the text it writes to an output of its own (`VM_BLOCK_TEXT_MAX`). */
export const BLOCK_TEXT_MAX = firmwareConst('VM_BLOCK_TEXT_MAX')

/**
 * How a slot shows a number (`vm_text_format_e`): in decimal, or as seconds since 1970 (the Clock block's Time): their time of day
 * (`time` HH:MM:SS, `time_short` HH:MM), their day (`date` DD.MM.YYYY) or both (`date_time`, without seconds), or as a duration
 * (H:MM:SS, the hours unbounded: an uptime).
 */
export type SlotFormat = 'number' | 'time' | 'duration' | 'time_short' | 'date' | 'date_time'

/** The wire value of each format (`vm_text_format_e`, from `firmware.json`). */
export const SLOT_FORMAT_WIRE: Readonly<Record<SlotFormat, number>> = getFirmware().tables.vm_text_format as Readonly<Record<SlotFormat, number>>

export const isSlotFormat = (v: unknown): v is SlotFormat => typeof v === 'string' && Object.hasOwn(SLOT_FORMAT_WIRE, v)

/** How a slot is shown. */
export interface SlotLook {
  /** Decimal places (0..6) of a number with a fraction; omitted: 1. */
  readonly decimals?: number
  /** Omitted: `number`. */
  readonly format?: SlotFormat
}

/** A slot of a template: what it reads (`S`: a label's and a block's sources differ), and how it is shown. */
export interface SlotOf<S> extends SlotLook {
  readonly source: S
}

/** A template with its slots: `{n}` in the text is `slots[n]`. */
export interface TemplateOf<S> {
  readonly text: string
  readonly slots: readonly SlotOf<S>[]
}

/** The text in pieces, in order: its own words, and its slots by number. */
export type TemplateRun = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'slot'; readonly text: string; readonly slot: number }

export const templateRuns = (text: string): TemplateRun[] => {
  const runs: TemplateRun[] = []
  let at = 0
  for (const m of text.matchAll(/\{(\d+)\}/g)) {
    if (m.index > at) runs.push({ kind: 'text', text: text.slice(at, m.index) })
    runs.push({ kind: 'slot', text: m[0], slot: Number(m[1]) })
    at = m.index + m[0].length
  }
  if (at < text.length) runs.push({ kind: 'text', text: text.slice(at) })
  return runs
}

/** The template's bytes on the wire: UTF-8, one mark for each slot. */
export const templateBytes = (text: string): number[] => {
  const utf8 = new TextEncoder()
  return templateRuns(text).flatMap((run) => (run.kind === 'slot' ? [TEMPLATE_SLOT_MARK] : [...utf8.encode(run.text)]))
}

/** The longest each format of seconds is written by the board. */
const LONGEST_TIME: Readonly<Record<Exclude<SlotFormat, 'number'>, number>> = {
  time: 'HH:MM:SS'.length, time_short: 'HH:MM'.length, date: 'DD.MM.YYYY'.length, date_time: 'DD.MM.YYYY HH:MM'.length,
  duration: '-277777777777:46:40'.length, // 1e15 s, the longest it writes
}

/** The longest a value is written by the board (`append_value` in `vm_text.c`): `--` stands for one it cannot read. */
const longestValue = (type: ValueType, { decimals = 1, format = 'number' }: SlotLook): number => {
  if (format !== 'number') return LONGEST_TIME[format]
  if (type === 'f32') return '-'.length + 39 + (decimals > 0 ? 1 + Math.min(decimals, TEMPLATE_DECIMALS_MAX) : 0) // FLT_MAX has 39 digits
  return { bool: 2, u8: 3, u32: 10, i32: 11 }[type as Exclude<ValueType, 'f32' | 'str'>]
}

/**
 * The bytes a text of its own needs for the longest text a Text block can write: `valueOf` says what slot n reads (`count`: the bytes
 * of a text), undefined when that is known only at run time. Never more than the board writes (`BLOCK_TEXT_MAX`).
 */
export const longestText = (editor: unknown, valueOf: (slot: number) => { readonly type: ValueType; readonly count: number } | undefined): number => {
  const { text, slots } = textEditorOf(editor)
  let bytes = 0
  for (const run of templateRuns(text)) {
    if (run.kind === 'text') {
      bytes += utf8Length(run.text)
      continue
    }
    const value = valueOf(run.slot)
    if (!value) return BLOCK_TEXT_MAX
    bytes += value.type === 'str' ? Math.max(2, value.count) : longestValue(value.type, slots[run.slot] ?? {})
  }
  return Math.max(1, Math.min(BLOCK_TEXT_MAX, bytes))
}

/** Only the slots the text shows, numbered in its order; a `{n}` with no slot is taken off. */
export const compactTemplate = <T>(text: string, slots: readonly T[]): { readonly text: string; readonly slots: readonly T[] } => {
  const kept: T[] = []
  const out = templateRuns(text).map((run) => {
    if (run.kind === 'text') return run.text
    const slot = slots[run.slot]
    if (slot === undefined) return ''
    kept.push(slot)
    return `{${kept.length - 1}}`
  })
  return { text: out.join(''), slots: kept }
}

/** What a Text block's editor keeps (`BlockInstance.editor`): the text, and the look of slot n, whose value is the block's input n. */
export interface TextEditorState {
  readonly text: string
  readonly slots: readonly SlotLook[]
}

export const textEditorOf = (editor: unknown): TextEditorState => {
  const kept = (typeof editor === 'object' && editor !== null ? editor : {}) as { text?: unknown; slots?: unknown }
  return { text: typeof kept.text === 'string' ? kept.text : '', slots: Array.isArray(kept.slots) ? (kept.slots as (SlotLook | null)[]).map((s) => s ?? {}) : [] }
}

/** The text with `count` slots: a new one goes to its end, those past the end are taken off it. */
export const resizeText = (editor: unknown, count: number): TextEditorState => {
  const { text, slots } = textEditorOf(editor)
  const had = templateRuns(text).filter((r) => r.kind === 'slot').length
  const added = Array.from({ length: Math.max(0, count - had) }, (_, i) => ` {${had + i}}`).join('')
  const looks = Array.from({ length: count }, (_, i) => slots[i] ?? {})
  return compactTemplate((text + added).trimStart(), looks)
}
