import type { DescriptorFile } from '../catalog/services'
import type { PackageAbout } from '../bundle'
import { readZip } from './zip'

/*
 * A package file (.runitpkg, runit-esp/tools/package): a ZIP with the author's folder (runit-package.json, descriptors, the drawing,
 * the guide, the sources) and the images a board loads, bin/<chip>.bin and bin/simulated-<chip>.bin. The build has checked it; the app looks again at what it
 * itself relies on, since a file can come from anywhere.
 */

export interface PackageImage {
  readonly bytes: Uint8Array
  /** Tells one build from another: the board says it of each package it has (`PackageSlot.crc`). */
  readonly crc: number
}

export interface PackageFile {
  readonly about: PackageAbout
  /** The driver by chip (`esp32s3`), as the board's profile names it (`platform`). */
  readonly drivers: Readonly<Record<string, PackageImage>>
  /** The models of the parts it drives, by the board's chip too: only a simulated board takes them. */
  readonly models: Readonly<Record<string, PackageImage>>
  readonly devices: readonly DescriptorFile[]
  readonly blocks: readonly DescriptorFile[]
  readonly parts: readonly DescriptorFile[]
  readonly simulations: readonly DescriptorFile[]
  /** The C it is built from, by file name: the drivers before the chips' models. */
  readonly sources: Readonly<Record<string, string>>
  /** The guide's HTML as the author wrote it: shown only cleaned. */
  readonly guide?: string
  /** The pictures of the guide by file name. */
  readonly pictures: Readonly<Record<string, Uint8Array>>
}

const NAME = /^[a-z][a-z0-9-]*\/[a-z][a-z0-9_]*$/
const VERSION = /^\d+\.\d+\.\d+$/
const IMAGE_MAGIC = 0x474b5052 // package.h, PACKAGE_MAGIC
const IMAGE_HEAD = 64
const CRC_AT = 60
const IMAGE = /^bin\/(simulated-)?([a-z0-9]+)\.bin$/
const SOURCE = /^[^/]+\.[ch]$/
const PICTURE = /\.(png|jpg|webp|svg)$/

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every((t) => typeof t === 'string')

export const readImage = (bytes: Uint8Array): PackageImage | undefined => {
  if (bytes.length < IMAGE_HEAD || bytes.length % 4 !== 0) return undefined
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return view.getUint32(0, true) === IMAGE_MAGIC ? { bytes, crc: view.getUint32(CRC_AT, true) } : undefined
}

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

const readAbout = (raw: unknown, devices: readonly string[]): PackageAbout => {
  if (!isObject(raw) || typeof raw.name !== 'string' || !NAME.test(raw.name) || typeof raw.version !== 'string' || !VERSION.test(raw.version)) {
    throw new Error('This file is no package: it does not say its name and version.')
  }
  return {
    name: raw.name, version: raw.version, license: typeof raw.license === 'string' ? raw.license : '', devices,
    ...(typeof raw.summary === 'string' ? { summary: raw.summary } : {}),
    ...(texts(raw.tags) ? { tags: raw.tags } : {}),
    ...(typeof raw.url === 'string' && raw.url.startsWith('https://') ? { url: raw.url } : {}),
  }
}

/** What a package file holds; throws, in words for the user, when it is none. */
export const readPackage = async (file: Uint8Array): Promise<PackageFile> => {
  const files = await readZip(file)
  const manifest = files.get('runit-package.json')
  if (!manifest) throw new Error('This file is no package: there is no runit-package.json in it.')
  const json = (name: string): unknown => {
    try {
      return JSON.parse(text(files.get(name)!))
    } catch {
      throw new Error(`${name} in this package is not readable.`)
    }
  }
  const documents = (kind: string): DescriptorFile[] => [...files.keys()]
    .filter((name) => name.startsWith(`${kind}_`) && name.endsWith('.json')).sort()
    .map((name) => ({ source: name, json: json(name) }))

  const devices = documents('device')
  const ids = devices.map(({ json: d }) => (isObject(d) && typeof d.id === 'string' ? d.id : undefined))
  if (ids.length === 0 || ids.includes(undefined)) throw new Error('This package brings no device type.')
  const about = readAbout(json('runit-package.json'), ids as string[])

  const drivers: Record<string, PackageImage> = {}
  const models: Record<string, PackageImage> = {}
  for (const [name, bytes] of files) {
    const [, simulated, chip] = IMAGE.exec(name) ?? []
    if (chip === undefined) continue
    const image = readImage(bytes)
    if (!image) throw new Error(`${name} in this package is damaged.`)
    if (simulated) models[chip] = image
    else drivers[chip] = image
  }
  if (Object.keys(drivers).length === 0) throw new Error('This package is not built: there is no driver for a board in it.')

  const guide = files.get('guide.html')
  return {
    about, drivers, models, devices, blocks: documents('block'), parts: documents('part'), simulations: documents('sim'),
    ...(guide ? { guide: text(guide) } : {}),
    sources: Object.fromEntries([...files.keys()].filter((name) => SOURCE.test(name))
      .sort((a, b) => Number(a.startsWith('sim_')) - Number(b.startsWith('sim_')) || a.localeCompare(b)).map((name) => [name, text(files.get(name)!)])),
    pictures: Object.fromEntries([...files].filter(([name]) => PICTURE.test(name) && !name.includes('/'))),
  }
}

/** -1, 0 or 1: `a` is the older version, the same, the newer one. */
export const compareVersions = (a: string, b: string): number => {
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)]
  const at = x.findIndex((n, i) => n !== y[i])
  return at < 0 ? 0 : Math.sign(x[at]! - y[at]!)
}
