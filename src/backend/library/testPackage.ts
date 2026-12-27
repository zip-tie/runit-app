import { crc32, deflateRawSync } from 'node:zlib'

/* Package files for the tests, as runit-esp/tools/package makes them: a ZIP with descriptors and images. */

const u16 = (n: number) => [n & 0xff, n >>> 8 & 0xff]
const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)]
const utf8 = (s: string) => new TextEncoder().encode(s)

/** A ZIP file; `stored` names are not deflated. */
export const zipOf = (files: Readonly<Record<string, string | Uint8Array>>, stored: readonly string[] = []): Uint8Array => {
  const out: number[] = []
  const directory: number[] = []
  for (const [name, content] of Object.entries(files)) {
    const bytes = typeof content === 'string' ? utf8(content) : content
    const method = stored.includes(name) ? 0 : 8
    const packed = method === 0 ? bytes : new Uint8Array(deflateRawSync(bytes))
    const common = [...u16(20), ...u16(0), ...u16(method), ...u32(0), ...u32(crc32(bytes)), ...u32(packed.length), ...u32(bytes.length), ...u16(name.length), ...u16(0)]
    directory.push(...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(out.length), ...utf8(name))
    out.push(...u32(0x04034b50), ...common, ...utf8(name), ...packed)
  }
  const count = Object.keys(files).length
  return Uint8Array.from([...out, ...directory, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(count), ...u16(count), ...u32(directory.length), ...u32(out.length), ...u16(0)])
}

/** An image of `size` bytes with this check value. */
export const imageOf = (crc: number, size = 64): Uint8Array => {
  const bytes = new Uint8Array(size).map((_, i) => i)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x474b5052, true)
  view.setUint32(60, crc, true)
  return bytes
}

export interface TestPackage {
  readonly name?: string
  readonly version?: string
  readonly device?: string
  readonly files?: Readonly<Record<string, string | Uint8Array>>
}

export const packageOf = ({ name = 'anna/fan', version = '1.2.3', device = 'fan', files = {} }: TestPackage = {}): Uint8Array => zipOf({
  'runit-package.json': JSON.stringify({ name, version, license: 'MIT', summary: 'A fan.', tags: ['air'] }),
  [`device_${device}.json`]: JSON.stringify({ kind: 'device-definition', id: device, alias: 'Fan', type_id: 20000 }),
  'bin/esp32s3.bin': imageOf(0x51),
  ...files,
})
