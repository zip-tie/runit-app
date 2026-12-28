import { useSyncExternalStore } from 'react'
import { readStored, writeStored } from '@ui/hooks/useStorage'
import { isTextInputTarget, isTyping } from '../project/undoOrder'
import type { ViewName } from './ViewTabs'

/*
 * The keys of the app that work wherever it is looked at, and which the user may change (App settings, ShortcutsCard.tsx). A key is
 * written as it is read: `Ctrl+F`, `D`, `Shift+Tab`. Views with the same key are gone to in turn. A page in a frame of its own (the
 * docs, a guide) keeps its keys, so it tells the app's to it.
 */

/** What a key does: opens the search, switches a view between its details and its canvas, goes to the next tab of the window, or to a view. */
export type KeyAction = 'find' | 'mode' | 'tab' | ViewName
/** The keys of each action, by their places; an empty one is ''. */
export type AppKeys = Readonly<Record<KeyAction, readonly string[]>>

export const DEFAULT_KEYS: AppKeys = {
  find: ['Ctrl+F', 'Ctrl+K'], mode: ['V'], tab: ['Tab'],
  Project: ['P'], Devices: ['D'], Library: ['L'], Code: ['C'], Screens: ['S'], Docs: ['D'], Remote: [''], Console: [''],
}
const ACTIONS = Object.keys(DEFAULT_KEYS) as KeyAction[]

/** Keys that do something else in the app or in a field. */
export const KEPT_KEYS: Readonly<Record<string, string>> = {
  'Ctrl+Z': 'Undo', 'Ctrl+Y': 'Redo', 'Ctrl+Shift+Z': 'Redo', 'Ctrl+C': 'Copy', 'Ctrl+V': 'Paste', 'Ctrl+X': 'Cut', 'Ctrl+A': 'Select all', 'Ctrl+W': 'Close', 'Ctrl+R': 'Reload', 'Ctrl+0': 'the interface scale',
}

type Pressed = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

/** The key as it is written; undefined: none that can be the app's. It goes into the pages in frames as text, so it uses nothing round it. */
export const chordOf = ({ key, ctrlKey, metaKey, altKey, shiftKey }: Pressed): string | undefined =>
  altKey || !/^([a-z0-9]|Tab|F[0-9]{1,2})$/i.test(key) ? undefined : (ctrlKey || metaKey ? 'Ctrl+' : '') + (shiftKey ? 'Shift+' : '') + (key.length === 1 ? key.toUpperCase() : key)

/** A key a field or a list takes for itself. */
export const isBare = (chord: string): boolean => !/^Ctrl|F[0-9]/.test(chord)

/** The stored keys: only those that can be, the rest as they come. */
export const readKeys = (raw: string): AppKeys => {
  const stored = JSON.parse(raw) as Partial<Record<string, unknown>> | null
  return Object.fromEntries(ACTIONS.map((action) => {
    const keys = stored?.[action]
    const fits = Array.isArray(keys) && keys.length === DEFAULT_KEYS[action].length && keys.every((k) => typeof k === 'string' && !(k in KEPT_KEYS))
    return [action, fits ? (keys as string[]) : DEFAULT_KEYS[action]]
  })) as unknown as AppKeys
}

const STORED = 'runit.keys'
const listeners = new Set<() => void>()
let keys = readStored(STORED, readKeys, DEFAULT_KEYS)

