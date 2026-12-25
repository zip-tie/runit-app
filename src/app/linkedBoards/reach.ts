import type { DeviceRoute, RunitLink } from '@backend'
import { boardDeviceId } from '../devices/devices'
import type { ProjectDevice } from '../project/projectFile'
import type { RemoteBoard } from './useLinkedBoards'

/*
 * The boards the app reaches now, and where it asks for a device of one board's view: on the board the device is on,
 * never through the alias, so a command makes one hop at most (app, the connected board, a board linked with it). Pure.
 */

/**
 * By board: its link (the app's own connection, or the one through the connected board), and a text that tells it from
 * another one.
 */
export type Reach = ReadonlyMap<number, { readonly link: RunitLink; readonly key: string }>

/** The connected board (`own`, over `link`) and every board linked with it whose link is up. */
export const reachOf = (own: number | undefined, link: RunitLink, remotes: readonly Pick<RemoteBoard, 'key' | 'board' | 'link' | 'state'>[]): Reach => {
  if (own === undefined) return new Map()
  const linked = remotes.flatMap((r) => (r.board !== undefined && r.board !== own && r.state === 'connected' ? [[r.board, { link: r.link, key: r.key }] as const] : []))
  return new Map([...linked, [own, { link, key: 'own' }]])
}

/**
 * Where device `id` of a view is: `link`'s board, whose view it is, or (an alias) its own board, under its id there;
 * undefined when that one is not reached.
 */
export const routeOf = (devices: readonly ProjectDevice[], link: RunitLink, reach: Reach, id: number): DeviceRoute | undefined => {
  const alias = devices.find((d) => d.id === id && d.board !== undefined)
  if (!alias) return { link, device: id }
  const at = reach.get(alias.board!)
  return at && { link: at.link, device: boardDeviceId(alias) }
}

/**
 * Another text whenever the way to an alias of the view changes (`routeOf`): its board comes, goes or is reached by
 * another link.
 */
export const routesKey = (devices: readonly ProjectDevice[], reach: Reach): string =>
  [...new Set(devices.flatMap((d) => (d.board === undefined ? [] : [d.board])))].sort((a, b) => a - b).map((b) => `${b}:${reach.get(b)?.key ?? '-'}`).join(' ')
