import { describe, expect, it } from 'vitest'
import { createEngine, type Project } from '@engine'
import type { ProjectScreens } from './screens'
import { renderTemplate, twinPlan, twinScreens, twinSources, twinTrails, type TwinValues } from './twin'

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
    trail: (k) => (trails[k] ?? []) as never,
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
        'variable:v_num': [1, 2, 3],
      },
    )

    const out = twinScreens(screens, 1, values, program, engine.catalog)
    expect(out.screens.objects[1]).toMatchObject({ x: 13, textColor: '#ff0088', text: 'ok' })
    expect(out.charts.get(3)).toEqual([2, 3])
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
})