export const appKeys = (): AppKeys => keys
export const setAppKeys = (next: AppKeys): void => {
  keys = next
  writeStored(STORED, JSON.stringify(next))
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const useAppKeys = (): AppKeys => useSyncExternalStore(subscribe, appKeys, appKeys)

/** `about` with the keys of the action after it. */
export const withKeys = (about: string, of: readonly string[]): string => {
  const set = of.filter(Boolean)
  return set.length ? `${about} (${set.join(' or ')})` : about
}

export const actionsOf = (chord: string, of: AppKeys = keys): KeyAction[] => (chord === '' ? [] : ACTIONS.filter((action) => of[action].includes(chord)))

/** The next of `alike` after `now`, round: where one key has more views. */
export const nextOf = <V>(now: V, alike: readonly V[]): V | undefined => alike[(alike.indexOf(now) + 1) % alike.length]

/** Which way a key goes through the tabs: its own key on, with Shift back. */
export const tabStepOf = (chord: string, of: AppKeys = keys): 1 | -1 | undefined =>
  of.tab.includes(chord) ? 1 : chord.includes('Shift+') && of.tab.includes(chord.replace('Shift+', '')) && actionsOf(chord, of).length === 0 ? -1 : undefined

const LISTS = 'select, [role="listbox"], [role="menu"]'
/** Something else has the keys held by nothing: a text field, a list to choose from, a dialog, the Remote while it drives. */
export const keysAreTaken = (event: KeyboardEvent): boolean =>
  event.defaultPrevented || isTyping(event) || (event.target instanceof Element && event.target.closest(LISTS) !== null)
  || document.querySelector('[role="dialog"], .remote-stage.is-driving') !== null

/** After a key went to a view: a field that takes the focus by itself there would take the next key. */
export const keepKeys = (): void => {
  requestAnimationFrame(() => { if (isTextInputTarget(document.activeElement)) (document.activeElement as HTMLElement).blur() })
}

/**
 * Calls `onStep` for the key of the tabs; true: it went to another. The Tab key pressed in a field goes on to the next field or button
 * as ever, and so do those after it, until a press of the pointer or until nothing has the focus.
 */
export const watchTabs = (onStep: (step: 1 | -1) => boolean): (() => void) => {
  let walks = false
  const onKey = (event: KeyboardEvent) => {
    const chord = chordOf(event)
    const step = chord && tabStepOf(chord)
    if (!chord || !step) return
    const isTab = event.key === 'Tab'
    if (isBare(chord) && keysAreTaken(event)) { walks = isTab; return }
    if (isTab && walks && document.activeElement !== null && document.activeElement !== document.body) return
    walks = false
    if (onStep(step)) { event.preventDefault(); keepKeys() }
  }
  const onPress = () => { walks = false }
  window.addEventListener('keydown', onKey)
  window.addEventListener('pointerdown', onPress, true)
  // A press in a page in a frame is not told, but the window loses the focus to it.
  window.addEventListener('blur', onPress)
  return () => {
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('pointerdown', onPress, true)
    window.removeEventListener('blur', onPress)
  }
}

export interface KeyMessage { readonly chord: string }

const isOwn = (chord: string): boolean => actionsOf(chord).length > 0 || tabStepOf(chord) !== undefined

/** The script of a page in a frame: tells the app its keys as they are now, but not what is typed into a field of the page. */
export const tellKeys = (): string => {
  const set = [...new Set(ACTIONS.flatMap((action) => keys[action]).filter(Boolean))]
  const own = [...set, ...keys.tab.map((k) => `Shift+${k}`).filter(isOwn)]
  return `{
  const own = ${JSON.stringify(own)}, chordOf = ${chordOf.toString()}, isBare = ${isBare.toString()}
  let walks = false
  addEventListener('pointerdown', () => { walks = false }, true)
  addEventListener('keydown', (event) => {
    const chord = chordOf(event), bare = chord && isBare(chord)
    if (!own.includes(chord)) return
    if (bare && event.target.closest?.('input, select, textarea, [contenteditable]')) { walks = event.key === 'Tab'; return }
    if (event.repeat || (walks && event.key === 'Tab')) return
    if (!bare) event.preventDefault()
    parent.postMessage({ chord }, '*')
  })
}`
}

/** What a frame told, held to the keys of the app. */
export const readKeyMessage = (data: unknown): KeyMessage | undefined => {
  const chord = typeof data === 'object' && data !== null ? (data as { chord?: unknown }).chord : undefined
  return typeof chord === 'string' && isOwn(chord) ? { chord } : undefined
}

/** The key of a frame, pressed in the app. */
export const pressKey = ({ chord }: KeyMessage): void => {
  const held = chord.split('+')
  window.dispatchEvent(new KeyboardEvent('keydown', { key: held.at(-1)!, ctrlKey: held.includes('Ctrl'), shiftKey: held.includes('Shift') }))
}
