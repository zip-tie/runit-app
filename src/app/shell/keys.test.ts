import { afterEach, describe, expect, it, vi } from 'vitest'
import { actionsOf, appKeys, chordOf, DEFAULT_KEYS, isBare, KEPT_KEYS, nextOf, readKeyMessage, readKeys, setAppKeys, tabStepOf, tellKeys, withKeys } from './keys'
import { VIEW_NAMES } from './ViewTabs'

const press = (key: string, held: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) =>
  ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...held })
const ctrl = { ctrlKey: true }

afterEach(() => setAppKeys(DEFAULT_KEYS))

describe('a key as it is written', () => {
  it('is the same with Caps Lock, and Cmd is Ctrl', () => {
    expect([press('d'), press('D'), press('f', ctrl), press('f', { metaKey: true }), press('Tab', { shiftKey: true }), press('F2')].map(chordOf)).toEqual(['D', 'D', 'Ctrl+F', 'Ctrl+F', 'Shift+Tab', 'F2'])
  })

  it('is none for a key that cannot be the app\'s', () => {
    expect([press('Control', ctrl), press('Escape'), press('Delete'), press('a', { ...ctrl, altKey: true }), press('+', ctrl)].map(chordOf)).toEqual([undefined, undefined, undefined, undefined, undefined])
  })

  it('is one a field takes, unless Ctrl is held or it is a function key', () => {
    expect(['D', 'Tab', 'Shift+D', '1'].map(isBare)).toEqual([true, true, true, true])
    expect(['Ctrl+F', 'F2'].map(isBare)).toEqual([false, false])
  })
})

describe('the keys of the app', () => {
  it('are of one action each at first, but for the two views that begin with D', () => {
    expect(['Ctrl+F', 'Ctrl+K', 'V', 'P', 'L', 'C', 'S'].map((k) => actionsOf(k))).toEqual([['find'], ['find'], ['mode'], ['Project'], ['Library'], ['Code'], ['Screens']])
    expect(actionsOf('D')).toEqual(['Devices', 'Docs'])
    expect(VIEW_NAMES.every((name) => name in DEFAULT_KEYS)).toBe(true)
  })

  it('go to views with the same key in turn', () => {
    expect([nextOf('Code', ['Devices', 'Docs']), nextOf('Devices', ['Devices', 'Docs']), nextOf('Docs', ['Devices', 'Docs']), nextOf('Code', [])]).toEqual(['Devices', 'Docs', 'Devices', undefined])
  })

  it('go through the tabs on, and back with Shift, unless that is another key', () => {
    expect(['Tab', 'Shift+Tab', 'D'].map((k) => tabStepOf(k))).toEqual([1, -1, undefined])
    expect(tabStepOf('Shift+Q', { ...DEFAULT_KEYS, tab: ['Q'], Docs: ['Shift+Q'] })).toBeUndefined()
  })

  it('are what the user set, and those that cannot be are as they come', () => {
    expect(readKeys('{"Docs":["H"],"Code":5,"find":["Ctrl+F"],"mode":["Ctrl+Z"],"other":["X"]}')).toEqual({ ...DEFAULT_KEYS, Docs: ['H'] })
    expect(Object.values(DEFAULT_KEYS).flat().some((k) => k in KEPT_KEYS)).toBe(false)
    setAppKeys({ ...appKeys(), Docs: ['H'] })
    expect([actionsOf('D'), actionsOf('H')]).toEqual([['Devices'], ['Docs']])
  })

  it('are said after what they do', () => {
    expect([withKeys('Search', ['Ctrl+F', 'Ctrl+K']), withKeys('Remote', [''])]).toEqual(['Search (Ctrl+F or Ctrl+K)', 'Remote'])
  })
})

describe('the keys of a page in a frame', () => {
  const postMessage = vi.fn()
  const page = () => {
    const on = new Map<string, (event: unknown) => void>()
    new Function('addEventListener', 'parent', tellKeys())((name: string, listener: (event: unknown) => void) => on.set(name, listener), { postMessage })
    return {
      type: (pressed: ReturnType<typeof press>, inField = false) => {
        const preventDefault = vi.fn()
        on.get('keydown')!({ ...pressed, repeat: false, target: { closest: () => (inField ? {} : null) }, preventDefault })
        return preventDefault
      },
      click: () => on.get('pointerdown')!({}),
    }
  }
  const told = () => postMessage.mock.calls.map(([message]) => (message as { chord: string }).chord)

  it('are told to the app', () => {
    const { type } = page()
    expect(type(press('f', ctrl))).toHaveBeenCalledOnce()
    expect(type(press('c'))).not.toHaveBeenCalled()
    type(press('Tab', { shiftKey: true }))
    expect(told()).toEqual(['Ctrl+F', 'C', 'Shift+Tab'])
  })

  it('are those the user set', () => {
    setAppKeys({ ...appKeys(), Docs: ['H'], Code: [''] })
    const { type } = page()
    type(press('h'))
    type(press('c'))
    expect(told()).toEqual(['H'])
  })

  it('leave Tab to the page from a field on, until a click', () => {
    const { type, click } = page()
    type(press('Tab'), true)
    type(press('Tab'))
    expect(told()).toEqual([])
    click()
    type(press('Tab'))
    expect(told()).toEqual(['Tab'])
  })

  it('stay in the page when they are typed, or are not the app\'s', () => {
    const { type } = page()
    type(press('c'), true)
    type(press('c', ctrl))
    type(press('Enter'))
    expect(told()).toEqual([])
  })

  it('are read from what the page tells, and nothing else is', () => {
    expect([{ chord: 'Ctrl+K' }, { chord: 'D' }].map(readKeyMessage)).toEqual([{ chord: 'Ctrl+K' }, { chord: 'D' }])
    expect([{ chord: 'Ctrl+Z' }, { chord: '' }, { chord: 3 }, 'D', null].map(readKeyMessage)).toEqual([undefined, undefined, undefined, undefined, undefined])
  })
})
