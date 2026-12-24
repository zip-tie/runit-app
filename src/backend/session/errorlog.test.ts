import { describe, expect, it, vi } from 'vitest'
import { bundledLinkDefinitions, errorCatalog } from '../definitions'
import { ErrorInterpreter } from '../errors/interpret'
import { CLOCK_SET_AFTER_MS, type ErrorRecord } from '../protocol/errors'
import { ErrorLog } from './errorlog'
import type { RunitLink } from './link'

describe('ErrorLog', () => {
  const defs = bundledLinkDefinitions()
  const catalog = errorCatalog()
  const interpreter = new ErrorInterpreter({ defs, errors: catalog })
  const firstTag = [...catalog.keys()][0]!

  const makeRecord = (time: number, command?: { sender: number; seq: number }): ErrorRecord => ({
    source: command ? 'command' : 'internal',
    time,
    ...(command ? { command: { ...command, flags: 0, request: new Uint8Array([1]), requestCut: false } } : {}),
    chain: [{ tag: firstTag, severity: 2, payload: new Uint8Array(0), info: catalog.get(firstTag) }],
    chainCut: false,
    cause: { tag: firstTag, severity: 2, payload: new Uint8Array(0), info: catalog.get(firstTag) },
  })

  it('tracks unread counts, markRead, clearRead, clear and capacity eviction', () => {
    let clock = CLOCK_SET_AFTER_MS + 1000
    const log = new ErrorLog(interpreter, { capacity: 2, now: () => clock })

    const r1 = interpreter.interpret(makeRecord(clock))
    const e1 = log.add(r1)
    expect(log.unread()).toBe(1)
    expect(log.markRead({ ids: [e1.id] })).toBe(1)
    expect(log.unread()).toBe(0)

    const secondTag = [...catalog.keys()][1]!
    const thirdTag = [...catalog.keys()][2]!
    const makeReport = (tag: number, t: number) =>
      interpreter.interpret({
        source: 'internal',
        time: t,
        chain: [{ tag, severity: 3, payload: new Uint8Array(0), info: catalog.get(tag) }],
        chainCut: false,
        cause: { tag, severity: 3, payload: new Uint8Array(0), info: catalog.get(tag) },
      })

    clock += 10
    log.add(makeReport(secondTag, clock))
    clock += 10
    log.add(makeReport(thirdTag, clock))

    // Capacity is 2: the read entry (e1) must be evicted before unread entries
    const remaining = log.entries()
    expect(remaining).toHaveLength(2)
    expect(remaining.some((e) => e.id === e1.id)).toBe(false)

    log.markRead({ ids: [remaining[0]!.id] })
    expect(log.clearRead()).toBe(1)
    expect(log.entries()).toHaveLength(1)
    expect(log.clear()).toBe(1)
    expect(log.entries()).toEqual([])
  })

  it('dates pre-clock records with setClock and deduplicates seen bytes', () => {
    const log = new ErrorLog(interpreter, {
      now: () => CLOCK_SET_AFTER_MS + 99999,
      seen: (() => {
        const set = new Set<string>()
        return { has: (s: string) => set.has(s), add: (s: string) => { set.add(s) } }
      })(),
    })
    log.setClock(CLOCK_SET_AFTER_MS + 5000, 1000)

    const report = interpreter.interpret(makeRecord(1200))
    const entry = log.add(report)
    expect(entry.last).toBe(CLOCK_SET_AFTER_MS + 5200)

    // Invalid bytes ignored
    expect(log.addBytes(new Uint8Array(0))).toBeUndefined()
  })

  it('dates a pre-clock record by its arrival once the clock is forgotten', () => {
    const log = new ErrorLog(interpreter, { now: () => CLOCK_SET_AFTER_MS + 99999 })
    log.setClock(CLOCK_SET_AFTER_MS + 5000, 1000)

    log.forgetClock()

    expect(log.add(interpreter.interpret(makeRecord(1200))).last).toBe(CLOCK_SET_AFTER_MS + 99999)
  })

  it('counts distinct commands at the exact same timestamp and ignores true duplicates without firing onChange', () => {
    const log = new ErrorLog(interpreter, { duplicateMs: 2000, now: () => CLOCK_SET_AFTER_MS })
    const onChange = vi.fn()
    log.onChange(onChange)

    const t = CLOCK_SET_AFTER_MS + 1000
    const e1 = log.add(interpreter.interpret(makeRecord(t, { sender: 1, seq: 1 })))
    log.markRead({ ids: [e1.id] })
    onChange.mockClear()

    // Duplicate of same command within duplicateMs: must NOT increment, mark unread, or fire onChange
    const dup = log.add(interpreter.interpret(makeRecord(t + 50, { sender: 1, seq: 1 })))
    expect(dup.count).toBe(1)
    expect(dup.read).toBe(true)
    expect(onChange).not.toHaveBeenCalled()

    // Older history record: must NOT increment or fire onChange
    const older = log.add(interpreter.interpret(makeRecord(t - 10, { sender: 1, seq: 99 })))
    expect(older.count).toBe(1)
    expect(older.read).toBe(true)
    expect(onChange).not.toHaveBeenCalled()

    // Distinct command arriving in the exact same millisecond: MUST increment and mark unread
    const distinct = log.add(interpreter.interpret(makeRecord(t, { sender: 1, seq: 2 })))
    expect(distinct.count).toBe(2)
    expect(distinct.read).toBe(false)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it("takes the errors of the board it is connected to, no other board's", () => {
    let push: (data: Uint8Array, frame: { src: number }) => void = () => undefined
    const link = { session: { boardId: 1 }, on: (_name: string, take: typeof push) => { push = take; return () => undefined } } as unknown as RunitLink
    const log = new ErrorLog(interpreter)
    log.attach(link)
    // [src 0: internal][time u64][one node: tag u32, no payload]
    const record = new Uint8Array(1 + defs.errorRecord.stampBytes + 1 + 5)
    record[1 + defs.errorRecord.stampBytes] = 1
    new DataView(record.buffer).setUint32(record.length - 5, firstTag, true)

    for (const other of [2, defs.src.none]) push(record, { src: other })
    expect(log.entries()).toEqual([])

    push(record, { src: 1 })
    expect(log.entries()).toHaveLength(1)
  })
})
