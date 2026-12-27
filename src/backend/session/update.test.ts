import { inflateSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bundledEnumValue, bundledLinkDefinitions, bundledServiceCatalog } from '../definitions'
import type { Request } from '../protocol/frame'
import { CommandError } from './commands'
import type { LinkState, RunitLink } from './link'
import { readFirmware, UPDATE_COMMANDS, updateFirmware } from './update'

const OLD = 0x11111111
const NEW = 0x22222222
const ROOM = 100_000
const STATE = (symbol: string) => bundledEnumValue('sys_update_state_e', symbol)

/** A file that says it is a firmware of build `build`, with a body that packs badly, so it takes many parts. */
const firmware = (build: number, size = 40_000): Uint8Array => {
  const file = new Uint8Array(size)
  for (let i = 0, x = 1; i < size; i++) file[i] = (x = (x * 1103515245 + 12345) & 0x7fffffff) >> 16
  const view = new DataView(file.buffer)
  file[0] = 0xe9
  view.setUint16(12, 9, true)
  view.setUint32(32, 0xabcd5432, true)
  view.setUint32(176, build, true)
  return file
}

/** A board's update commands as sys_update.md says them, behind a link that a test can break. */
class UpdateBoard {
  state: LinkState = 'connected'
  session = { bootId: 1 }
  build = OLD
  confirmed = true
  room = ROOM
  /** The new firmware crashes: the restart brings the old one back. */
  dies = false
  /** The part whose answer is lost with the link. */
  breakAt: number | undefined
  readonly order: string[] = []
  private step = STATE('SYS_UPDATE_IDLE')
  private got: number[] = []
  private packed = 0
  private next: number | undefined
  private readonly handlers = new Set<() => void>()
  readonly defs = bundledLinkDefinitions()
  readonly catalog = bundledServiceCatalog()

  get link(): RunitLink { return this as unknown as RunitLink }
  get running(): number { return this.build }

  onStatus(handler: () => void): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  private change(state: LinkState): void {
    this.state = state
    for (const handler of [...this.handlers]) handler()
  }

  async request({ key, body }: Request): Promise<Uint8Array> {
    const service = this.catalog.service(UPDATE_COMMANDS.service)
    if (key !== service.key) { // SYS RESTART
      this.order.push('RESTART')
      if (this.next !== undefined && !this.dies) { this.build = this.next; this.confirmed = false }
      this.step = this.dies ? STATE('SYS_UPDATE_TAKEN_BACK') : STATE('SYS_UPDATE_IDLE')
      this.session = { bootId: this.session.bootId + 1 }
      setTimeout(() => this.change('connected'), 1000) // first-ok: the fake timers'
      this.change('reconnecting')
      return new Uint8Array(0)
    }
    const command = [...service.commands.values()].find((c) => (c as { op?: number }).op === body[1] || (c as { code?: number }).code === body[1])!
    const view = new DataView(body.buffer, body.byteOffset, body.byteLength)
    if (command.id !== 'WRITE' && command.id !== 'INFO') this.order.push(command.id)
    switch (command.id) {
      case 'INFO': {
        const out = new DataView(new ArrayBuffer(14))
        out.setUint8(0, this.step)
        out.setUint8(1, this.confirmed ? 1 : 0)
        out.setUint32(2, this.room, true)
        out.setUint32(6, this.got.length, true)
        out.setUint32(10, this.build, true)
        return new Uint8Array(out.buffer)
      }
      case 'BEGIN':
        this.packed = view.getUint32(6, true)
        this.got = []
        this.step = STATE('SYS_UPDATE_WRITING')
        break
      case 'WRITE': {
        const at = view.getUint32(2, true)
        if (at !== this.got.length) throw new CommandError('order', 'device-error')
        this.got.push(...body.subarray(6))
        if (this.breakAt !== undefined && this.got.length > this.breakAt) {
          this.breakAt = undefined
          setTimeout(() => this.change('connected'), 1000) // first-ok: the fake timers'
          this.change('reconnecting')
          throw new CommandError('gone', 'link-lost')
        }
        break
      }
      case 'END': {
        expect(this.got.length).toBe(this.packed)
        this.next = readFirmware(new Uint8Array(inflateSync(Uint8Array.from(this.got))))!.build
        this.step = STATE('SYS_UPDATE_READY')
        break
      }
      case 'CONFIRM': this.confirmed = true; break
      case 'ABORT': this.step = STATE('SYS_UPDATE_IDLE'); break
    }
    return new Uint8Array(0)
  }
}

describe('a new firmware over the link', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }) })
  afterEach(() => { vi.useRealTimers() })

  /** Runs `work` with the clock going on whenever nothing else happens. */
  const run = async <T>(work: Promise<T>): Promise<T> => {
    let over = false
    const end = work.finally(() => { over = true })
    end.catch(() => undefined)
    while (!over) {
      await new Promise((resolve) => setImmediate(resolve))
      if (vi.getTimerCount() > 0) vi.advanceTimersToNextTimer()
    }
    return end
  }

  it('is sent whole, started and kept', async () => {
    const board = new UpdateBoard()
    const steps: string[] = []

    await run(updateFirmware(board.link, firmware(NEW), { onProgress: ({ step }) => { if (steps.at(-1) !== step) steps.push(step) } }))

    expect([board.running, board.confirmed]).toEqual([NEW, true])
    expect(board.order).toEqual(['BEGIN', 'END', 'RESTART', 'CONFIRM'])
    expect(steps).toEqual(['packing', 'sending', 'checking', 'restarting', 'confirming'])
  })

  it('goes on from what the board has when the link drops', async () => {
    const board = new UpdateBoard()
    board.breakAt = 10_000

    await run(updateFirmware(board.link, firmware(NEW)))

    expect(board.running).toBe(NEW)
    expect(board.order.filter((c) => c === 'BEGIN')).toHaveLength(1)
  })

  it('tells when the board went back to the one before', async () => {
    const board = new UpdateBoard()
    board.dies = true

    await expect(run(updateFirmware(board.link, firmware(NEW)))).rejects.toThrow('did not start')

    expect(board.running).toBe(OLD)
  })

  it('is dropped when the user stops it', async () => {
    const board = new UpdateBoard()
    const stop = new AbortController()

    await expect(run(updateFirmware(board.link, firmware(NEW), { signal: stop.signal, onProgress: ({ sent }) => { if (sent > 5000) stop.abort() } }))).rejects.toThrow()

    expect(board.order).toEqual(['BEGIN', 'ABORT'])
  })

  it('is not sent to a board with one slot, nor when it is no firmware', async () => {
    const board = new UpdateBoard()
    await expect(updateFirmware(board.link, new Uint8Array(1000))).rejects.toThrow('no firmware')
    board.room = 0

    await expect(updateFirmware(board.link, firmware(NEW))).rejects.toThrow('USB')

    expect(board.order).toEqual([])
  })
})
