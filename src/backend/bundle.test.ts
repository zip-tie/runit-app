import { describe, expect, it, vi } from 'vitest'
import { getRuntimeBundle, onRuntimeBundleChange, packRuntimeBundle, unpackRuntimeBundle } from './bundle'

describe('runtime bundle', () => {
  it('round-trips the full active descriptor bundle through gzip without stream backpressure deadlock', async () => {
    const active = getRuntimeBundle()
    const packed = await packRuntimeBundle(active)
    expect(packed.byteLength).toBeGreaterThan(0)

    const unpacked = await unpackRuntimeBundle(packed, 'test-pack')
    expect(unpacked.source).toBe('test-pack')
    expect(unpacked.services).toHaveLength(active.services.length)
    expect(unpacked.contracts).toHaveLength(active.contracts.length)
    expect(unpacked.devices).toHaveLength(active.devices.length)
    expect(unpacked.providers).toHaveLength(active.providers.length)
    expect(unpacked.blocks).toHaveLength(active.blocks.length)
    expect(active.simulation.length).toBeGreaterThan(0)
    expect(unpacked.simulation).toHaveLength(active.simulation.length)
    expect(unpacked.parts).toHaveLength(active.parts.length)
    expect(unpacked.guides).toEqual(active.guides)
    expect(unpacked.packages).toEqual(active.packages)
    expect(Object.keys(unpacked.boards ?? {})).toEqual(Object.keys(active.boards))
    expect(unpacked.enums).toBeDefined()
    expect(unpacked.limits).toBeDefined()
    expect(unpacked.firmware).toBeDefined()
  })

  it('subscribes and unsubscribes listeners cleanly via onRuntimeBundleChange()', () => {
    const handler = vi.fn()
    const off = onRuntimeBundleChange(handler)
    expect(typeof off).toBe('function')
    off()
    expect(handler).not.toHaveBeenCalled()
  })
})
