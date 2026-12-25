import { describe, expect, it } from 'vitest'
import { addWidget, COLUMNS, EMPTY_PANEL, isFree, placeWidget, readPanel, removeWidget, restOf, updateWidget, withEntry, withInput, withStop, withStopOnLoss } from './panel'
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
      ...w, props: { caption: 'Drive' }, bind: { x: { source: { kind: 'variable', id: 'var1' }, from: -1, to: 1, step: 0.05, rest: 0.5 } }, input: { x: { plus: 'KeyD', minus: 'KeyA', pad: { kind: 'axis', index: 0 }, padMinus: { kind: 'button', index: 6 }, tune: { deadZone: 0.2, expo: 0.5, travelMs: 400 } } },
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

  it("has a control's rest at its default, on its scale, else where its kind has it", () => {
    const servo = { source: { kind: 'variable' as const, id: 'var1' }, from: 0, to: 180 }
    expect([restOf('level'), restOf('axis'), restOf('level', servo)]).toEqual([0, 0.5, 0])
    expect([90, 0, 200].map((rest) => restOf('level', { ...servo, rest }))).toEqual([0.5, 0, 1])
    expect(restOf('level', { ...servo, from: 180, to: 0, rest: 45 })).toBe(0.75)
  })

  it('removes a widget and an entry of a record', () => {
    expect(removeWidget(two(), 1).widgets.map((w) => w.id)).toEqual([2])
    expect(withEntry({ a: 1, b: 2 }, 'a', undefined)).toEqual({ b: 2 })
  })
  it('keeps what stops the board through every edit and the project file', () => {
    const guarded = withStop(withStopOnLoss(two(), false), { pad: { kind: 'button', index: 1 } })
    const edited = removeWidget(updateWidget(addWidget(guarded, lamp).panel, 1, (w) => ({ ...w, y: 2 })), 2)
    expect(edited).toMatchObject({ stopOnLoss: false, stop: { pad: { index: 1 } } })
    expect(readPanel(JSON.parse(JSON.stringify(edited)))).toEqual(edited)
    expect(readPanel({ widgets: [], stopOnLoss: false })).toEqual({ widgets: [], stopOnLoss: false })
    expect(withStop(withStopOnLoss(guarded, true), undefined)).toEqual(two())
  })

  it('does not take an input that is tuned out of bounds', () => {
    const [first] = two().widgets
    const inputs = [{ tune: { expo: 2 } }, { tune: { deadZone: 1 } }, { tune: { travelMs: 0 } }, { padMinus: { kind: 'axis' } }]
    expect(inputs.map((x) => readPanel({ widgets: [{ ...first, input: { x } }] })?.widgets[0]!.input)).toEqual([{}, {}, {}, {}])
  })

  it('sets and takes off a part of an input', () => {
    expect(withInput({ plus: 'KeyW' }, 'pad', { kind: 'button', index: 7 })).toEqual({ plus: 'KeyW', pad: { kind: 'button', index: 7 } })
    expect(withInput({ plus: 'KeyW' }, 'plus', undefined)).toBeUndefined()
  })
})
