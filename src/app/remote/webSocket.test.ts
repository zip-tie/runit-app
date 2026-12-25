import { describe, expect, it } from 'vitest'
// @ts-expect-error: a plain module of the desktop shell, without types
import { CLOSE, createReader, frameOf } from '../../../electron/webSocket.mjs'

/** A client's frame: masked. */
const masked = (first: number, data: Uint8Array): Uint8Array => {
  const mask = [1, 2, 3, 4]
  const size = data.length < 126 ? [0x80 | data.length] : [0x80 | 126, data.length >> 8, data.length & 0xff]
  return Uint8Array.from([first, ...size, ...mask, ...data.map((b, i) => b ^ mask[i % 4]!)])
}
const text = (s: string, first = 0x81) => masked(first, new TextEncoder().encode(s))
const read = (...chunks: Uint8Array[]) => { const reader = createReader(300); return chunks.flatMap((c) => reader.push(c)) }

describe('the bytes of a WebSocket', () => {
  it('are messages however they are cut', () => {
    const long = 'a'.repeat(200)
    const all = Uint8Array.from([...text('hello'), ...text(long)])
    expect(read(all)).toEqual([{ text: 'hello' }, { text: long }])
    expect(read(...[...all].map((b) => Uint8Array.of(b)))).toEqual([{ text: 'hello' }, { text: long }])
  })

  it('join a message sent in fragments, with a ping between them', () => {
    expect(read(text('he', 0x01), masked(0x89, Uint8Array.of(9)), text('llo', 0x80))).toEqual([{ ping: Buffer.from([9]) }, { text: 'hello' }])
  })

  it('end with a code when they are no text messages, and nothing is read after', () => {
    const wrong = [text('x', 0xc1), Uint8Array.of(0x81, 1, 120), text('x', 0x80), text('x', 0x82), masked(0x81, Uint8Array.of(0xff)), masked(0x81, new Uint8Array(301)), masked(0x88, Uint8Array.of(3, 232))]
    expect(wrong.map((bytes) => read(bytes, text('after')))).toEqual([CLOSE.protocol, CLOSE.protocol, CLOSE.protocol, CLOSE.noBinary, CLOSE.notText, CLOSE.tooLarge, CLOSE.normal].map((close) => [{ close }]))
    expect(read(masked(0x01, new Uint8Array(200)), masked(0x80, new Uint8Array(200)))).toEqual([{ close: CLOSE.tooLarge }])
  })

  it('have their length as long as it needs', () => {
    expect([5, 200, 70_000].map((n) => [...frameOf(1, Buffer.alloc(n)).subarray(0, 2)])).toEqual([[0x81, 5], [0x81, 126], [0x81, 127]])
  })
})
