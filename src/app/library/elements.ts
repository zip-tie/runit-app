import type { ActiveBundle, CatalogEntry, PackageAbout, ServiceCatalog } from '@backend'
import { categoryLabel } from '../devices/categories'
import { isBuiltinType } from '../devices/devices'
import { searchIndex } from './search'
import type { SearchIndex } from './search'

/*
 * The elements of the library: every device type a user can add, from the firmware or from a package, with what the search looks at.
 */

export interface LibraryElement {
  /** The device type's id. */
  readonly id: string
  readonly name: string
  /** One sentence: what it is good for. */
  readonly summary: string
  readonly category: string
  readonly type: CatalogEntry
  /** The package it comes from; absent: it is in the firmware. */
  readonly pack?: PackageAbout
  readonly guide?: string
}

/** What the chips' own controllers and the test device are: no part to put on a desk. */
const NO_ELEMENT = new Set(['bus', 'virtual'])

/** Whether a device type has a page in the library. */
export const isElement = (type: CatalogEntry): boolean => !isBuiltinType(type) && !NO_ELEMENT.has(type.category ?? '')

/** What an element is connected to: a bus, a driver of motors, or pins of the board. */
export type ElementConnection = 'I2C' | 'SPI' | 'UART' | 'Bridge' | 'Pins'
export const CONNECTIONS: readonly ElementConnection[] = ['I2C', 'SPI', 'UART', 'Pins', 'Bridge']
const BY_CONTRACT: Readonly<Record<string, ElementConnection>> = { I2C: 'I2C', SPI: 'SPI', UART: 'UART', HBRIDGE: 'Bridge' }

export const connectionOf = ({ type }: Pick<LibraryElement, 'type'>): ElementConnection => {
  for (const field of type.config?.fields ?? []) {
    const by = field.requiresContract && BY_CONTRACT[field.requiresContract]
    if (by) return by
  }
  return 'Pins'
}

/** The supply an element takes ("3.0 to 5.5 V"), by its first terminal that says it; undefined when its descriptor does not. */
export const supplyOf = ({ type }: Pick<LibraryElement, 'type'>): string | undefined => {
  const range = type.powerPins?.find((p) => p.voltage && p.kind !== 'gnd')?.voltage
  const volts = (mV: number) => (mV / 1000).toFixed(1)
  if (!range) return undefined
  return range.min === range.max ? `${volts(range.min)} V` : `${volts(range.min)} to ${volts(range.max)} V`
}

/** The elements for a board of this chip (all of them without one), by name. */
export const libraryElements = (catalog: ServiceCatalog, { packages, guides }: Pick<ActiveBundle, 'packages' | 'guides'>, platform?: string): LibraryElement[] =>
  [...catalog.devices.values()]
    .filter((type) => isElement(type) && (!type.platform || !platform || type.platform === platform))
    .map((type) => {
      const pack = packages.find((p) => p.devices.includes(type.id))
      return {
        id: type.id, name: type.label, summary: pack?.summary ?? type.description ?? '', category: type.category ?? 'other', type,
        ...(pack ? { pack } : {}),
        ...(guides[type.id] !== undefined ? { guide: guides[type.id]! } : {}),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))

const textOf = (html: string): string => html.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;/g, ' ')

export const elementIndex = (elements: readonly LibraryElement[]): SearchIndex<LibraryElement> => searchIndex(elements, ({ name, id, summary, category, type, pack, guide }) => [
  { text: `${name} ${id.replaceAll('_', ' ')}`, weight: 10 },
  { text: [...type.tags, ...(pack?.tags ?? [])].join(' '), weight: 6 },
  { text: `${categoryLabel(category)} ${type.contracts.join(' ').replaceAll('_', ' ')}`, weight: 5 },
  { text: summary, weight: 4 },
  { text: type.description ?? '', weight: 3 },
  { text: pack?.name.split('/')[0] ?? '', weight: 3 },
  { text: guide ? textOf(guide) : '', weight: 1 },
])
