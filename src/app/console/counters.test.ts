import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bundledEnumValue, bundledServiceCatalog, Services } from '@backend'
import type { Request, RunitLink } from '@backend'
import { COUNTERS_POLL_MS, followCounters } from './counters'
import type { CountersReading } from './counters'

const REMOTE_LOST = bundledEnumValue('stats_counter', 'STATS_REMOTE_LOST')
const VM_LOST = bundledEnumValue('stats_counter', 'STATS_VM_EVENTS_LOST')
const VM_MODULE = bundledEnumValue('module_id', 'MODULE_ID_VM')

/** LIST's answer: the number of the counters, then a code and a count each. */
const answer = (total: number, ...rows: readonly (readonly [code: number, count: number])[]): Uint8Array => {
  const view = new DataView(new ArrayBuffer(1 + 8 * rows.length))
  view.setUint8(0, total)
  rows.forEach(([code, count], i) => {
    view.setUint32(1 + 8 * i, code, true)
    view.setUint32(5 + 8 * i, count, true)
  })
  return new Uint8Array(view.buffer)
}

describe("the board's counters", () => {
  const catalog = bundledServiceCatalog()
  let request: ReturnType<typeof vi.fn<(request: Request) => Promise<Uint8Array>>>
  let readings: CountersReading[]
  let failures: string[]

  const follow = () => followCounters(new Services({ catalog, request } as unknown as RunitLink), {
    onRead: (reading) => readings.push(reading),
    onFailed: (reason) => failures.push(reason),
  })

  beforeEach(() => {
    vi.useFakeTimers()
    request = vi.fn<(request: Request) => Promise<Uint8Array>>()
    readings = []
    failures = []
  })

  it('are read by name, in the order of their codes, whatever order the board gives', async () => {
    request.mockResolvedValue(answer(2, [VM_LOST, 0xffffffff], [REMOTE_LOST, 3]))
    const stop = follow()
    await vi.advanceTimersByTimeAsync(0)
    stop()

    expect(request.mock.calls[0]![0].key).toBe(catalog.service('STATS').key)
    expect(readings).toHaveLength(1)
    expect(readings[0]!.total).toBe(2)
    expect(readings[0]!.counters.map((c) => [c.code, c.count])).toEqual([[REMOTE_LOST, 3], [VM_LOST, 0xffffffff]])
    for (const counter of readings[0]!.counters) {
      expect(counter.name).not.toMatch(/^STATS_|: counter/)
      expect(counter.description).toBeTruthy()
    }
  })

  it('without a name in the descriptors are told by their module, and the total says when some did not fit', async () => {
    request.mockResolvedValue(answer(9, [VM_MODULE * 0x10000 + 0x7fff, 1], [0xffff0002, 1]))
    const stop = follow()
    await vi.advanceTimersByTimeAsync(0)
    stop()

    expect(readings[0]!.total).toBe(9)
    expect(readings[0]!.counters[0]!.name).toMatch(/: counter 32767$/)
    expect(readings[0]!.counters[0]!.name).not.toMatch(/^Module /)
    expect(readings[0]!.counters[1]!.name).toBe('Module 65535: counter 2')
  })

  it('are read at once and then only every 10 s', async () => {
    request.mockResolvedValue(answer(0))
    const stop = follow()
    await vi.advanceTimersByTimeAsync(COUNTERS_POLL_MS - 1)
    expect(request).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(request).toHaveBeenCalledTimes(2)
    stop()
    await vi.advanceTimersByTimeAsync(5 * COUNTERS_POLL_MS)
    expect(request).toHaveBeenCalledTimes(2)
    expect(COUNTERS_POLL_MS).toBe(10_000)
  })

  it('are not asked for again while the board has not answered', async () => {
    let settle!: (data: Uint8Array) => void
    request.mockReturnValueOnce(new Promise((resolve) => { settle = resolve })).mockResolvedValue(answer(0))
    const stop = follow()
    await vi.advanceTimersByTimeAsync(3 * COUNTERS_POLL_MS)
    expect(request).toHaveBeenCalledTimes(1)
    settle(answer(0))
    await vi.advanceTimersByTimeAsync(COUNTERS_POLL_MS)
    expect(request).toHaveBeenCalledTimes(2)
    stop()
  })

  it('are read again after a failure, which is told', async () => {
    request.mockRejectedValueOnce(new Error('no answer')).mockResolvedValue(answer(0))
    const stop = follow()
    await vi.advanceTimersByTimeAsync(0)
    expect(failures).toEqual(['no answer'])
    await vi.advanceTimersByTimeAsync(COUNTERS_POLL_MS)
    expect(readings).toHaveLength(1)
    stop()
  })

  it('that arrive after the stop are dropped', async () => {
    let settle!: (data: Uint8Array) => void
    request.mockReturnValueOnce(new Promise((resolve) => { settle = resolve }))
    const stop = follow()
    stop()
    settle(answer(0))
    await vi.advanceTimersByTimeAsync(5 * COUNTERS_POLL_MS)
    expect(readings).toEqual([])
    expect(request).toHaveBeenCalledTimes(1)
  })
})
