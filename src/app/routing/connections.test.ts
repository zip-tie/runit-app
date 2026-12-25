import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions } from '@backend'
import type { SessionPeer } from '@backend'
import { connectionUse } from './connections'
import { unreadSnapshot } from './routing'

describe('who uses a connection', () => {
  const { src } = bundledLinkDefinitions()
  const providers = unreadSnapshot().providers.slice(0, 2)
  const [first, second] = providers.map((p) => p.id) as [number, number]
  const app = src.boardLast + 1
  const session = (provider: number, peerId: number, open = true): SessionPeer => ({ provider, open, peerId, safety: false, buildId: 0, deadmanMs: 0, openSeq: 1, modules: [] })
  const use = (sessions: readonly SessionPeer[], ownId: number | undefined = app) => connectionUse(providers, sessions, ownId, src).text

  it('is this app before anyone else on it', () => {
    expect(use([session(first, src.boardLast), session(second, app)])).toBe('This app is connected')
  })

  it('is another board, or another app, by the id of the peer', () => {
    expect(use([session(first, src.boardLast)])).toBe('Another board is connected')
    expect(use([session(first, app + 1)])).toBe('Another app is connected')
    expect(use([session(first, app + 1)], undefined)).toBe('Another app is connected')
  })

  it('is nobody with no open session on it', () => {
    expect(use([])).toBe('Not in use')
    expect(use([session(first, app, false), session(200, app)])).toBe('Not in use')
  })
})
