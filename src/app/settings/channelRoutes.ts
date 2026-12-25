import { requestFrame, serviceCall } from '@backend'
import type { LinkDefinitions, ServiceCall, ServiceCatalog } from '@backend'
import type { DeviceInfo, Section } from '../devices/devices'
import type { ChannelRoutes, ProjectSettings } from '../project/projectFile'
import { chipLinks } from '../routing/connections'
import { OWN_PROVIDERS, parsePort, providerPort, standardModulePorts, uartProviderNames } from '../routing/routing'
import type { MatrixLink } from '../routing/routing'

/*
 * What the project's own Bluetooth and MQTT channels carry (`ChannelRoutes`), as links of the board's data matrix.
 *
 *   record   the CONNECTs of the data matrix's settings record, run after the channels and the UARTs exist
 *   apply    the links the board lacks made, those the project no longer has taken away
 */

const MATRIX = 'DATA_MATRIX'

export interface RoutedChannel extends ChannelRoutes {
  readonly provider: number
}

export const bluetoothChannels = (settings: ProjectSettings): RoutedChannel[] => (settings.gatt ?? []).flatMap((s) => s.characteristics)
export const projectChannels = (settings: ProjectSettings): RoutedChannel[] => [...bluetoothChannels(settings), ...(settings.mqttChannels ?? [])]

/** The providers a channel may forward to: those that are there whenever the project runs (the board's own, its channels, its framed UARTs). */
export const forwardTargets = (settings: ProjectSettings, devices: readonly DeviceInfo[]): number[] =>
  [...OWN_PROVIDERS.map((p) => p.id), ...projectChannels(settings).map((c) => c.provider), ...Object.keys(uartProviderNames(devices)).map(Number)]

/** The links the channels need; a forward to a provider that is not one of `targets` is left out. */
export const channelLinks = (defs: LinkDefinitions, channels: readonly RoutedChannel[], targets: readonly number[]): MatrixLink[] => {
  const modules = standardModulePorts(defs)
  return channels.flatMap((c) => [
    ...modules.filter((m) => c.carries?.includes(m.moduleId)).flatMap((m) => chipLinks(m, { kind: 'provider', provider: c.provider })),
    ...(c.forwards ?? []).filter((to) => to !== c.provider && targets.includes(to)).map((to) => ({ from: providerPort(c.provider), to: providerPort(to) })),
  ])
}

/** The board's links that say what these channels carry: theirs with modules, and out to providers. A session's links are not the project's. */
const ofChannels = (live: readonly MatrixLink[], channels: readonly RoutedChannel[]): MatrixLink[] => {
  const ports = new Set(channels.map((c) => providerPort(c.provider)))
  return live.filter((l) => (ports.has(l.from) && ['module', 'provider'].includes(parsePort(l.to).kind)) || (ports.has(l.to) && parsePort(l.from).kind === 'module'))
}

const without = (links: readonly MatrixLink[], others: readonly MatrixLink[]): MatrixLink[] =>
  links.filter((l) => !others.some((o) => o.from === l.from && o.to === l.to))

/** Whether the board carries on these channels what the project says. */
export const sameRoutes = (wanted: readonly MatrixLink[], live: readonly MatrixLink[], channels: readonly RoutedChannel[]): boolean => {
  const have = ofChannels(live, channels)
  return without(wanted, have).length === 0 && without(have, wanted).length === 0
}

const call = (catalog: ServiceCatalog, command: 'CONNECT' | 'DISCONNECT', { from, to }: MatrixLink): ServiceCall =>
  serviceCall(catalog, MATRIX, command, { from, to }, 'write')

/** The commands that bring these channels to `wanted`, from the links the board has now. */
export const routeCalls = (catalog: ServiceCatalog, wanted: readonly MatrixLink[], live: readonly MatrixLink[], channels: readonly RoutedChannel[]): ServiceCall[] => {
  const have = ofChannels(live, channels)
  return [...without(have, wanted).map((l) => call(catalog, 'DISCONNECT', l)), ...without(wanted, live).map((l) => call(catalog, 'CONNECT', l))]
}

/** The data matrix's settings record; undefined when no channel carries anything. */
export const routesSection = (defs: LinkDefinitions, catalog: ServiceCatalog, settings: ProjectSettings, devices: readonly DeviceInfo[]): Section | undefined => {
  const links = channelLinks(defs, projectChannels(settings), forwardTargets(settings, devices))
  return links.length > 0 ? { id: catalog.service(MATRIX).recordId!, frames: links.map((l) => requestFrame(call(catalog, 'CONNECT', l).request)) } : undefined
}
