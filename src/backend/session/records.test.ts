import { describe, expect, it } from 'vitest'
import { crc32, frameImage, parseImage } from './records'

describe('records', () => {
  it('computes IEEE 802.3 CRC-32', () => {
    expect(crc32(new Uint8Array(0))).toBe(0x00000000)
    const digits = new TextEncoder().encode('123456789')
    expect(crc32(digits)).toBe(0xcbf43926)
  })

  it('round-trips frameImage and parseImage', () => {
    expect(parseImage(frameImage([]))).toEqual([])

    const single = [new Uint8Array([0x01, 0x02, 0x03])]
    expect(parseImage(frameImage(single))).toEqual(single)

    const multi = [
      new Uint8Array([0xaa]),
      new Uint8Array([0x01, 0x02, 0x03, 0x04]),
      Uint8Array.from({ length: 300 }, (_, i) => i & 0xff),
    ]
    expect(parseImage(frameImage(multi))).toEqual(multi)
  })

  it('throws RangeError when packing an empty frame', () => {
    expect(() => frameImage([new Uint8Array(0)])).toThrow(RangeError)
  })

  it('returns undefined when parsing truncated or zero-length images', () => {
    expect(parseImage(new Uint8Array([0x01]))).toBeUndefined()
    expect(parseImage(new Uint8Array([0x03, 0x00, 0xaa]))).toBeUndefined()
    expect(parseImage(new Uint8Array([0x00, 0x00]))).toBeUndefined()
  })
})
