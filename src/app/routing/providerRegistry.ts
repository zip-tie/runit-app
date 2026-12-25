import type { BoardPart } from '../project/projectFile'
import { freshId, namedIds } from '../project/references'
import type { LiveProvider } from './routing'
import { providerTitle } from './connections'
import { ownProvider, PROV_TYPE, uartProviderNames } from './routing'
import type { DeviceInfo } from '../devices/devices'
import { projectChannels } from '../settings/channelRoutes'

/*
 * The app's one register of provider ids: every id something holds, whoever holds it. A screen that picks or makes a provider
 * asks the register (`isFree`, `freeFrom`), never its own list, so two parts of the app cannot give one id twice.
 *
 *   board    a provider the board has now (its own, a UART's, one made over the link)
 *   way      a Bluetooth way of the project (made at Apply / Write)
 */

export type ProviderHolder = 'board' | 'way'

export interface ProviderEntry {
  readonly id: number
  readonly holder: ProviderHolder
  /** The board's own: what it carries. Else the user's name, else what it is, with a number when several are alike. */
  readonly name: string
}

export interface ProviderRegistry {
  readonly entries: ReadonlyMap<number, ProviderEntry>
  /** Nothing holds the id (`except`: an id the caller itself holds counts as free). */
  readonly isFree: (id: number, except?: number) => boolean
  /** The id of a new provider: the lowest of `from`..`to` nothing holds, nor a block, a forward or a name left of a removed one names (`freshId`). */
  readonly freeFrom: (from: number, to: number) => number | undefined
  /** How the app shows a provider: its name. The id is never shown. */
  readonly name: (id: number) => string
}

export function buildProviderRegistry(inputs: {
  readonly live: readonly LiveProvider[]
  readonly project: BoardPart
  readonly devices: readonly DeviceInfo[]
}): ProviderRegistry {
  const { live, project, devices } = inputs
  const names = { ...project.providerNames, ...uartProviderNames(devices) }
  const held: { id: number; holder: ProviderHolder; base: string; given: string }[] = []
  const seen = new Set<number>()
  const add = (id: number, holder: ProviderHolder, base: string) => {
    if (seen.has(id)) return
    seen.add(id)
    held.push({ id, holder, base, given: ownProvider(id) ? base : names[String(id)]?.trim() ?? '' })
  }
  for (const p of live) add(p.id, 'board', providerTitle(p.id, p.type))
  for (const s of project.settings.gatt ?? []) for (const c of s.characteristics) add(c.provider, 'way', providerTitle(c.provider, PROV_TYPE.ble))
  for (const ch of project.settings.mqttChannels ?? []) add(ch.provider, 'way', providerTitle(ch.provider, PROV_TYPE.mqtt))
  // Unnamed providers of one kind are told apart by a number, in the order of their ids.
  const kinds = new Map<string, number[]>()
  for (const h of held.filter((o) => !o.given).sort((a, b) => a.id - b.id)) kinds.set(h.base, [...(kinds.get(h.base) ?? []), h.id])
  const entries = new Map<number, ProviderEntry>(held.map((h) => {
    const same = kinds.get(h.base) ?? []
    const name = h.given || (same.length > 1 ? `${h.base} ${same.indexOf(h.id) + 1}` : h.base)
    return [h.id, { id: h.id, holder: h.holder, name }]
  }))
  return {
    entries,
    isFree: (id, except) => id === except || !entries.has(id),
    freeFrom: (from, to) => freshId(from, to, new Set(entries.keys()), new Set([...namedIds(project, 'mqtt_channel'), ...namedIds(project, 'ble_channel'), ...projectChannels(project.settings).flatMap((c) => c.forwards ?? []), ...Object.keys(project.providerNames ?? {}).map(Number)])),
    name: (id) => entries.get(id)?.name ?? names[String(id)]?.trim() ?? 'Provider',
  }
}
