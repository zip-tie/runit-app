import { describe, expect, it } from 'vitest'
import { bundledEnumValue } from '@backend'
import { createEngine, type Project } from '@engine'
import {
  bindingLimits, bindingProblems, defaultBindMode, formatSlotSeconds, hasScreens, listScreenSources, missingScreensNote, programScreens, renumberSources, screenBindingCalls, screenSourceLabel, sourceKey,
  sourceLiveKey, sourcesOf, withoutScreens,
} from './screenBindings'
import type { ScreenSource } from './screenBindings'
import type { ProjectScreens } from './screens'
import { emptyPart } from '../project/projectFile'

describe('screenBindings', () => {
  it('formats dates and short times as the board does', () => {
    expect(formatSlotSeconds(0, 'date_time')).toBe('01.01.1970 00:00')
    expect(formatSlotSeconds(-1, 'date_time')).toBe('31.12.1969 23:59')
    expect(formatSlotSeconds(1709164800, 'date')).toBe('29.02.2024')
    expect(formatSlotSeconds(3661, 'time_short')).toBe('01:01')
    expect(formatSlotSeconds(1e12, 'date')).toBe('--')
  })

  it('formats time and duration slots and handles negative and non-finite inputs', () => {
    expect(formatSlotSeconds(0, 'time')).toBe('00:00:00')
    expect(formatSlotSeconds(3661, 'time')).toBe('01:01:01')
    expect(formatSlotSeconds(90061, 'time')).toBe('01:01:01')
    expect(formatSlotSeconds(-1, 'time')).toBe('23:59:59')

    expect(formatSlotSeconds(0, 'duration')).toBe('0:00:00')
    expect(formatSlotSeconds(90061, 'duration')).toBe('25:01:01')
    expect(formatSlotSeconds(-65, 'duration')).toBe('-0:01:05')

    expect(formatSlotSeconds(Number.NaN, 'time')).toBe('--')
    expect(formatSlotSeconds(Number.POSITIVE_INFINITY, 'duration')).toBe('--')
  })

  it('takes a board that shows no screen for one that has none, and an unread answer for one that has', () => {
    expect(hasScreens({ id: 0 })).toBe(false)
    expect(hasScreens({ id: 3 })).toBe(true)
    expect(hasScreens(undefined)).toBe(true)
  })

  it('leaves out the screens of a board that has none, not those of one that is not reached', async () => {
    const [own, bare, away, silent] = [{ screens: undefined }, ...[2, 3, 4].map((board) => ({ screens: undefined, board, name: `Board ${board}` }))]
    const answers = new Map<number | undefined, () => Promise<unknown>>([
      [undefined, async () => ({ id: 1 })], [2, async () => ({ id: 0 })], [3, async () => undefined], [4, () => Promise.reject(new Error('no answer'))],
    ])

    expect(await withoutScreens([own!, bare!, away!, silent!], ({ board }) => answers.get(board)!())).toEqual([bare])
  })

  it('says which board has no screens, and what to do', () => {
    const other = { screens: undefined, board: 2, name: 'Pump' }

    expect(missingScreensNote([])).toBeUndefined()
    expect(missingScreensNote([other])?.text).toBe('No screens on Pump yet: write them there, then run again')
    expect(missingScreensNote([{ screens: undefined }, other])?.text).toBe('The screens are not on the board: Write sends them')
  })

  it('selects default bind mode, generates unique source keys and exposes firmware binding limits', () => {
    expect(defaultBindMode({ kind: 'chart' }, 'value')).toBe('every')
    expect(defaultBindMode({ kind: 'chart', span: 60 }, 'value')).toBe('latest')
    expect(defaultBindMode({ kind: 'chart' }, 'value2')).toBe('every')
    expect(defaultBindMode({ kind: 'chart', span: 60 }, 'value2')).toBe('latest')
    expect(defaultBindMode({ kind: 'bar' }, 'value')).toBe('latest')
    expect(defaultBindMode({ kind: 'chart' }, 'x')).toBe('latest')

    expect(sourceKey({ kind: 'variable', id: 'v1' })).toBe('v:v1:0')
    expect(sourceKey({ kind: 'variable', id: 'v1', idx: 2, board: 3 })).toBe('b3:v:v1:2')
    expect(sourceKey({ kind: 'output', block: 'b1', pin: 1 })).toBe('o:b1:1')
    expect(sourceKey({ kind: 'done', block: 'b1' })).toBe('d:b1')

    const limits = bindingLimits()
    expect(limits.binds).toBeGreaterThan(0)
    expect(limits.templates).toBeGreaterThan(0)
    expect(limits.slots).toBeGreaterThan(0)
    expect(limits.templateText).toBeGreaterThan(0)
  })
})

