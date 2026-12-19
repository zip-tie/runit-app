import { describe, expect, it } from 'vitest'
import { PayloadError } from '../catalog/codec'
import { bundledServiceCatalog } from '../definitions'
import { decodeAnswer, deviceCall, readAddressed, serviceCall } from './calls'
import { requestFrame } from './frame'

describe('protocol calls', () => {
  const catalog = bundledServiceCatalog()

  it('builds a serviceCall for SYS PING with key, body, side and label', () => {
    const call = serviceCall(catalog, 'SYS', 'PING')
    expect(call.entry.id).toBe('SYS')
    expect(call.command.id).toBe('PING')
    expect(call.request.key).toBe(catalog.service('SYS').key)
    expect(call.request.body.length).toBeGreaterThanOrEqual(2)
    expect(call.label).toBe('SYS PING')
  })

  it('round-trips deviceCall through requestFrame and readAddressed', () => {
    const call = deviceCall(catalog, 3, 'IO', 'LEVEL', { pin: 5 }, 'read')
    expect(call.side).toBe('read')
    expect(call.label).toBe('device 3 IO LEVEL read')

    const stored = requestFrame(call.request)
    const parsed = readAddressed(stored)
    expect(parsed).toBeDefined()
    expect(parsed!.key).toBe(call.request.key)
    expect(parsed!.target).toBe(3)
    expect(parsed!.dir).toBe(catalog.dirs.read)
    expect(parsed!.args.length).toBeGreaterThan(0)
  })

  it('decodes command answers according to descriptor returns', () => {
    const call = deviceCall(catalog, 3, 'IO', 'LEVEL', { pin: 5 }, 'read')
    const returns = call.command.read?.returns
    expect(returns).toBeDefined()
    const payload = new Uint8Array([5, 1]) // io_level_args_t: { pin: 5, level: 1 }
    expect(decodeAnswer(call, payload)).toEqual({ pin: 5, level: 1 })
  })

  it('throws PayloadError when passing unexpected args to a no-arg command or wrong shape', () => {
    expect(() => serviceCall(catalog, 'SYS', 'PING', { unexpected: 1 })).toThrow(PayloadError)
    expect(() => deviceCall(catalog, 3, 'IO', 'LEVEL', [{ pin: 5 }], 'read')).toThrow(PayloadError)
  })
})
