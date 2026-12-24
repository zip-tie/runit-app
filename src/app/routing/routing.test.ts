import { describe, expect, it } from 'vitest'
import { firmwareConst } from '@backend'
import { chipLinks, sessionChipState } from './connections'
import {
  decodeMatrixLinks,
  decodeProviderRows,
  modulePort,
  parsePort,
  PROV_STATE,
  PROV_TYPE,
  providerPort,
  sessionPort,
  takesSession,
  unreadSnapshot,
  withProviderNames,
} from './routing'

describe('routing', () => {
  it('round-trips module, provider and session ports through parsePort', () => {
    const mod = modulePort(5)
    expect(parsePort(mod)).toEqual({ kind: 'module', moduleId: 5 })

    const prov = providerPort(3)
    expect(parsePort(prov)).toEqual({ kind: 'provider', providerId: 3 })

    const sess = sessionPort(3, 9)
    expect(parsePort(sess)).toEqual({ kind: 'session', providerId: 3, moduleId: 9 })

    expect(parsePort(0x7f05)).toEqual({ kind: 'unknown', hi: 0x7f, lo: 5 })
  })

  it('decodes DATA_MATRIX LIST and PROVIDER LIST replies and handles empty buffers', () => {
    const from = modulePort(2)
    const to = providerPort(4)
    const dmBuf = new Uint8Array([1, from & 0xff, from >>> 8, to & 0xff, to >>> 8])
    expect(decodeMatrixLinks(dmBuf)).toEqual([{ from, to }])
    expect(decodeMatrixLinks(new Uint8Array(0))).toEqual([])

    const pvBuf = new Uint8Array([
      2,
      5, PROV_TYPE.uart, PROV_STATE.up | PROV_STATE.framed,
      1, PROV_TYPE.console, PROV_STATE.system | PROV_STATE.up,
    ])
    const rows = decodeProviderRows(pvBuf)
    expect(rows.map((r) => r.id)).toEqual([1, 5])
    expect(rows[0]!.system).toBe(true)
    expect(rows[1]!.framed).toBe(true)
    expect(decodeProviderRows(new Uint8Array(0))).toEqual([])
  })

  it('names the providers of a board not read yet, and says nothing of what they carry', () => {
    const { providers, sessions, links, gatt } = unreadSnapshot()
    expect(new Set(providers.map((p) => p.type))).toEqual(new Set([PROV_TYPE.console, PROV_TYPE.ble, PROV_TYPE.mqtt]))
    expect(new Set(providers.map((p) => p.id)).size).toBe(providers.length)
    expect([sessions, links, gatt]).toEqual([[], [], []])
  })

  it('puts a session only on a provider that carries frames and whose id a session port can hold', () => {
    const last = parsePort(sessionPort(0xff)) as { readonly providerId: number }
    expect(takesSession({ id: last.providerId, framed: true })).toBe(true)
    expect(takesSession({ id: last.providerId + 1, framed: true })).toBe(false)
    expect(takesSession({ id: 1, framed: false })).toBe(false)
    expect(takesSession({ id: firmwareConst('RUNIT_PROVIDER_BLE_BRIDGE'), framed: true })).toBe(true)
    expect(takesSession({ id: firmwareConst('RUNIT_PROVIDER_BLE_LOGS'), framed: true })).toBe(false)
    expect(takesSession({ id: firmwareConst('RUNIT_PROVIDER_BLE_TELEMETRY'), framed: true })).toBe(false)
  })

  it('applies trimmed provider names', () => {
    const snapshot = unreadSnapshot()
    const named = withProviderNames(snapshot, { '1': '  USB Console  ', '3': '   ' })
    expect(named.providers.find((p) => p.id === 1)?.name).toBe('USB Console')
    expect(named.providers.find((p) => p.id === 3)?.name).toBeUndefined()
  })

  it("shows a session's module as the app's only when the session lists it", () => {
    const spec = { moduleId: 5, name: 'Watch', short: 'WATCH', description: '', canIn: true, canOut: true }
    const links = chipLinks(spec, { kind: 'session', provider: 3 })
    expect(links).toHaveLength(2)
    const listed = { provider: 3, modules: [5] }

    expect(sessionChipState(links, spec, listed)).toBe('on')
    expect(sessionChipState(links.slice(1), spec, listed)).toBe('partial')
    expect(sessionChipState([], spec, listed)).toBe('off')
    // Another board's modules are linked on every session: they are not the app's
    expect(sessionChipState(links, spec, { provider: 3, modules: [9] })).toBe('off')
    expect(sessionChipState(links, spec, { provider: 4, modules: [5] })).toBe('off')
  })
})
