import { describe, expect, it, vi } from 'vitest'
import { encodeStruct } from '../catalog/structCodec'
import { bundledLinkDefinitions, bundledServiceCatalog } from '../definitions'
import { deviceCall } from '../protocol/calls'
import type { Request } from '../protocol/frame'
import { WATCH_COMMANDS } from '../protocol/watches'
import type { RunitLink } from './link'
import { Watches } from './watches'

type StreamHandler = (data: Uint8Array) => void
type StatusHandler = (status: { state: string }) => void

function makeFakeLink() {
  const defs = bundledLinkDefinitions()
  const catalog = bundledServiceCatalog()
  const streams = new Map<string, Set<StreamHandler>>()
  const statuses = new Set<StatusHandler>()
  const requests: { req: Request; label?: string }[] = []

  const link = {
    defs,
    catalog,
    clientId: 1,
    state: 'connected' as string,
    on: (stream: string, handler: StreamHandler) => {
      let set = streams.get(stream)
      if (!set) streams.set(stream, (set = new Set()))
      set.add(handler)
      return () => set!.delete(handler)
    },
    onStatus: (handler: StatusHandler) => {
      statuses.add(handler)
      return () => statuses.delete(handler)
    },
    request: vi.fn(async (req: Request, opts?: { label?: string }) => {
      requests.push({ req, label: opts?.label })
      return new Uint8Array(0)
    }),
  }

  return {
    link: link as unknown as RunitLink,
    raw: link,
    requests,
    emitWatch(owner: number, id: number, status: number, payload: Uint8Array) {
      const hdr = encodeStruct('sys_watch_entry_hdr', { owner, id, status })
      const frame = new Uint8Array(hdr.length + payload.length)
      frame.set(hdr, 0)
      frame.set(payload, hdr.length)
      for (const h of streams.get('watches') ?? []) h(frame)
    },
    setState(state: string) {
      link.state = state
      for (const h of statuses) h({ state })
    },
  }
}

const makeSpec = () => ({ head: { trigger: 'SYS_WATCH_PERIODIC', period: 10, max_silence: 0 }, read: new Uint8Array([1, 2, 3]) })

describe('Watches', () => {
  it('dispatches watch stream entries only for its own owner', async () => {
    const fake = makeFakeLink()
    const watches = new Watches(fake.link)
    const received: Uint8Array[] = []

    const stop = await watches.add(makeSpec(), (entry) => received.push(entry.data))
    fake.emitWatch(2, 1, fake.raw.defs.status.ok, new Uint8Array([0xaa])) // other owner
    fake.emitWatch(1, 1, fake.raw.defs.status.ok, new Uint8Array([0xbb])) // our owner

    expect(received).toEqual([new Uint8Array([0xbb])])
    await stop()
    expect(fake.requests.at(-1)?.label).toBe(`${WATCH_COMMANDS.service} ${WATCH_COMMANDS.remove}`)
  })

  it('follow() decodes ok answers and passes undefined on failed reads', async () => {
    const fake = makeFakeLink()
    const watches = new Watches(fake.link)
    const ioCall = deviceCall(fake.raw.catalog, 3, 'IO', 'LEVEL', { pin: 5 }, 'read')
    const values: unknown[] = []

    const stop = await watches.follow(ioCall, { trigger: 'every', periodMs: 100 }, (val) => values.push(val))
    fake.emitWatch(1, 1, fake.raw.defs.status.ok, new Uint8Array([5, 1]))
    fake.emitWatch(1, 1, fake.raw.defs.status.error, new Uint8Array(0))

    expect(values).toEqual([{ pin: 5, level: 1 }, undefined])
    await stop()
  })

  it('does not leave orphaned watches on the board or keep re-adding when closed during addAll()', async () => {
    const fake = makeFakeLink()
    const watches = new Watches(fake.link)
    await watches.add(makeSpec(), () => {})
    await watches.add(makeSpec(), () => {})
    fake.requests.length = 0

    let resolveFirst!: (v: Uint8Array<ArrayBuffer>) => void
    const deferred = new Promise<Uint8Array<ArrayBuffer>>((resolve) => {
      resolveFirst = resolve
    })
    const addLabel = `${WATCH_COMMANDS.service} ${WATCH_COMMANDS.add}`
    const removeLabel = `${WATCH_COMMANDS.service} ${WATCH_COMMANDS.remove}`
    const sentAdd: number[] = []
    const sentRemove: number[] = []

    fake.raw.request.mockImplementation((req: Request, opts?: { label?: string }) => {
      if (opts?.label === addLabel) {
        sentAdd.push(req.body[2]!) // watch id field
        if (sentAdd.length === 1) return deferred
      }
      if (opts?.label === removeLabel) {
        sentRemove.push(req.body[2]!)
      }
      return Promise.resolve(new Uint8Array(0))
    })

    fake.setState('disconnected')
    fake.setState('connected') // triggers addAll()
    await Promise.resolve()
    expect(sentAdd).toHaveLength(1)

    // Close while first watch's re-ADD is still in flight
    watches.close()
    resolveFirst(new Uint8Array(0))
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    // Second watch must never be re-added after close, and first watch must be removed
    expect(sentAdd).toHaveLength(1)
    expect(sentRemove).toEqual([sentAdd[0]])
  })
})
