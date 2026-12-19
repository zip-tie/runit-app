import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions } from '@backend'
import {
  decodeMatrixLinks,
  decodeProviderRows,
  modulePort,
  offlinePreviewSnapshot,
  parsePort,
  PROV_STATE,
  PROV_TYPE,
  providerPort,
  sessionPort,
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

  it('applies trimmed provider names and produces a valid offline preview snapshot', () => {
    const snapshot = offlinePreviewSnapshot(bundledLinkDefinitions())
    expect(snapshot.providers.length).toBeGreaterThan(0)
    expect(snapshot.links.length).toBeGreaterThan(0)
    for (const link of snapshot.links) {
      expect(parsePort(link.from).kind).not.toBe('unknown')
      expect(parsePort(link.to).kind).not.toBe('unknown')
    }

    const named = withProviderNames(snapshot, { '1': '  USB Console  ', '3': '   ' })
    expect(named.providers.find((p) => p.id === 1)?.name).toBe('USB Console')
    expect(named.providers.find((p) => p.id === 3)?.name).toBeUndefined()
  })
})
