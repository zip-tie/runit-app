import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions } from '../definitions'
import { fragment, Reassembler } from '../transport/framing'
import {
  decodeFrame,
  decodeHello,
  encodeFrame,
  encodeHello,
  encodeRequest,
  frameRequest,
  requestFrame,
} from './frame'
import { structSize } from '../catalog/structCodec'

describe('protocol frame and transport framing', () => {
  const defs = bundledLinkDefinitions()

  it('round-trips encodeFrame and decodeFrame with flags and error bit', () => {
    const payload = new Uint8Array([0x01, 0x02, 0x03])
    const encoded = encodeFrame(defs, {
      kind: defs.kind.request,
      flags: defs.flags.urgent | defs.flags.noReply,
      error: true,
      src: 0x0a,
      key: 0x12,
      seq: 0x1234,
    }, payload)

    const decoded = decodeFrame(defs, encoded)
    expect(decoded).toBeDefined()
    expect(decoded!.kind).toBe(defs.kind.request)
    expect(decoded!.flags).toBe(defs.flags.urgent | defs.flags.noReply)
    expect(decoded!.error).toBe(true)
    expect(decoded!.src).toBe(0x0a)
    expect(decoded!.key).toBe(0x12)
    expect(decoded!.seq).toBe(0x1234)
    expect(decoded!.data).toEqual(payload)
  })

  it('returns undefined when decoding buffers shorter than frameHead', () => {
    expect(decodeFrame(defs, new Uint8Array(0))).toBeUndefined()
    expect(decodeFrame(defs, new Uint8Array(defs.frameHead - 1))).toBeUndefined()
  })

  it('throws RangeError for invalid seq, src or key', () => {
    const empty = new Uint8Array(0)
    expect(() => encodeFrame(defs, { kind: defs.kind.request, src: 0, key: 0, seq: -1 }, empty)).toThrow(RangeError)
    expect(() => encodeFrame(defs, { kind: defs.kind.request, src: 0, key: 0, seq: 0x10000 }, empty)).toThrow(RangeError)
    expect(() => encodeFrame(defs, { kind: defs.kind.request, src: 256, key: 0, seq: 0 }, empty)).toThrow(RangeError)
    expect(() => encodeFrame(defs, { kind: defs.kind.request, src: 0, key: -1, seq: 0 }, empty)).toThrow(RangeError)
  })

  it('round-trips encodeRequest, requestFrame/frameRequest and hello frames', () => {
    const body = new Uint8Array([0x01, 0x05, 0xaa])
    const encodedReq = encodeRequest(defs, 7, 42, { key: 9, body, urgent: true })
    const decodedReq = decodeFrame(defs, encodedReq)
    expect(decodedReq).toBeDefined()
    expect(decodedReq!.kind).toBe(defs.kind.request)
    expect(decodedReq!.flags).toBe(defs.flags.urgent)
    expect(decodedReq!.src).toBe(7)
    expect(decodedReq!.key).toBe(9)
    expect(decodedReq!.seq).toBe(42)
    expect(decodedReq!.data).toEqual(body)

    const stored = requestFrame({ key: 9, body })
    expect(frameRequest(stored)).toEqual({ key: 9, body })
    expect(() => frameRequest(new Uint8Array([9]))).toThrow(RangeError)

    const hello = { id: 3, bootId: 0xdeadbeef, buildId: 0x12345678, peerBootId: 0x89abcdef, open: true }
    const helloBytes = encodeHello(defs, hello)
    expect(helloBytes.length).toBe(defs.frameHead + 1 + structSize('sys_session_hello_t'))
    const helloFrame = decodeFrame(defs, helloBytes)!
    expect(decodeHello(defs, helloFrame)).toEqual(hello)
    const first = encodeHello(defs, { id: 0xf0, bootId: 1, peerBootId: 0, open: false })
    expect(decodeHello(defs, decodeFrame(defs, first)!)).toEqual({ id: 0xf0, bootId: 1, buildId: 0, peerBootId: 0, open: false })
  })

  it('fragments and reassembles single- and multi-packet frames', () => {
    const reassembler = new Reassembler(defs)

    const small = new Uint8Array([1, 2, 3, 4])
    const singlePackets = fragment(defs, small, 20)
    expect(singlePackets).toHaveLength(1)
    expect(reassembler.push(singlePackets[0]!)).toEqual({ frame: small })

    const large = Uint8Array.from({ length: 50 }, (_, i) => i)
    const multiPackets = fragment(defs, large, 16)
    expect(multiPackets.length).toBeGreaterThan(1)
    for (let i = 0; i < multiPackets.length - 1; i++) {
      expect(reassembler.push(multiPackets[i]!)).toBeUndefined()
    }
    expect(reassembler.push(multiPackets[multiPackets.length - 1]!)).toEqual({ frame: large })
  })

  it('drops packets outside a frame, out of order, or exceeding frameMax', () => {
    const reassembler = new Reassembler(defs)
    const packets = fragment(defs, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), 5)
    expect(packets.length).toBeGreaterThanOrEqual(3)

    // Packet outside a frame
    const outside = reassembler.push(packets[1]!)
    expect(outside).toBeDefined()
    expect('dropped' in outside!).toBe(true)

    // Out-of-order packet inside a frame
    expect(reassembler.push(packets[0]!)).toBeUndefined()
    const outOfOrder = reassembler.push(packets[2]!)
    expect(outOfOrder).toBeDefined()
    expect('dropped' in outOfOrder!).toBe(true)

    // Frame exceeding frameMax
    const tooBig = new Uint8Array(defs.frameMax + 1)
    const bigPackets = fragment(defs, tooBig, defs.frameMax)
    let result = undefined
    for (const p of bigPackets) result = reassembler.push(p)
    expect(result).toBeDefined()
    expect('dropped' in result!).toBe(true)
  })
})
