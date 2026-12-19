import { describe, expect, it, vi } from 'vitest'
import { bundledLinkDefinitions } from '../definitions'
import { decodeFrame } from '../protocol/frame'
import { CommandClient, CommandError } from './commands'

describe('CommandClient', () => {
  const defs = bundledLinkDefinitions()

  const makeClient = (overrides: Partial<ConstructorParameters<typeof CommandClient>[0]> = {}) => {
    let clock = 1000
    const sent: Uint8Array[] = []
    const send = vi.fn(async (frame: Uint8Array) => {
      sent.push(frame)
    })
    const client = new CommandClient({
      defs,
      src: 1,
      send,
      timeoutMs: 250,
      now: () => clock,
      ...overrides,
    })
    return {
      client,
      sent,
      send,
      advanceClock: (ms: number) => {
        clock += ms
      },
    }
  }

  it('resolves when a matching ANSWER frame arrives', async () => {
    vi.useFakeTimers()
    const { client, sent } = makeClient()

    const promise = client.request({ key: 5, body: new Uint8Array([0x01, 0x02]) }, { label: 'ping' })
    await Promise.resolve()
    expect(sent).toHaveLength(1)

    const reqFrame = decodeFrame(defs, sent[0]!)!
    client.onAnswer({
      kind: defs.kind.answer,
      flags: 0,
      error: false,
      src: 2,
      key: reqFrame.key,
      seq: reqFrame.seq,
      data: new Uint8Array([0xaa, 0xbb]),
    })

    await expect(promise).resolves.toEqual(new Uint8Array([0xaa, 0xbb]))
    expect(client.pending).toBe(0)
  })

  it('rejects with device-error when ANSWER has error bit set', async () => {
    vi.useFakeTimers()
    const { client, sent } = makeClient()

    const promise = client.request({ key: 5, body: new Uint8Array([0x01]) }, { label: 'bad-op' })
    const assertion = expect(promise).rejects.toSatisfy(
      (err: unknown) => err instanceof CommandError && err.code === 'device-error',
    )
    await Promise.resolve()

    const reqFrame = decodeFrame(defs, sent[0]!)!
    client.onAnswer({
      kind: defs.kind.answer,
      flags: 0,
      error: true,
      src: 2,
      key: reqFrame.key,
      seq: reqFrame.seq,
      data: new Uint8Array(0),
    })

    await assertion
  })

  it('rejects with timeout after fake timer advances', async () => {
    vi.useFakeTimers()
    const { client } = makeClient({ timeoutMs: 250 })

    const promise = client.request({ key: 5, body: new Uint8Array([0x01]) }, { label: 'slow-op' })
    const assertion = expect(promise).rejects.toSatisfy(
      (err: unknown) => err instanceof CommandError && err.code === 'timeout',
    )

    await vi.advanceTimersByTimeAsync(250)
    await assertion
    expect(client.pending).toBe(0)
  })

  it('invokes onStall once after stallAfter consecutive timeouts', async () => {
    vi.useFakeTimers()
    const onStall = vi.fn()
    const { client } = makeClient({ timeoutMs: 100, stallAfter: 2, onStall })

    const p1 = client.request({ key: 5, body: new Uint8Array([0x01]) })
    const a1 = expect(p1).rejects.toSatisfy((err: unknown) => err instanceof CommandError && err.code === 'timeout')
    await vi.advanceTimersByTimeAsync(100)
    await a1
    expect(onStall).not.toHaveBeenCalled()

    const p2 = client.request({ key: 5, body: new Uint8Array([0x02]) })
    const a2 = expect(p2).rejects.toSatisfy((err: unknown) => err instanceof CommandError && err.code === 'timeout')
    await vi.advanceTimersByTimeAsync(100)
    await a2
    expect(onStall).toHaveBeenCalledTimes(1)
  })

  it('rejects in-flight requests cleanly on cancelAll and close', async () => {
    vi.useFakeTimers()
    const { client } = makeClient()

    const p1 = client.request({ key: 5, body: new Uint8Array([0x01]) })
    const a1 = expect(p1).rejects.toSatisfy((err: unknown) => err instanceof CommandError && err.code === 'link-lost')
    await Promise.resolve()
    client.cancelAll('link-lost', 'Link dropped.')
    await a1

    const p2 = client.request({ key: 5, body: new Uint8Array([0x02]) })
    const a2 = expect(p2).rejects.toSatisfy((err: unknown) => err instanceof CommandError && err.code === 'not-connected')
    await Promise.resolve()
    client.close()
    await a2

    await expect(client.request({ key: 5, body: new Uint8Array([0x03]) })).rejects.toSatisfy(
      (err: unknown) => err instanceof CommandError && err.code === 'closed',
    )
  })

  it('resolves noReply requests immediately after send', async () => {
    vi.useFakeTimers()
    const { client, send } = makeClient()

    const result = await client.request({ key: 5, body: new Uint8Array([0x01]), noReply: true })
    expect(result).toEqual(new Uint8Array(0))
    expect(send).toHaveBeenCalledTimes(1)
    expect(client.pending).toBe(0)
  })
})
