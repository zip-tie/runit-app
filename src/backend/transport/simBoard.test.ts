import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error: a plain module of the desktop shell, without types
import { createSimBoard, nudged } from '../../../electron/simBoard.mjs'

const NOTHING = Uint8Array.of(0)
const LONG_MS = 10_000

const aLine = () => {
  const written: number[][] = []
  const socket = Object.assign(new EventEmitter(), {
    write: (data: Uint8Array, done?: () => void) => { written.push([...data]); done?.() },
  })
  return { socket, written, send: nudged(socket, NOTHING) as (data: Uint8Array, done?: () => void) => void }
}

describe('a serial line of the simulated board', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('gets one empty write after the last command, so the emulator hands that over', () => {
    const { written, send } = aLine()
    const done = vi.fn()

    send(Uint8Array.of(1, 2), done)
    send(Uint8Array.of(3))
    expect(done).toHaveBeenCalledOnce()
    expect(written).toEqual([[1, 2], [3]])

    vi.advanceTimersByTime(LONG_MS)
    expect(written).toEqual([[1, 2], [3], [0]])
  })

  it('gets nothing more once it is closed', () => {
    const { socket, written, send } = aLine()

    send(Uint8Array.of(1))
    socket.emit('close')
    vi.advanceTimersByTime(LONG_MS)

    expect(written).toEqual([[1]])
  })
})

describe('the chip of the simulated board', () => {
  it('is the one it is started with, and stays that until another is asked for', async () => {
    const built: string[] = []
    const board = createSimBoard({ buildDir: (chip: string) => { built.push(chip); return `no-such-folder/${chip}` }, flashFile: () => '', onData: () => {}, onClosed: () => {} })

    await expect(board.start('esp32')).rejects.toThrow('run.py --target esp32')
    await expect(board.start()).rejects.toThrow('is not built')

    expect(built).toEqual(['esp32', 'esp32'])
  })
})
