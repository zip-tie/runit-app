import { describe, expect, it } from 'vitest'
import { addWidget, COLUMNS, EMPTY_PANEL, isFree, placeWidget, readPanel, removeWidget, updateWidget, withEntry } from './panel'
import type { RemotePanel } from './panel'
import { bundledWidgetFiles, widgetLibrary } from './widgetLibrary'

const { widgets } = widgetLibrary(bundledWidgetFiles)
/** Sizes of their own: what the library gives a widget is a matter of looks. */
const joystick = { ...widgets.get('joystick')!, size: { w: 6, h: 6, minW: 3, minH: 3 } }
const lamp = { ...widgets.get('lamp')!, size: { w: 2, h: 2, minW: 1, minH: 1 } }
const two = (): RemotePanel => addWidget(addWidget(EMPTY_PANEL, joystick).panel, lamp).panel

describe('the remote panel', () => {
  it('puts a new widget at the first free place, or where it is dropped', () => {
    expect(two().widgets.map(({ id, x, y }) => [id, x, y])).toEqual([[1, 0, 0], [2, 6, 0]])
    expect(addWidget(two(), lamp, { x: 10, y: 4 }).panel.widgets[2]).toMatchObject({ x: 10, y: 4 })
    expect(addWidget(two(), lamp, { x: 1, y: 1 }).panel.widgets[2]).toMatchObject({ x: 8, y: 0 })
    expect(addWidget(EMPTY_PANEL, lamp, { x: 99, y: -3 }).panel.widgets[0]).toMatchObject({ x: COLUMNS - 2, y: 0 })
  })

  it('refuses a place that is taken or off the grid', () => {
    const panel = two()
    expect(placeWidget(panel, 2, { x: 5, y: 5, w: 2, h: 2 })).toBe(panel)
    expect(placeWidget(panel, 2, { x: COLUMNS - 1, y: 0, w: 2, h: 2 })).toBe(panel)
    expect(placeWidget(panel, 1, { x: 0, y: 1, w: 6, h: 6 }).widgets[0]).toMatchObject({ y: 1 })
    expect(isFree(panel, { x: 6, y: 2, w: 1, h: 1 })).toBe(true)
  })

  it('comes back from the project file as it was', () => {
    const bound = updateWidget(two(), 1, (w) => ({
      ...w, props: { caption: 'Drive' }, bind: { x: { source: { kind: 'variable', id: 'var1' }, from: -1, to: 1 } }, input: { x: { plus: 'KeyD', minus: 'KeyA', pad: { kind: 'axis', index: 0 } } },
    }))
    expect(readPanel(JSON.parse(JSON.stringify(bound)))).toEqual(bound)
  })

  it('leaves out what is not readable and moves what covers another', () => {
    const [first] = two().widgets
    const read = readPanel({ widgets: [first, { id: 'x' }, { ...first, id: 3, bind: { x: { source: 1 } }, input: { x: { plus: 4 } } }, first] })
    expect(read?.widgets.map(({ id, x }) => [id, x])).toEqual([[1, 0], [3, 6]])
    expect(read?.widgets[1]).toMatchObject({ bind: {}, input: {} })
    expect(readPanel({ widgets: [] })).toBeUndefined()
    expect(readPanel('x')).toBeUndefined()
  })

  it('removes a widget and an entry of a record', () => {
    expect(removeWidget(two(), 1).widgets.map((w) => w.id)).toEqual([2])
    expect(withEntry({ a: 1, b: 2 }, 'a', undefined)).toEqual({ b: 2 })
  })
})
