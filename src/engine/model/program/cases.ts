/*
 * The values of a switch's cases, one per output: a number, a text, or null for a case that stands for its place (0, 1, 2).
 * The block keeps them in `BlockInstance.editor` as `{ cases }`; the `switch-cases` codec turns them into its state.
 */

export type CaseValue = number | string | null

/** The editor id of a block with cases (`BlockType.editor`). */
export const CASES_EDITOR = 'switch-cases'

const isCase = (v: unknown): v is CaseValue => v === null || typeof v === 'number' || typeof v === 'string'

/** The value of each of `count` cases, as the block's editor keeps them. */
export const casesOf = (editor: unknown, count: number): readonly CaseValue[] => {
  const kept = typeof editor === 'object' && editor !== null ? (editor as { cases?: unknown }).cases : undefined
  const cases = Array.isArray(kept) ? kept : []
  return Array.from({ length: count }, (_, i) => (isCase(cases[i]) ? cases[i] : null))
}

/** The cases cut or grown to `count`: a new one after a number is the next number no case has. */
export const resizeCases = (cases: readonly CaseValue[], count: number): readonly CaseValue[] => {
  const out = cases.slice(0, count)
  const used = new Set(out.map((v, i) => v ?? i))
  while (out.length < count) {
    const last = out.length ? out[out.length - 1] ?? out.length - 1 : -1
    let next: CaseValue = null
    if (typeof last === 'number') {
      next = last + 1
      while (used.has(next)) next += 1
      used.add(next)
    }
    out.push(next === out.length ? null : next)
  }
  return out
}

const TEXT_SHOWN = 16

/** A case as its output is called: `5`, `"on"`; one without a value by its place. */
export const caseText = (value: CaseValue, place: number): string =>
  typeof value === 'string' ? `"${value.length > TEXT_SHOWN ? `${value.slice(0, TEXT_SHOWN - 1)}…` : value}"` : String(value ?? place)
