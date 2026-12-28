import { describe, expect, it } from 'vitest'
import { bundledServiceCatalog } from '@backend'
import workspaceSpec from '../ui-specs/workspace.json'
import { projectTabs } from '../project/ProjectTabs'
import { settingSections } from '../settings/settings'
import { closeUp, findIndexes, found, whole } from './find'
import type { Place, Thing } from './find'

const thing = (id: string, name: string, more: Partial<Thing> = {}): Thing => ({ id, name, kind: 'Block', mark: { text: name }, ...more })
const place = (id: string, things: readonly Thing[]): Place => ({ id, name: id, view: 'Code', draw: () => ({}), go: () => undefined, things })
const look = (places: readonly Place[], query: string, read: ReadonlyMap<string, readonly Thing[]> = new Map()) =>
  found(places, findIndexes(places, read), query).places.map((p) => [p.place.id, p.things.map((t) => t.id)])

describe('the search over the app', () => {
  const palette = place('palette', [thing('var', 'Variable'), thing('send', 'Bluetooth send', { tags: 'ble_send' }), thing('receive', 'Bluetooth receive', { tags: 'ble_recv' })])
  const boards = place('boards', [thing('itself', 'Boards')])
  const read = new Map([['boards', [thing('on:address', 'BLE address', { minor: true })]]])

  it('finds a thing by its other names, and not by letters inside another word', () => {
    expect(look([palette, boards], 'BLE')).toEqual([['palette', ['send', 'receive']]])
  })

  it('finds what stands on a page once its picture is read, after the blocks and the pages themselves', () => {
    expect(look([boards, palette], 'ble', read)).toEqual([['palette', ['send', 'receive']], ['boards', ['on:address']]])
    expect(look([boards, palette], 'ble address', read)).toEqual([['boards', ['on:address']]])
  })

  it('shows nothing for nothing, and a few of many', () => {
    expect(look([palette], '  ')).toEqual([])
    expect(look([palette], 'zzzz')).toEqual([])
    const many = Array.from({ length: 12 }, (_, i) => place(`p${i}`, Array.from({ length: 9 }, (_, j) => thing(`${j}`, 'Servo'))))
    const shown = look(many, 'servo')
    expect(shown).toHaveLength(8)
    expect(shown.every(([, things]) => things!.length === 5)).toBe(true)
  })

  it('keeps the index of a place until something else is in it', () => {
    const first = findIndexes([palette, boards], new Map())
    const again = findIndexes([place('palette', palette.things.map((t) => ({ ...t }))), boards], read, first)
    expect(again.get('palette')).toBe(first.get('palette'))
    expect(again.get('boards')).not.toBe(first.get('boards'))
  })

  it('knows every page of the Project view with the services set on it', () => {
    const sections = settingSections(bundledServiceCatalog())
    const tabs = projectTabs(sections)
    const { board, interfaces, app } = workspaceSpec.projectTabs
    for (const { id } of [...board, ...interfaces, ...app]) expect(tabs.map((t) => t.id)).toContain(id)
    expect(tabs.find((t) => t.id === 'bluetooth')!.tags).toMatch(/\bBLE\b/)
    expect(new Set(tabs.map((t) => t.id)).size).toBe(tabs.length)
  })
})

describe('the camera over a picture', () => {
  const [stage, size] = [{ w: 400, h: 200 }, { w: 1200, h: 800 }]

  it('shows the whole width from far', () => {
    expect(whole(stage, size)).toEqual({ x: 0, y: 0, zoom: 1 / 3 })
  })

  it('goes near a thing, with it in the middle and never past the edge', () => {
    const near = closeUp(stage, size, { x: 600, y: 400, w: 100, h: 40 })
    expect(near.zoom).toBeGreaterThan(1 / 3)
    expect([650 * near.zoom + near.x, 420 * near.zoom + near.y].map(Math.round)).toEqual([200, 100])
    const corner = closeUp(stage, size, { x: 1180, y: 0, w: 20, h: 20 })
    expect(corner.y).toBe(0)
    expect(corner.x + 1200 * corner.zoom).toBeCloseTo(400)
  })

  it('stays far for what fills the place', () => {
    expect(closeUp(stage, size, { x: 0, y: 0, w: 1200, h: 800 }).zoom).toBe(1 / 3)
  })
})
