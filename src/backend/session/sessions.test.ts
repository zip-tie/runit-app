import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions } from '../definitions'
import { decodePeers, isBoardPeer } from './sessions'

describe("the board's sessions", () => {
  const { src } = bundledLinkDefinitions()

  /** PEERS's row: [provider][open][peer][safety][build u32][deadman u16][open_seq u16][modules u8 x 8]. */
  const row = (provider: number, open: boolean, peer: number, tail: { safety?: boolean; build?: number; deadmanMs?: number; openSeq?: number; modules?: number[] } = {}): number[] => {
    const { safety = false, build = 0, deadmanMs = 0, openSeq = 0, modules = [] } = tail
    return [
      provider, Number(open), peer, Number(safety),
      build & 0xff, (build >>> 8) & 0xff, (build >>> 16) & 0xff, build >>> 24,
      deadmanMs & 0xff, deadmanMs >>> 8,
      openSeq & 0xff, openSeq >>> 8,
      ...modules, ...new Array<number>(8 - modules.length).fill(0),
    ]
  }

  it('reads a row per session, with the modules a client has on it', () => {
    const board = row(5, true, 2, { safety: true, build: 0x01020304, deadmanMs: 500, openSeq: 0x0102 })
    const client = row(3, true, src.clientFirst, { modules: [1, 4, 12, 9, 7, 6, 5, 8] })

    expect(decodePeers(Uint8Array.of(2, ...board, ...client))).toEqual([
      { provider: 5, open: true, peerId: 2, safety: true, buildId: 0x01020304, deadmanMs: 500, openSeq: 0x0102, modules: [] },
      { provider: 3, open: true, peerId: src.clientFirst, safety: false, buildId: 0, deadmanMs: 0, openSeq: 0, modules: [1, 4, 12, 9, 7, 6, 5, 8] },
    ])
    expect(decodePeers(Uint8Array.of(0))).toEqual([])
  })

  it('tells a board by the id in its hello, whatever provider it is on', () => {
    const boardOn = (...args: Parameters<typeof row>) => isBoardPeer(decodePeers(Uint8Array.of(1, ...row(...args)))[0]!, src)

    expect(boardOn(5, true, 1)).toBe(true)
    expect(boardOn(3, true, src.boardLast)).toBe(true)
    expect(boardOn(5, true, src.none)).toBe(true) // a board that was given no id
    expect(boardOn(5, true, src.clientFirst)).toBe(false)
    expect(boardOn(5, false, src.none)).toBe(false) // no hello yet: it may be anyone
  })
})
