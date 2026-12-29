import { describe, expect, it } from 'vitest'
import { compareVersions, readPackage } from './packageFile'
import { imageOf, packageOf, zipOf } from './testPackage'
import { readZip } from './zip'

const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)

describe('readZip', () => {
  it('gives the files, packed or not', async () => {
    const files = await readZip(zipOf({ 'a.txt': 'aaaa'.repeat(500), 'b/c.txt': 'plain' }, ['b/c.txt']))
    expect([...files.keys()]).toEqual(['a.txt', 'b/c.txt'])
    expect(text(files.get('a.txt'))).toBe('aaaa'.repeat(500))
    expect(text(files.get('b/c.txt'))).toBe('plain')
  })

  it('refuses what is no ZIP file, and one that is cut', async () => {
    await expect(readZip(new Uint8Array(100))).rejects.toThrow('not a ZIP')
    const whole = zipOf({ 'a.txt': 'hello hello hello' })
    await expect(readZip(whole.subarray(20))).rejects.toThrow('damaged')
  })
})

describe('readPackage', () => {
  it('reads who made it, its descriptors, its images and its guide', async () => {
    const file = await readPackage(packageOf({ files: {
      'part_fan.json': '{"id":"fan"}', 'block_fan.json': '{"id":"fan"}', 'sim_fan.json': '{"id":"fan"}', 'sim_fan.c': 'code', 'z_fan.c': 'driver', 'fan.h': 'head',
      'guide.html': '<h1>Fan</h1>', 'fan.png': Uint8Array.of(1, 2), 'bin/esp32.bin': imageOf(0x53),
      'bin/simulated-esp32s3.bin': imageOf(0x52), 'bin/simulated-esp32.bin': imageOf(0x54),
    } }))
    expect(file.about).toEqual({ name: 'anna/fan', version: '1.2.3', license: 'MIT', summary: 'A fan.', tags: ['air'], devices: ['fan'] })
    const crcs = (images: typeof file.drivers) => Object.fromEntries(Object.entries(images).map(([chip, image]) => [chip, image.crc]))
    expect(crcs(file.drivers)).toEqual({ esp32s3: 0x51, esp32: 0x53 })
    expect(crcs(file.models)).toEqual({ esp32s3: 0x52, esp32: 0x54 })
    expect([file.devices, file.parts, file.blocks, file.simulations].map((list) => list.map((d) => d.source))).toEqual([['device_fan.json'], ['part_fan.json'], ['block_fan.json'], ['sim_fan.json']])
    expect(file.guide).toBe('<h1>Fan</h1>')
    expect(Object.entries(file.sources)).toEqual([['fan.h', 'head'], ['z_fan.c', 'driver'], ['sim_fan.c', 'code']])
    expect(Object.keys(file.pictures)).toEqual(['fan.png'])
  })

  it('says what a file lacks', async () => {
    await expect(readPackage(zipOf({ 'a.txt': '' }))).rejects.toThrow('no runit-package.json')
    await expect(readPackage(packageOf({ name: 'Fan' }))).rejects.toThrow('name and version')
    await expect(readPackage(packageOf({ files: { 'device_fan.json': '{' } }))).rejects.toThrow('device_fan.json in this package is not readable')
    await expect(readPackage(packageOf({ files: { 'bin/esp32s3.bin': 'no image' } }))).rejects.toThrow('bin/esp32s3.bin in this package is damaged')
    await expect(readPackage(zipOf({ 'runit-package.json': '{"name":"a/b","version":"1.0.0"}', 'device_b.json': '{"id":"b"}' }))).rejects.toThrow('not built')
  })
})

describe('compareVersions', () => {
  it('goes by the numbers, not the letters', () => {
    expect([compareVersions('1.10.0', '1.9.9'), compareVersions('1.0.0', '1.0.0'), compareVersions('0.9.0', '1.0.0')]).toEqual([1, 0, -1])
  })
})
