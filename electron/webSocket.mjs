import { createHash } from 'node:crypto'

/*
 * The server's side of a WebSocket (RFC 6455), as much of it as the remote API needs: text messages, whole or in fragments, the
 * closing handshake, and pings that find a client which is gone without a word. No extensions. The desktop app is packed without
 * node_modules, so it brings its own.
 */

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const OP = { more: 0, text: 1, close: 8, ping: 9, pong: 10 }
export const CLOSE = { normal: 1000, leaving: 1001, protocol: 1002, noBinary: 1003, notText: 1007, tooLarge: 1009 }
/** A client is asked this often whether it is there, ms; one that has not answered by the next time is dropped. */
const PING_EVERY_MS = 5000
/** What a client may leave unread, bytes: one that reads slower than the values come is dropped. */
const UNREAD_MAX = 1024 * 1024

const keyFor = (key) => createHash('sha1').update(`${key}${GUID}`).digest('base64')

/** Why the request opens no WebSocket: the response that says so; undefined: it does. */
export const handshakeProblem = ({ method, headers }) => {
  if (method !== 'GET' || headers.upgrade?.toLowerCase() !== 'websocket') return { status: 400, error: 'This is no WebSocket request.' }
  if (headers['sec-websocket-version'] !== '13') return { status: 426, error: 'Use WebSocket version 13.' }
  if (Buffer.from(headers['sec-websocket-key'] ?? '', 'base64').length !== 16) return { status: 400, error: 'The WebSocket key is not readable.' }
  return undefined
}

/** One frame from the server: whole and not masked. */
export const frameOf = (op, data) => {
  const head = data.length < 126 ? Buffer.alloc(2) : data.length < 65_536 ? Buffer.alloc(4) : Buffer.alloc(10)
  head[0] = 0x80 | op
  if (data.length < 126) head[1] = data.length
  else if (data.length < 65_536) { head[1] = 126; head.writeUInt16BE(data.length, 2) }
  else { head[1] = 127; head.writeBigUInt64BE(BigInt(data.length), 2) }
  return Buffer.concat([head, data])
}

/**
 * Reads a client's bytes, however they were cut: `push` returns what is whole now, `{ text }`, `{ ping }`, `{ pong }` or
 * `{ close: code }`. After a close, asked for by the client or for what it did wrong, it reads nothing more.
 */
export const createReader = (max) => {
  let rest = Buffer.alloc(0)
  let parts
  let size = 0
  let ended = false
  /** The next frame of `rest`; undefined while it is not whole. */
  const next = () => {
    if (rest.length < 2) return undefined
    const [first, second] = rest
    const op = first & 0x0f
    const last = (first & 0x80) !== 0
    const short = second & 0x7f
    if ((first & 0x70) !== 0 || (second & 0x80) === 0) return { close: CLOSE.protocol }
    if (op >= OP.close && (!last || short > 125)) return { close: CLOSE.protocol }
    const wide = short === 126 ? 2 : short === 127 ? 8 : 0
    if (rest.length < 2 + wide) return undefined
    const length = wide === 0 ? short : wide === 2 ? rest.readUInt16BE(2) : Number(rest.readBigUInt64BE(2))
    if (length + size > max) return { close: CLOSE.tooLarge }
    const from = 2 + wide + 4
    if (rest.length < from + length) return undefined
    const mask = rest.subarray(from - 4, from)
    const data = Buffer.from(rest.subarray(from, from + length))
    for (let i = 0; i < length; i++) data[i] ^= mask[i & 3]
    rest = rest.subarray(from + length)
    return { op, last, data }
  }
  /** What a frame means; undefined: more has to come. */
  const read = ({ op, last, data }) => {
    if (op === OP.ping) return { ping: data }
    if (op === OP.pong) return { pong: true }
    if (op === OP.close) return { close: data.length >= 2 ? data.readUInt16BE(0) : CLOSE.normal }
    if (op === 2) return { close: CLOSE.noBinary }
    if (op !== OP.text && op !== OP.more) return { close: CLOSE.protocol }
    if ((op === OP.text) !== (parts === undefined)) return { close: CLOSE.protocol }
    parts = [...(parts ?? []), data]
    size += data.length
    if (!last) return undefined
    const all = Buffer.concat(parts)
    parts = undefined
    size = 0
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(all) } } catch { return { close: CLOSE.notText } }
  }
  return {
    push(bytes) {
      const found = []
      rest = Buffer.concat([rest, bytes])
      while (!ended) {
        const frame = next()
        if (!frame) break
        const event = 'close' in frame ? frame : read(frame)
        if (!event) continue
        found.push(event)
        ended = 'close' in event
      }
      return found
    },
  }
}

/**
 * Opens the WebSocket a request asked for (`handshakeProblem` found nothing). `onText(text)` hears each message, `onClose()` once that
 * it ended, however it did.
 */
export const openSocket = (request, socket, head, { max, onText, onClose }) => {
  const reader = createReader(max)
  let ended = false
  let there = true
  const end = () => {
    if (ended) return
    ended = true
    clearInterval(pings)
    onClose()
  }
  const send = (op, data) => {
    if (ended || !socket.writable) return
    if (socket.writableLength > UNREAD_MAX) socket.destroy()
    else socket.write(frameOf(op, data))
  }
  const close = (code) => {
    const reason = Buffer.alloc(2)
    reason.writeUInt16BE(code)
    send(OP.close, reason)
    socket.end(() => socket.destroy())
    end()
  }
  const hear = (bytes) => {
    for (const event of reader.push(bytes)) {
      if (ended) return
      if ('text' in event) onText(event.text)
      else if ('ping' in event) send(OP.pong, event.ping)
      else if ('pong' in event) there = true
      else close(event.close)
    }
  }
  const pings = setInterval(() => {
    if (!there) return socket.destroy()
    there = false
    send(OP.ping, Buffer.alloc(0))
  }, PING_EVERY_MS)
  socket.setNoDelay(true)
  if (head.length > 0) socket.unshift(head)
  socket.on('data', hear)
  socket.on('end', () => socket.end())
  socket.on('error', () => socket.destroy())
  socket.on('close', end)
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${keyFor(request.headers['sec-websocket-key'])}\r\n\r\n`)
  return { send: (text) => send(OP.text, Buffer.from(text)), close }
}
