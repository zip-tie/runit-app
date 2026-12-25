import { describe, expect, it } from 'vitest'
import { bundledLinkDefinitions, bundledServiceCatalog, requestFrame, serviceCall } from '@backend'
import { emptySettings } from '../project/projectFile'
import type { ProjectSettings } from '../project/projectFile'
import { modulePort, OWN_PROVIDERS, providerPort, sessionPort } from '../routing/routing'
import type { MatrixLink } from '../routing/routing'
import { channelLinks, forwardTargets, routeCalls, routesSection, sameRoutes } from './channelRoutes'

describe('what the project\'s channels carry', () => {
  const defs = bundledLinkDefinitions()
  const catalog = bundledServiceCatalog()
  const { log, watch } = defs.keys as { log: number; watch: number }
  const usb = OWN_PROVIDERS[0]!.id
  const channel = (provider: number, carries: number[] = [], forwards: number[] = []) => ({ provider, carries, forwards })
  const ble = (...channels: ReturnType<typeof channel>[]): ProjectSettings =>
    ({ ...emptySettings(), gatt: [{ uuid: 0xee00, characteristics: channels.map((c) => ({ ...c, chr: 0xee00 + c.provider, framed: false, name: '' })) }] })
  const logs: MatrixLink = { from: modulePort(log), to: providerPort(16) }
  const frame = (command: 'CONNECT' | 'DISCONNECT', l: MatrixLink) => requestFrame(serviceCall(catalog, 'DATA_MATRIX', command, { ...l }, 'write').request)

  it('is a link each way the module has, and one out to each provider that is there', () => {
    expect(channelLinks(defs, [channel(16, [log])], [])).toEqual([logs])
    expect(channelLinks(defs, [channel(16, [watch])], [])).toEqual([{ from: modulePort(watch), to: providerPort(16) }, { from: providerPort(16), to: modulePort(watch) }])
    expect(channelLinks(defs, [channel(16, [], [usb, 99, 16])], [usb, 16])).toEqual([{ from: providerPort(16), to: providerPort(usb) }])
  })

  it('may go on to the board\'s own providers and the project\'s channels', () => {
    expect(forwardTargets(ble(channel(16), channel(17)), [])).toEqual([...OWN_PROVIDERS.map((p) => p.id), 16, 17])
  })

  it('is the same on the board whatever others link to the channel, a session too', () => {
    const channels = [channel(16, [log])]
    const others = [{ from: providerPort(usb), to: providerPort(16) }, { from: providerPort(16), to: sessionPort(16) }, { from: modulePort(log), to: providerPort(usb) }]
    expect(sameRoutes([logs], [logs, ...others], channels)).toBe(true)
    expect(sameRoutes([logs], others, channels)).toBe(false)
    expect(sameRoutes([], [logs], channels)).toBe(false)
  })

  it('is applied by what differs alone', () => {
    const old = { from: providerPort(16), to: providerPort(usb) }
    expect(routeCalls(catalog, [logs], [old], [channel(16, [log])]).map((c) => requestFrame(c.request))).toEqual([frame('DISCONNECT', old), frame('CONNECT', logs)])
    expect(routeCalls(catalog, [logs], [logs], [channel(16, [log])])).toEqual([])
  })

  it('is stored as the data matrix\'s record, none when nothing is carried', () => {
    expect(routesSection(defs, catalog, ble(channel(16, [log])), [])).toEqual({ id: catalog.service('DATA_MATRIX').recordId, frames: [frame('CONNECT', logs)] })
    expect(routesSection(defs, catalog, ble(channel(16)), [])).toBeUndefined()
  })
})
