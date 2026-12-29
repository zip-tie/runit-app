import { describe, expect, it } from 'vitest'
import { bundledEnumValue, bundledServiceCatalog } from '@backend'
import {
  addScreen,
  addWidget,
  canHold,
  chartOverTime,
  darken,
  diffCommands,
  EMPTY_SCREENS,
  inheritedText,
  levelOf,
  lvglLook,
  readScreens,
  removeObject,
  renderLimits,
  renderSettings,
  renderStartCalls,
  setRenderSetting,
  screenLimits,
  screenOf,
  startScreen,
  updateObject,
  type ProjectScreens,
} from './screens'

describe('screens', () => {
  it('makes a chart over time, sends what it is and reads it back', () => {
    const base: ProjectScreens = { objects: [{ id: 1, kind: 'screen', name: 'Main' }] }
    const { screens, id } = addWidget(base, 'chart', 1)
    expect(screens.objects[1]).toMatchObject(chartOverTime())
    expect(readScreens(JSON.parse(JSON.stringify(screens)))).toEqual(screens)
    const sent = (from: ProjectScreens, to: ProjectScreens) => {
      const commands = diffCommands(from, to, 1, 1)
      return commands === 'rebuild' ? commands : commands.filter((c) => c.command === 'SET').map((c) => [c.args.prop, c.args.value])
    }
    const prop = (name: string) => bundledEnumValue('sys_screen_prop_e', `SYS_SCREEN_PROP_${name}`)
    expect(sent(base, screens)).toEqual(expect.arrayContaining([[prop('POINTS'), [100, 0]], [prop('SPAN'), [60, 0]], [prop('FIT'), [1]], [prop('AXES'), [1]]]))
    expect(sent(screens, updateObject(screens, id!, { span: undefined, fit: undefined }))).toEqual([[prop('SPAN'), [0, 0]], [prop('FIT'), [0]]])

    const two = updateObject(screens, id!, { oneScale: true, indicatorColor2: '#102030' })
    expect(readScreens(JSON.parse(JSON.stringify(two)))).toEqual(two)
    expect(sent(screens, two)).toEqual([[prop('ONE_SCALE'), [1]], [prop('INDICATOR_COLOR_2'), [0x30, 0x20, 0x10, 0]]])
    expect(sent(two, screens)).toEqual([[prop('ONE_SCALE'), [0]], [prop('INDICATOR_COLOR_2'), []]])
  })

  it('starts the render adapter with the pool and the refresh rate of the project', () => {
    const catalog = bundledServiceCatalog()
    const limits = renderLimits(catalog)
    const usual = { heapBytes: limits.heapBytes.default, refreshHz: limits.refreshHz.default }
    expect(renderSettings(catalog, EMPTY_SCREENS)).toEqual(usual)

    const set = setRenderSetting(catalog, setRenderSetting(catalog, EMPTY_SCREENS, 'heapBytes', limits.heapBytes.max), 'refreshHz', limits.refreshHz.max)
    const install = renderStartCalls(catalog, 7, set).find((c) => c.command === 'INSTALL')
    expect(install?.args).toMatchObject({ display: 7, heap_bytes: limits.heapBytes.max, refresh_hz: limits.refreshHz.max })
    // A running one takes them only when it is started afresh.
    expect(diffCommands(EMPTY_SCREENS, set, undefined, undefined)).toBe('rebuild')
    expect(setRenderSetting(catalog, setRenderSetting(catalog, set, 'heapBytes', usual.heapBytes), 'refreshHz', usual.refreshHz)).toEqual(EMPTY_SCREENS)

    expect(readScreens({ ...set })).toEqual(set)
    expect(readScreens({ objects: [], heapBytes: limits.heapBytes.max + 1, refreshHz: 'x' })).toEqual(EMPTY_SCREENS)
  })

  it('sends a value again when its range changes: the board had clamped it to the old one', () => {
    const screen = addScreen(EMPTY_SCREENS)
    const made = addWidget(screen.screens, 'bar', screen.id!, 0, 0)
    const bar = (change: Parameters<typeof updateObject>[2]) => updateObject(made.screens, made.id!, change)
    const props = (commands: ReturnType<typeof diffCommands>) => (commands === 'rebuild' ? commands : commands.map((c) => c.args.prop))
    const prop = (name: string) => bundledEnumValue('sys_screen_prop_e', `SYS_SCREEN_PROP_${name}`)
    const narrow = bar({ min: 0, max: 100, value: 150 })
    expect(props(diffCommands(narrow, bar({ min: 0, max: 200, value: 150 }), screen.id, screen.id))).toEqual([prop('RANGE'), prop('VALUE')])
    expect(props(diffCommands(narrow, bar({ min: 0, max: 100, value: 150, x: 5 }), screen.id, screen.id))).toEqual([prop('X')])
  })

  it('adds screens/widgets in parent-before-children order, enforces nesting limits and cascades removals', () => {
    // Screen 1 is gone and a block still shows it: nothing new takes its place.
    const gone = new Set([1])
    const next = addScreen(EMPTY_SCREENS, gone)
    expect(next.id).toBe(2)
    expect(addWidget(next.screens, 'label', 2, 0, 0, undefined, gone).id).toBe(3)

    const s1 = addScreen(EMPTY_SCREENS)
    expect(s1.id).toBeDefined()
    const screenId = s1.id!

    const w1 = addWidget(s1.screens, 'container', screenId, 10, 10)
    expect(w1.id).toBeDefined()
    const c1 = w1.id!

    // Parent always appears before child
    expect(w1.screens.objects.map((o) => o.id)).toEqual([screenId, c1])

    // Nest containers until max level
    let current = w1.screens
    let parent = c1
    for (let i = 1; i < screenLimits().levels; i++) {
      expect(canHold(current, parent)).toBe(true)
      const next = addWidget(current, 'container', parent)
      expect(next.id).toBeDefined()
      current = next.screens
      parent = next.id!
    }
    expect(canHold(current, parent)).toBe(false)
    expect(addWidget(current, 'label', parent).id).toBeUndefined()

    const withStart: ProjectScreens = { ...current, start: screenId }
    const removed = removeObject(withStart, screenId)
    expect(removed.objects).toEqual([])
    expect(removed.start).toBeUndefined()
  })

  it('ignores a widget id in startScreen() and clamps darken() to valid #rrggbb', () => {
    const screens: ProjectScreens = {
      start: 2,
      objects: [
        { id: 1, kind: 'screen', name: 'Main' },
        { id: 2, kind: 'label', name: 'Title', parent: 1, text: 'Hi' },
      ],
    }
    expect(startScreen(screens)?.id).toBe(1)

    expect(darken('#ffffff', -50)).toBe('#000000')
    expect(darken('#808080', 500)).toBe('#808080')
    expect(darken('#ff0000', 128)).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('rejects non-positive and duplicate object ids in readScreens()', () => {
    const parsed = readScreens({
      objects: [
        { id: 0, kind: 'screen', name: 'BadZero' },
        { id: -1, kind: 'screen', name: 'BadNeg' },
        { id: 1, kind: 'screen', name: 'Main' },
        { id: 1, kind: 'screen', name: 'Dup' },
        { id: 2, kind: 'label', name: 'Ok', parent: 1, text: 'Hello' },
        { id: 2, kind: 'label', name: 'DupWidget', parent: 1, text: 'Nope' },
      ],
      start: 1,
    })

    expect(parsed?.objects.map((o) => [o.id, o.name])).toEqual([
      [1, 'Main'],
      [2, 'Ok'],
    ])
  })

  it('terminates cleanly on cyclic parent references', () => {
    const cyclic: ProjectScreens = {
      objects: [
        { id: 1, kind: 'container', name: 'A', parent: 2 },
        { id: 2, kind: 'container', name: 'B', parent: 1 },
      ],
    }

    expect(levelOf(cyclic, 1)).toBeGreaterThan(0)
    expect(screenOf(cyclic, 1)).toBeUndefined()
    expect(inheritedText(cyclic, 1, lvglLook(320))).toEqual({
      color: lvglLook(320).container.color,
      font: lvglLook(320).font.size,
    })
    expect(removeObject(cyclic, 1).objects.map((o) => o.id)).toEqual([])
  })
})