describe('the values of the programs of several boards', () => {
  const engine = createEngine()
  const { catalog } = engine
  const program: Project = { variables: [{ id: 'v1', kind: 'value', name: 'speed', type: 'f32', count: 1, initial: 0 }], blocks: [] }
  const speed = (board?: number): ScreenSource => ({ kind: 'variable', id: 'v1', ...(board !== undefined ? { board } : {}) })
  /** A screen with a bar on its own board's value and a label with that of board 2 (and of `slot`). */
  const screens = (slot: ScreenSource = speed(2)): ProjectScreens => ({
    objects: [
      { id: 1, kind: 'screen', name: 'Main' },
      { id: 2, kind: 'bar', name: 'Own', parent: 1, bindings: { value: { source: speed() } } },
      { id: 3, kind: 'bar', name: 'Other', parent: 1, bindings: { value: { source: speed(2), mode: 'every' } } },
      { id: 4, kind: 'label', name: 'Text', parent: 1, textTemplate: { text: '{0}', slots: [{ source: slot }] } },
    ],
  })
  const other = (id: number, design?: ProjectScreens) => ({ id, name: `Board ${id}`, part: { ...emptyPart(), ...(design ? { screens: design } : {}) } })
  const idsSet = (view: Parameters<typeof programScreens>[0]) =>
    screenBindingCalls(programScreens(view), engine.compile(program), program, catalog).map((c) => [c.args.board, c.args.widget_id])

  it('give a chart its value with the fraction', () => {
    const sets = (kind: 'bar' | 'chart') => screenBindingCalls(
      programScreens({ id: 1, screens: { objects: [{ id: 1, kind: 'screen', name: 'Main' }, { id: 2, kind, name: 'W', parent: 1, bindings: { value: { source: speed() } } }] }, boards: [] }),
      engine.compile(program), program, catalog).map((c) => c.args.prop)
    expect(sets('chart')).toEqual([bundledEnumValue('sys_screen_prop_e', 'SYS_SCREEN_PROP_SAMPLE')])
    const second = { id: 2, kind: 'chart' as const, name: 'W', parent: 1, bindings: { value2: { source: speed() } } }
    expect(screenBindingCalls([{ screens: { objects: [{ id: 1, kind: 'screen', name: 'Main' }, second] } }], engine.compile(program), program, catalog).map((c) => c.args.prop))
      .toEqual([bundledEnumValue('sys_screen_prop_e', 'SYS_SCREEN_PROP_SAMPLE_2')])
    expect(sets('bar')).toEqual([bundledEnumValue('sys_screen_prop_e', 'SYS_SCREEN_PROP_VALUE')])
  })

  it('are offered under the name of their board, marked with it', () => {
    const [own, others] = listScreenSources(program, catalog, [{ board: 2, program, name: 'Pump' }])
    expect([own!.label, own!.source.board]).toEqual(['speed', undefined])
    expect([others!.label, others!.source.board]).toEqual(['Pump: speed', 2])
    expect(new Set([own!.key, others!.key, own!.liveKey, others!.liveKey]).size).toBe(4)
    expect(others!.liveKey).toBe(sourceLiveKey(speed(2)))
    expect(screenSourceLabel(program, catalog, speed(3), [{ board: 2, program, name: 'Pump' }])).toBe('a value of a board that is not linked')
  })

  it('are set by the program they are of: its own screens, and its values on the screens of others', () => {
    const own = idsSet({ id: 1, screens: screens(), boards: [other(2), other(3)] })
    const linked = idsSet({ id: 2, screens: undefined, boards: [other(1, screens()), other(3)] })
    const third = idsSet({ id: 3, screens: undefined, boards: [other(1, screens()), other(2)] })
    expect(own.map(([, object]) => object)).toEqual([2])
    expect(linked).toEqual([[1, 3], [1, 4]])
    expect(third).toEqual([])
  })

  it('are a mistake once the program does not have them: of its own screens, and of those of others by the name of the board', () => {
    const gone: Project = { variables: [], blocks: [] }
    const own = bindingProblems(programScreens({ id: 1, screens: screens(), boards: [other(2)] }), gone, catalog)
    const linked = bindingProblems(programScreens({ id: 2, screens: undefined, boards: [other(1, screens())] }), gone, catalog)
    expect(own).toEqual([expect.stringMatching(/^Own shows a value/)])
    expect(linked).toEqual([expect.stringMatching(/^Other on Board 1 shows a value/), expect.stringMatching(/^Text on Board 1 shows a value/)])
    expect(bindingProblems(programScreens({ id: 1, screens: screens(), boards: [other(2)] }), program, catalog)).toEqual([])
  })

  it('are a mistake past the end of an array made shorter', () => {
    const at = (idx: number): ProjectScreens => ({ objects: [{ id: 1, kind: 'screen', name: 'Main' }, { id: 2, kind: 'bar', name: 'Bar', parent: 1, bindings: { value: { source: { kind: 'variable', id: 'v1', idx } } } }] })
    const array: Project = { variables: [{ id: 'v1', kind: 'value', name: 'gains', type: 'f32', count: 3 }], blocks: [] }
    expect(bindingProblems([{ screens: at(2) }], array, catalog)).toEqual([])
    expect(bindingProblems([{ screens: at(3) }], array, catalog)).toHaveLength(1)
  })

  it('are a mistake when there are more than the board keeps, a label with values counted as one more', () => {
    const limits = bindingLimits()
    const main = { id: 1, kind: 'screen' as const, name: 'Main' }
    const bars = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 100 + i, kind: 'bar' as const, name: `Bar ${i}`, parent: 1, bindings: { value: { source: speed() } } }))
    const labels = (n: number, slots = 1, text = '') => Array.from({ length: n }, (_, i) => ({
      id: 50 + i, kind: 'label' as const, name: `Label ${i}`, parent: 1,
      textTemplate: { text: `${text}${Array.from({ length: slots }, (_s, k) => `{${k}}`).join('')}`, slots: Array.from({ length: slots }, () => ({ source: speed() })) },
    }))
    const wrong = (...objects: ProjectScreens['objects']) => bindingProblems([{ screens: { objects: [main, ...objects] } }], program, catalog).length
    expect(wrong(...bars(limits.binds - 1), ...labels(1))).toBe(0)
    expect(wrong(...bars(limits.binds), ...labels(1))).toBe(1)
    expect(wrong(...labels(limits.templates))).toBe(0)
    expect(wrong(...labels(limits.templates + 1))).toBe(1)
    expect(wrong(...labels(1, limits.slots))).toBe(0)
    expect(wrong(...labels(1, limits.slots + 1))).toBe(1)
    expect(wrong(...labels(1, 1, 'x'.repeat(limits.templateText)))).toBe(1)
  })

  it('move with their board to its new id, no other', () => {
    const moved = renumberSources(screens(speed(3)), 2, 5)
    expect(moved.objects.flatMap((o) => sourcesOf(o).map((s) => s.board))).toEqual([undefined, 5, 3])
    expect(moved.objects[2]!.bindings!.value!.mode).toBe('every')
    expect(renumberSources(screens(), 3, 5).objects.flatMap((o) => sourcesOf(o).map((s) => s.board))).toEqual([undefined, 2, 2])
    const slots = renumberSources(screens(speed(3)), 3, 5)
    expect(slots.objects[3]!.textTemplate!.slots[0]!.source.board).toBe(5)
  })
})
