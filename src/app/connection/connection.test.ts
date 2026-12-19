import { describe, expect, it, vi } from 'vitest'
import type { BleDeviceRef, LinkState, LinkStatus, RunitLink } from '@backend'
import type { RememberedBoard } from './board'
import { BoardConnection, BLUETOOTH_OFF, NeedsUser, BluetoothOff, type BoardFinder, type BoardStore } from './connection'

function makeFakeLink() {
  const handlers = new Set<(status: LinkStatus) => void>()
  const link = {
    state: 'idle' as LinkState,
    onStatus: (h: (status: LinkStatus) => void) => {
      handlers.add(h)
      return () => handlers.delete(h)
    },
    connect: vi.fn(async () => {
      link.state = 'connected'
      for (const h of handlers) h({ state: 'connected' })
    }),
    disconnect: vi.fn(async () => {
      link.state = 'idle'
      for (const h of handlers) h({ state: 'idle' })
    }),
    request: vi.fn(async () => new Uint8Array(0)),
  }
  return link
}

const makeStore = (initial?: RememberedBoard) => {
  let value = initial
  const store: BoardStore = {
    read: () => value,
    write: vi.fn((next) => {
      value = next
    }),
  }
  return { store, get: () => value }
}

const board: RememberedBoard = { name: 'runIT-1', address: 'AA:BB:CC:DD:EE:FF' }
const ref: BleDeviceRef = { id: 'b1', name: 'runIT-1' }

describe('BoardConnection', () => {
  it('connects to a remembered board via finder.find() and falls back to choose() when none is remembered', async () => {
    const link = makeFakeLink()
    const finder: BoardFinder = {
      find: vi.fn(async () => ref),
      choose: vi.fn(async () => ({ ref, board })),
      cancel: vi.fn(),
    }
    const { store } = makeStore(board)
    const conn = new BoardConnection(link as unknown as RunitLink, finder, store, 100)

    await conn.connect()
    expect(finder.find).toHaveBeenCalledTimes(1)
    expect(link.connect).toHaveBeenCalledWith(ref, { retry: true })
    expect(conn.current.link).toBe('connected')

    const link2 = makeFakeLink()
    const { store: store2 } = makeStore(undefined)
    const conn2 = new BoardConnection(link2 as unknown as RunitLink, finder, store2, 100)
    await conn2.connect()
    expect(finder.choose).toHaveBeenCalledTimes(1)
    expect(store2.write).toHaveBeenCalledWith(board)
    expect(link2.connect).toHaveBeenCalledWith(ref, { retry: true })
  })

  it('retries after BluetoothOff using fake timers and falls back to choose() on NeedsUser', async () => {
    vi.useFakeTimers()
    const link = makeFakeLink()
    const find = vi.fn()
      .mockRejectedValueOnce(new BluetoothOff('off'))
      .mockResolvedValueOnce(ref)
    const finder: BoardFinder = {
      find,
      choose: vi.fn(async () => ({ ref, board })),
      cancel: vi.fn(),
    }
    const { store } = makeStore(board)
    const conn = new BoardConnection(link as unknown as RunitLink, finder, store, 100)

    const connecting = conn.connect()
    await Promise.resolve()
    await Promise.resolve()
    expect(conn.current.bluetoothOff).toBe(true)
    expect(conn.current.reason).toBe(BLUETOOTH_OFF)

    await vi.advanceTimersByTimeAsync(100)
    await connecting
    expect(find).toHaveBeenCalledTimes(2)
    expect(conn.current.bluetoothOff).toBe(false)
    expect(conn.current.link).toBe('connected')

    const link2 = makeFakeLink()
    const finder2: BoardFinder = {
      find: vi.fn(async () => { throw new NeedsUser('pick again') }),
      choose: vi.fn(async () => ({ ref, board })),
      cancel: vi.fn(),
    }
    const conn2 = new BoardConnection(link2 as unknown as RunitLink, finder2, makeStore(board).store, 100)
    await conn2.connect()
    expect(finder2.choose).toHaveBeenCalledTimes(1)
  })

  it('prevents auto() while choosing and ignores choose() resolution after close()', async () => {
    const link = makeFakeLink()
    let resolveChoose!: (v: { ref: BleDeviceRef; board: RememberedBoard }) => void
    const deferred = new Promise<{ ref: BleDeviceRef; board: RememberedBoard }>((resolve) => {
      resolveChoose = resolve
    })
    const finder: BoardFinder = {
      find: vi.fn(async () => ref),
      choose: vi.fn(() => deferred),
      cancel: vi.fn(),
    }
    const { store } = makeStore(board)
    const conn = new BoardConnection(link as unknown as RunitLink, finder, store, 100)

    // Enter choosing state via switchBoard
    const switching = conn.switchBoard()
    await Promise.resolve()
    await Promise.resolve()
    expect(conn.current.choosing).toBe(true)

    // auto() while choosing must NOT start seek/find
    conn.auto()
    expect(finder.find).not.toHaveBeenCalled()

    // close() while chooser is pending must prevent remembering/opening the board
    conn.close()
    resolveChoose({ ref, board })
    await switching

    expect(store.write).not.toHaveBeenCalled()
    expect(link.connect).not.toHaveBeenCalled()
  })
})
