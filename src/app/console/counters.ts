import { bundledEnums, errorText } from '@backend'
import type { LeadAnswer, ServiceCatalog, Services } from '@backend'

/*
 * The board's counters (stats_counter.md): what its modules count where nothing can be reported, such as events a full queue lost.
 * One command reads them all. The board sends codes; the names come with the descriptors. They change seldom and nobody waits for
 * them, so they are read rarely: at once, then COUNTERS_POLL_MS after each answer (or failure).
 */

export const COUNTERS_POLL_MS = 10_000

const STATS = { service: 'STATS', list: 'LIST', code: 'code', count: 'count' } as const

export interface Counter {
  readonly code: number
  readonly name: string
  readonly description?: string
  /** All that was counted since the board started. */
  readonly count: number
}

export interface CountersReading {
  readonly counters: readonly Counter[]
  /** How many counters the board has: more than `counters` when they did not fit in its answer. */
  readonly total: number
}

/** The name of a counter the descriptors do not have: its module's name and its number there (`STATS_CODE`). */
const unnamed = (code: number): string => {
  const module = code >>> 16
  const alias = bundledEnums().module_id?.members.find((m) => m.value === module)?.alias
  return `${alias ?? `Module ${module}`}: counter ${code & 0xffff}`
}

/** The answer of LIST with the counters' names, in the order of their codes (the board gives none). */
export const countersOf = (catalog: ServiceCatalog, { lead, rows }: LeadAnswer): CountersReading => {
  const returns = catalog.command(catalog.service(STATS.service), STATS.list).read?.returns
  const known = returns?.kind === 'struct' ? returns.layout.fields.find((f) => f.id === STATS.code)?.choices : undefined
  const counters = (rows as readonly Readonly<Record<string, unknown>>[]).map((row): Counter => {
    const code = Number(row[STATS.code])
    const named = known?.find((c) => c.value === code)
    return { code, name: named?.label ?? unnamed(code), ...(named?.description ? { description: named.description } : {}), count: Number(row[STATS.count]) }
  })
  return { counters: counters.sort((a, b) => a.code - b.code), total: lead }
}

/** What a follower hears: the counters, or why they were not read this time. */
export interface CountersListener {
  readonly onRead: (reading: CountersReading) => void
  readonly onFailed: (reason: string) => void
}

/** Reads the counters now and then rarely, until the returned stop. */
export const followCounters = (services: Services, { onRead, onFailed }: CountersListener): (() => void) => {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const read = async () => {
    try {
      const { value } = await services.call(STATS.service, STATS.list, undefined, { side: 'read' })
      if (!stopped) onRead(countersOf(services.catalog, value as LeadAnswer))
    } catch (error) {
      if (!stopped) onFailed(errorText(error))
    }
    if (!stopped) timer = setTimeout(() => void read(), COUNTERS_POLL_MS)
  }
  void read()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
