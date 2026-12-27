import type { CatalogEntry, ServiceCatalog } from '@backend'
import type { BoardDescriptor } from '../devices/boardDescriptor'
import { baseConfig, nextDeviceId } from '../devices/devices'
import type { DeviceInfo } from '../devices/devices'
import type { BoardPart } from '../project/projectFile'

/*
 * The Display tab, pure: turning the screen on.
 */

/** The backlight in percent of its full duty, as the slider shows it, and back: 100 % is the full duty. */
export const percentOfDuty = (duty: number, full: number): number => Math.round((duty / full) * 100)
export const dutyOfPercent = (percent: number, full: number): number => Math.round((percent / 100) * full)

/** The board's own displays: another board's display in the project (a remote device) is that board's page's, never this one's. */
export const boardDisplays = (devices: readonly DeviceInfo[]): DeviceInfo[] =>
  devices.filter((d) => d.board === undefined && d.type?.contracts.includes('DISPLAY'))

/** The SPI bus a screen goes on: the first there is. */
export const spiBus = (devices: readonly DeviceInfo[]): DeviceInfo | undefined =>
  devices.find((d) => d.board === undefined && d.type?.contracts.includes('SPI'))

/**
 * The board's part with a screen: an SPI colour display on the first SPI bus there is (`devices`: the board's and the
 * project's). Unchanged when there is no bus (turned on in Interfaces, never here) or the catalog has no such display.
 */
export const withScreen = (part: BoardPart, devices: readonly DeviceInfo[], board: BoardDescriptor, catalog: ServiceCatalog, scope?: Parameters<typeof baseConfig>[2]): BoardPart => {
  const busField = (t: CatalogEntry) => t.config?.fields.find((f) => f.requiresContract === 'SPI')
  const type = [...catalog.devices.values()].find((t) => t.contracts.includes('DISPLAY') && busField(t))
  const bus = spiBus(devices)
  if (!type || !bus) return part
  const config = { ...baseConfig(type, board, scope), [busField(type)!.id]: bus.id }
  return { ...part, devices: [...part.devices, { id: nextDeviceId(part, board), type: type.id, name: type.label, config, defaults: [] }] }
}
