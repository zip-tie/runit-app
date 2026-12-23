import type { LinkDefinitions } from '../definitions'

/*
 * Whole frames over a stream of bytes with text and noise in it (the board's console: link_frame.md "stream"): `00 <COBS of the
 * frame and its CRC16> 00`, so a zero is only ever a border. Bytes between two borders that are no frame are the console's text,
 * dropped silently.
 */

const CRC_BYTES = 2
/** COBS: a code of 0xFF is 254 bytes with no zero after them. */
const COBS_MAX = 0xff

/** CRC-16/CCITT-FALSE, the CRC of every frame on a stream. */
export const crc16 = (data: Uint8Array): number => {
  let crc = 0xffff
  for (const byte of data) {
    crc ^= byte << 8
    for (let bit = 0; bit < 8; bit++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff
  }
  return crc
}

export const cobsEncode = (data: Uint8Array): Uint8Array => {
  const out = new Uint8Array(data.length + Math.ceil((data.length + 1) / (COBS_MAX - 1)) + 1)
  let code = 0
  let at = 1
  for (const byte of data) {
    if (byte !== 0) out[at++] = byte
    if (byte === 0 || at - code === COBS_MAX) {
      out[code] = at - code
      code = at++
    }
  }
  out[code] = at - code
  return out.subarray(0, at)
}

/** The bytes; undefined when `code` is no COBS. */
export const cobsDecode = (code: Uint8Array): Uint8Array | undefined => {
  const out = new Uint8Array(code.length)
  let length = 0
  for (let at = 0; at < code.length;) {
    const step = code[at]!
    if (step === 0 || at + step > code.length) return undefined
    out.set(code.subarray(at + 1, at + step), length)
    length += step - 1
    at += step
    if (step < COBS_MAX && at < code.length) out[length++] = 0
  }
  return out.subarray(0, length)
}

/** A frame as it goes on the stream. The border before it ends whatever came before. */
export const wrapFrame = (frame: Uint8Array): Uint8Array => {
  const body = new Uint8Array(frame.length + CRC_BYTES)
  body.set(frame)
  new DataView(body.buffer).setUint16(frame.length, crc16(frame), true)
  const code = cobsEncode(body)
  const out = new Uint8Array(code.length + 2)
  out.set(code, 1)
  return out
}

/** Takes the stream in the pieces it comes in, and gives the frames in it. */
export class FrameStream {
  private readonly pending: Uint8Array
  private length = 0

  constructor(private readonly defs: LinkDefinitions) {
    const body = defs.frameMax + CRC_BYTES
    this.pending = new Uint8Array(body + Math.ceil(body / (COBS_MAX - 1)) + 1)
  }

  push(chunk: Uint8Array): Uint8Array[] {
    const frames: Uint8Array[] = []
    let from = 0
    for (let end = chunk.indexOf(0); end >= 0; end = chunk.indexOf(0, from)) {
      this.keep(chunk.subarray(from, end))
      const frame = this.take()
      if (frame) frames.push(frame)
      from = end + 1
    }
    this.keep(chunk.subarray(from))
    return frames
  }

  /** Text longer than any frame is counted, not kept. */
  private keep(part: Uint8Array): void {
    if (this.length + part.length <= this.pending.length) this.pending.set(part, this.length)
    this.length += part.length
  }

  private take(): Uint8Array | undefined {
    const { length } = this
    this.length = 0
    if (length > this.pending.length) return undefined
    const body = cobsDecode(this.pending.subarray(0, length))
    if (!body || body.length < this.defs.frameHead + CRC_BYTES) return undefined
    const frame = body.slice(0, -CRC_BYTES)
    return crc16(frame) === new DataView(body.buffer, body.byteOffset).getUint16(frame.length, true) ? frame : undefined
  }
}
