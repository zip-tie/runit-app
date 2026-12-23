import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions } from '../definitions'
import { cobsDecode, cobsEncode, crc16, FrameStream, wrapFrame } from './streamFraming'

const defs = bundledLinkDefinitions()
const text = (value: string) => new TextEncoder().encode(value)
const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]))
const counting = (length: number, from = 0) => Uint8Array.from({ length }, (_, i) => (i + from) & 0xff)

describe('stream framing', () => {
  it('has the CRC of the firmware', () => {
    expect(crc16(text('123456789'))).toBe(0x29b1)
  })

  it.each([
    ['nothing', [], [1]],
    ['a zero', [0], [1, 1]],
    ['zeros inside', [0x11, 0x22, 0, 0x33], [3, 0x11, 0x22, 2, 0x33]],
  ])('encodes %s as COBS', (_name, data, code) => {
    expect([...cobsEncode(Uint8Array.from(data))]).toEqual(code)
  })

  it.each([253, 254, 255, 508, 509, 1000])('gives %i bytes back, with no zero on the way', (length) => {
    for (const from of [0, 1]) {
      const code = cobsEncode(counting(length, from))

      expect(code.includes(0)).toBe(false)
      expect(cobsDecode(code)).toEqual(counting(length, from))
    }
  })

  it.each([[[0]], [[5, 1, 2]]])('takes %j for no COBS', (code) => {
    expect(cobsDecode(Uint8Array.from(code))).toBeUndefined()
  })
})

describe('FrameStream', () => {
  it('finds the frames among the text, in whatever pieces they come', () => {
    const frames = [counting(20), counting(defs.frameMax, 3)]
    const bytes = join(text('I (12) boot\r\n'), wrapFrame(frames[0]!), text('W (13) low\n'), wrapFrame(frames[1]!), wrapFrame(frames[0]!))
    for (const piece of [1, 7, bytes.length]) {
      const stream = new FrameStream(defs)
      const got: Uint8Array[] = []
      for (let at = 0; at < bytes.length; at += piece) got.push(...stream.push(bytes.subarray(at, at + piece)))

      expect(got).toEqual([frames[0], frames[1], frames[0]])
    }
  })

  it('drops a damaged frame and text longer than any frame, and takes the next one', () => {
    const damaged = wrapFrame(counting(20, 1))
    damaged[5] = damaged[5]! ^ 0x40

    const got = new FrameStream(defs).push(join(damaged, text('x'.repeat(2 * defs.frameMax)), wrapFrame(counting(9, 1))))

    expect(got).toEqual([counting(9, 1)])
  })
})
