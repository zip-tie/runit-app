/*
 * Reads a ZIP file (PKWARE APPNOTE 6.3.x: 4.3.7, 4.3.12, 4.3.16) as far as a package needs it: files stored or deflated, no
 * encryption, no ZIP64. The central directory says what is in it; the local headers only where the bytes start.
 */

const END_MAGIC = 0x06054b50
const ENTRY_MAGIC = 0x02014b50
const LOCAL_MAGIC = 0x04034b50
const END_SIZE = 22
const COMMENT_MAX = 0xffff
/** A package is small: more than this is a mistake, or a file made to fill the memory. */
const UNPACKED_MAX = 16 * 1024 * 1024

const inflate = async (bytes: Uint8Array): Promise<Uint8Array> => {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

const endOf = (view: DataView): number => {
  for (let at = view.byteLength - END_SIZE; at >= Math.max(0, view.byteLength - END_SIZE - COMMENT_MAX); at--) {
    if (view.getUint32(at, true) === END_MAGIC) return at
  }
  throw new Error('This file is no package: it is not a ZIP file.')
}

/** The files of the archive by name; folders are left out. */
export const readZip = async (bytes: Uint8Array): Promise<ReadonlyMap<string, Uint8Array>> => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const files = new Map<string, Uint8Array>()
  const end = endOf(view)
  let total = 0
  try {
    for (let at = view.getUint32(end + 16, true), left = view.getUint16(end + 10, true); left > 0; left--) {
      if (view.getUint32(at, true) !== ENTRY_MAGIC) throw new RangeError()
      const method = view.getUint16(at + 10, true)
      const packed = view.getUint32(at + 20, true)
      const size = view.getUint32(at + 24, true)
      const nameLength = view.getUint16(at + 28, true)
      const local = view.getUint32(at + 42, true)
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength))
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
      if (name.endsWith('/')) continue
      total += size
      if (total > UNPACKED_MAX) throw new Error('This file is too large for a package.')
      if (view.getUint32(local, true) !== LOCAL_MAGIC) throw new RangeError()
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      if (from + packed > bytes.length) throw new RangeError()
      const data = bytes.subarray(from, from + packed)
      if (method !== 0 && method !== 8) throw new Error(`${name} is packed in a way the app does not read.`)
      const file = method === 0 ? data.slice() : await inflate(data)
      if (file.length !== size) throw new RangeError()
      files.set(name, file)
    }
  } catch (error) {
    if (error instanceof RangeError || error instanceof TypeError) throw new Error('This file is damaged.')
    throw error
  }
  return files
}
