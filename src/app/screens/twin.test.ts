import { describe, expect, it } from 'vitest'
import { createEngine, type Project } from '@engine'
import type { ProjectScreens } from './screens'
import { designScreens, designTrails, renderTemplate, templateParts, twinAsks, twinPlan, twinScreens, twinSources, twinTrails, type TwinValues } from './twin'

describe('twin', () => {
  const engine = createEngine()
  const program: Project = {
    variables: [
      { id: 'v_num', kind: 'value', name: 'temp', type: 'f32', count: 1, initial: 0 },
      { id: 'v_str', kind: 'value', name: 'msg', type: 'str', count: 16, initial: '' },
      { id: 'v_sec', kind: 'value', name: 'sec', type: 'u32', count: 1, initial: 0 },
    ],
    blocks: [],
  }

  const makeValues = (map: Record<string, unknown>, trails: Record<string, unknown[]> = {}): TwinValues => ({
    value: (k) => map[k] as never,
    history: (k) => (trails[k] ?? []).map((value, at) => ({ at, value })) as never,
  })

  it('collects twinSources, twinTrails and respects twinPlan max limit', () => {
    const screens: ProjectScreens = {
      objects: [
        { id: 1, kind: 'screen', name: 'Main' },
        {
          id: 2,
          kind: 'chart',
          name: 'C',
          parent: 1,
          points: 20,
          bindings: { value: { source: { kind: 'variable', id: 'v_num' } } },
        },
        {
          id: 3,
          kind: 'label',
          name: 'L',
          parent: 1,
          bindings: { text: { source: { kind: 'variable', id: 'v_str' } } },
          textTemplate: {
            text: '{0}s',
            slots: [{ source: { kind: 'variable', id: 'v_sec' } }],
          },
        },
      ],
    }

    const sources = twinSources(screens, 1)
    expect(sources).toHaveLength(2) // templated label ignores bindings.text

    const trails = twinTrails(screens, 1)
    expect(trails.get('variable:v_num')).toBe(20)

    const compiled = engine.compile(program)
    const plan = twinPlan(compiled, sources, 1)
    expect(plan.ids).toHaveLength(1)
    expect(plan.dropped).toBe(1)
  })

  it('applies numeric, color, text and chart trail updates in twinScreens()', () => {
    const screens: ProjectScreens = {
      objects: [
        { id: 1, kind: 'screen', name: 'Main' },
        {
          id: 2,
          kind: 'label',
          name: 'L',
          parent: 1,
          text: 'old',
          bindings: {
            x: { source: { kind: 'variable', id: 'v_num' } },
            textColor: { source: { kind: 'variable', id: 'v_sec' } },
            text: { source: { kind: 'variable', id: 'v_str' } },
          },
        },
        {
          id: 3,
          kind: 'chart',
          name: 'C',
          parent: 1,
          points: 2,
          bindings: { value: { source: { kind: 'variable', id: 'v_num' } } },
        },
      ],
    }

    const values = makeValues(
      {
        'variable:v_num': 12.6,
        'variable:v_sec': 0xff0088,
        'variable:v_str': new Uint8Array([0x6f, 0x6b, 0x00, 0x58]),
      },
      {
        'variable:v_num': [1, 2.5, 3],
      },
    )

    const out = twinScreens(screens, 1, values, program, engine.catalog)
    expect(out.screens.objects[1]).toMatchObject({ x: 13, textColor: '#ff0088', text: 'ok' })
    expect(out.charts.get(3)).toEqual([[{ at: 1, y: 2.5 }, { at: 2, y: 3 }], []])
  })

  it('renders templates safely and clamps out-of-range decimals without throwing', () => {
    const values = makeValues({
      'variable:v_num': 3.14159,
      'variable:v_sec': 3661,
    })

    expect(renderTemplate({ text: 'T={0} {1}', slots: [{ source: { kind: 'variable', id: 'v_num' }, decimals: 2 }, { source: { kind: 'variable', id: 'v_sec' }, format: 'time' }] }, values, program, engine.catalog))
      .toBe('T=3.14 01:01:01')

    expect(renderTemplate({ text: '{0}', slots: [{ source: { kind: 'variable', id: 'v_num' }, decimals: -5 }] }, values, program, engine.catalog))
      .toBe('3')
    expect(() => renderTemplate({ text: '{0}', slots: [{ source: { kind: 'variable', id: 'v_num' }, decimals: 500 }] }, values, program, engine.catalog))
      .not.toThrow()
    expect(() => renderTemplate({ text: '{0}', slots: [{ source: { kind: 'variable', id: 'v_num' }, decimals: Number.NaN }] }, values, program, engine.catalog))
      .not.toThrow()

    expect(renderTemplate({ text: '{0}', slots: [{ source: { kind: 'variable', id: 'missing' } }] }, values, program, engine.catalog))
      .toBe('--')
  })

  it('draws a template in the design as the board does, a value it has none of by its name', () => {
    const template = { text: '{0} V {1}', slots: [{ source: { kind: 'variable' as const, id: 'v_num' }, decimals: 2 }, { source: { kind: 'variable' as const, id: 'v_sec' } }] }
    const values = makeValues({ 'variable:v_num': 7.8197 })
    expect(templateParts(template, values, program, engine.catalog)).toEqual([{ text: '7.82' }, { text: ' V ' }, { text: 'sec', name: true }])
    expect(renderTemplate(template, values, program, engine.catalog)).toBe('7.82 V --')
    expect(templateParts(template, undefined, program, engine.catalog)[0]).toEqual({ text: 'temp', name: true })
  })

  it('gives the design of a watched program its values and chart points, not a place being edited', () => {
    const num = { source: { kind: 'variable' as const, id: 'v_num' } }
    const screens: ProjectScreens = {
      objects: [
        { id: 1, kind: 'screen', name: 'Main' },
        { id: 2, kind: 'chart', name: 'C', parent: 1, points: 3, bindings: { value: num } },
        { id: 3, kind: 'bar', name: 'B', parent: 1, x: 5, value: 1, bindings: { value: num, x: num } },
        { id: 4, kind: 'screen', name: 'Second' },
        { id: 5, kind: 'chart', name: 'D', parent: 4, points: 8, bindings: { value: num } },
      ],
    }
    const drawn = designScreens(screens, 1, makeValues({ 'variable:v_num': 42 }, { 'variable:v_num': [1, 2, 3, 42] }))
    expect(drawn.charts.get(2)![0].map((p) => p.y)).toEqual([2, 3, 42])
    const timed = { objects: screens.objects.map((o) => (o.id === 2 ? { ...o, span: 60 } : o)) }
    expect(designScreens(timed, 1, makeValues({}, { 'variable:v_num': [1, 2, 3, 42] })).charts.get(2)![0]).toHaveLength(4)
    expect(twinTrails(timed, 1).get('variable:v_num')).toBeGreaterThanOrEqual(60)
    expect(drawn.screens.objects[2]).toMatchObject({ x: 5, value: 42 })
    expect(designTrails(screens)).toEqual(new Map([['variable:v_num', 8]]))
    expect(designTrails(undefined).size).toBe(0)
  })

  it('gives a chart both its lines and keeps the points of each', () => {
    const of = (id: string) => ({ source: { kind: 'variable' as const, id } })
    const screens: ProjectScreens = {
      objects: [
        { id: 1, kind: 'screen', name: 'Main' },
        { id: 2, kind: 'chart', name: 'C', parent: 1, points: 2, bindings: { value2: of('v_sec'), value: of('v_num'), indicatorColor2: of('v_sec') } },
      ],
    }
    const drawn = designScreens(screens, 1, makeValues({ 'variable:v_sec': 0x00ff00 }, { 'variable:v_num': [1, 2, 3], 'variable:v_sec': [60] }))
    expect(drawn.charts.get(2)!.map((line) => line.map((p) => p.y))).toEqual([[2, 3], [60]])
    expect(drawn.screens.objects[1]).toMatchObject({ indicatorColor2: '#00ff00' })
    expect(twinTrails(screens, 1)).toEqual(new Map([['variable:v_num', 2], ['variable:v_sec', 2]]))
  })

  it('asks each board for the values of its program on the screen shown, as that program names them', () => {
    const of = (id: string, board?: number) => ({ source: { kind: 'variable' as const, id, ...(board !== undefined ? { board } : {}) } })
    const screens: ProjectScreens = {
      objects: [
        { id: 1, kind: 'screen', name: 'Main' },
        { id: 2, kind: 'chart', name: 'C', parent: 1, points: 30, bindings: { value: of('v_num', 2) } },
        { id: 3, kind: 'label', name: 'L', parent: 1, textTemplate: { text: '{0}{1}', slots: [of('v_sec'), of('v_sec', 3)] } },
        { id: 4, kind: 'screen', name: 'Hidden' },
        { id: 5, kind: 'bar', name: 'B', parent: 4, bindings: { value: of('v_num', 4) } },
      ],
    }
    const asks = twinAsks(screens, 1)!
    expect([...asks.keys()]).toEqual([2, 3])
    expect(asks.get(2)).toEqual({ sources: [{ kind: 'variable', id: 'v_num' }], trails: new Map([['variable:v_num', 30]]) })
    expect(asks.get(3)!.sources).toEqual([{ kind: 'variable', id: 'v_sec' }])
    expect(twinSources(screens, 1)).toEqual([{ kind: 'variable', id: 'v_sec' }])
    expect(twinTrails(screens, 1).size).toBe(0)
    expect(twinAsks(screens, undefined)).toBeUndefined()
  })
})
