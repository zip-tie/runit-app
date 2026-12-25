import type { Layout } from './fieldTypes'

/*
 * Device- and config-dependent numeric field ranges (`ranges` and `by_config` in descriptors).
 */

/** One entry of a range that follows the device's config: when every field of `when` holds, min / max and the field's default (each a number, or a config field's id, times `scale`). */
export interface RangeByConfig {
  readonly when: Readonly<Record<string, unknown>>
  readonly min: number | string
  readonly max: number | string
  readonly default?: number | string
  readonly scale?: number
  readonly step?: number
}

/**
 * The range a device gives a field of one of its commands (`ranges` of its descriptor or of its board.json entry), by `COMMAND.field`.
 * `byConfig` (a descriptor's `by_config`) is resolved against one device's config by `rangesForConfig`.
 */
export type FieldRanges = Readonly<Record<string, { readonly min: number; readonly max: number; readonly step?: number; readonly default?: number; readonly byConfig?: readonly RangeByConfig[] }>>

/** The `ranges` of a descriptor as `FieldRanges`: an entry without a numeric min and max below it is left out. */
export const parseRanges = (json: unknown): FieldRanges => {
  const out: Record<string, FieldRanges[string]> = {}
  if (json && typeof json === 'object') {
    for (const [key, value] of Object.entries(json)) {
      const r = value as { min?: unknown; max?: unknown; step?: unknown; by_config?: unknown } | null
      if (!(r && typeof r.min === 'number' && typeof r.max === 'number' && r.min < r.max)) continue
      const byConfig = (Array.isArray(r.by_config) ? r.by_config : []).flatMap((e): RangeByConfig[] => {
        const entry = e as { when?: unknown; min?: unknown; max?: unknown; default?: unknown; scale?: unknown; step?: unknown } | null
        const end = (v: unknown) => typeof v === 'number' || typeof v === 'string'
        if (!entry || !entry.when || typeof entry.when !== 'object' || !end(entry.min) || !end(entry.max)) return []
        return [{ when: entry.when as Record<string, unknown>, min: entry.min as number | string, max: entry.max as number | string,
          ...(end(entry.default) ? { default: entry.default as number | string } : {}), ...(typeof entry.scale === 'number' ? { scale: entry.scale } : {}), ...(typeof entry.step === 'number' && entry.step > 0 ? { step: entry.step } : {}) }]
      })
      out[key] = { min: r.min, max: r.max, ...(typeof r.step === 'number' && r.step > 0 ? { step: r.step } : {}), ...(byConfig.length > 0 ? { byConfig } : {}) }
    }
  }
  return out
}

/**
 * The ranges for one device: each entry with `byConfig` takes the first one whose `when` holds in `config` (a config field's id as an
 * end reads its value, times `scale`), else its own min and max. A value the config does not have (yet) leaves the entry's own.
 */
export const rangesForConfig = (ranges: FieldRanges, config: Readonly<Record<string, unknown>>): FieldRanges => {
  const out: Record<string, FieldRanges[string]> = {}
  for (const [key, r] of Object.entries(ranges)) {
    const hit = r.byConfig?.find((e) => Object.entries(e.when).every(([field, value]) => config[field] === value))
    // A number is the end itself; a config field's id is its value, times scale.
    const end = (v: number | string): number | undefined => (typeof v === 'number' ? v : typeof config[v] === 'number' ? (config[v] as number) * (hit?.scale ?? 1) : undefined)
    const min = hit ? end(hit.min) : r.min
    const max = hit ? end(hit.max) : r.max
    const step = hit?.step ?? r.step
    const def = hit?.default !== undefined ? end(hit.default) : undefined
    out[key] = min !== undefined && max !== undefined && min !== max
      ? { min: Math.min(min, max), max: Math.max(min, max), ...(step !== undefined ? { step } : {}), ...(def !== undefined ? { default: def } : {}) }
      : { min: r.min, max: r.max, ...(r.step !== undefined ? { step: r.step } : {}) }
  }
  return out
}

/**
 * `layout` with the ranges a device gives the fields of command `command` (min, max, step and default replace the contract's). A number
 * default outside the device's range is moved to its nearest end: a slider starts on the scale.
 */
export const withRanges = (layout: Layout | undefined, command: string, ranges: FieldRanges | undefined): Layout | undefined => {
  if (!layout || !ranges) return layout
  const fields = layout.fields.map((f) => {
    const r = ranges[`${command}.${f.id}`]
    if (!r) return f
    const wanted = r.default ?? f.default
    const def = typeof wanted === 'number' ? { default: Math.min(r.max, Math.max(r.min, wanted)) } : {}
    return { ...f, min: r.min, max: r.max, ...(r.step !== undefined ? { step: r.step } : {}), ...def }
  })
  return { ...layout, fields }
}
