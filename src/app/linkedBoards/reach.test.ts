import { describe, expect, it } from 'vitest'
import type { RunitLink } from '@backend'
import type { ProjectDevice } from '../project/projectFile'
import { reachOf, routeOf, routesKey } from './reach'

const linkOf = (name: string) => ({ name }) as unknown as RunitLink
const [app, toB, toC] = [linkOf('app'), linkOf('B'), linkOf('C')]
/** The app is on board 1 (A); boards 2 (B) and 3 (C) are linked with it. */
const remotes = (b: 'connected' | 'reconnecting', c: 'connected' | 'idle') => [
  { key: '1/uart:1', board: 2, link: toB, state: b } as const,
  { key: '3/uart:2', board: 3, link: toC, state: c } as const,
]
const device = (id: number, board?: number, remoteId?: number): ProjectDevice => ({ id, type: 'servo', name: `d${id}`, ...(board === undefined ? {} : { board }), ...(remoteId === undefined ? {} : { remoteId }) })

describe('where a device is asked for', () => {
  const reach = reachOf(1, app, remotes('connected', 'idle'))

  it('is this board for its own device, installed or not in the project', () => {
    expect(routeOf([device(20)], toB, reach, 20)).toEqual({ link: toB, device: 20 })
    expect(routeOf([], toB, reach, 3)).toEqual({ link: toB, device: 3 })
  })

  it("is the connected board itself for a linked board's alias of its device", () => {
    expect(routeOf([device(21, 1, 5)], toB, reach, 21)).toEqual({ link: app, device: 5 })
  })

  it("is the linked board for the connected board's alias of its device", () => {
    expect(routeOf([device(21, 2)], app, reach, 21)).toEqual({ link: toB, device: 21 })
  })

  it('is nowhere for a device of a board that is not reached', () => {
    expect(routeOf([device(21, 3, 5)], toB, reach, 21)).toBeUndefined()
    expect(routeOf([device(21, 1, 5)], toB, reachOf(undefined, app, remotes('connected', 'connected')), 21)).toBeUndefined()
  })
})

describe('the key of the routes', () => {
  const devices = [device(20), device(21, 2)]

  it('changes when the board of an alias drops, and is as before when it comes back', () => {
    const up = routesKey(devices, reachOf(1, app, remotes('connected', 'idle')))
    expect(routesKey(devices, reachOf(1, app, remotes('reconnecting', 'idle')))).not.toBe(up)
    expect(routesKey(devices, reachOf(1, app, remotes('connected', 'idle')))).toBe(up)
  })

  it('does not change with a board the view has nothing of', () => {
    expect(routesKey(devices, reachOf(1, app, remotes('connected', 'connected')))).toBe(routesKey(devices, reachOf(1, app, remotes('connected', 'idle'))))
  })
})
