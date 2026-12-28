import { useEffect, useState } from 'react'
import { Keyboard, RotateCcw } from 'lucide-react'
import { ActionRow, BindField, Button, FormGrid, FormRow, ScreenNote } from '@ui/components'
import { actionsOf, chordOf, DEFAULT_KEYS, KEPT_KEYS, setAppKeys, useAppKeys } from '../shell/keys'
import type { KeyAction } from '../shell/keys'
import { VIEW_NAMES, viewLook } from '../shell/ViewTabs'

const ROWS: readonly { readonly action: KeyAction; readonly label: string; readonly note?: string }[] = [
  { action: 'find', label: 'Search the app' },
  { action: 'mode', label: 'Details or canvas', note: 'Switches Code and Devices between their lists and their drawing.' },
  { action: 'tab', label: 'Next tab', note: 'Goes through the tabs at the top of the window; with Shift to the one before. The Tab key pressed in a field goes to the next field, as ever.' },
  ...VIEW_NAMES.map((name) => ({ action: name, label: viewLook(name).title, note: 'Goes to the view, in the tab it is open in already. Views with the same key are gone to in turn.' })),
]
const labelOf = (action: KeyAction): string => ROWS.find((r) => r.action === action)!.label

/** The keys of the app (shell/keys.ts), each to change: a press waits for the key. */
export function ShortcutsCard() {
  const keys = useAppKeys()
  const [waiting, setWaiting] = useState<{ readonly action: KeyAction; readonly place: number }>()
  const [problem, setProblem] = useState<string>()
  const change = (action: KeyAction, place: number, chord: string) => setAppKeys({ ...keys, [action]: keys[action].map((k, i) => (i === place ? chord : k === chord ? '' : k)) })
  useEffect(() => {
    if (!waiting) return
    const key = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') return setWaiting(undefined)
      if (['Control', 'Shift', 'Meta', 'Alt', 'AltGraph'].includes(event.key)) return
      const chord = chordOf(event)
      if (!chord) return setProblem('Take a letter, a digit, Tab or a function key, alone or with Ctrl or Shift.')
      if (chord in KEPT_KEYS) return setProblem(`${chord} is ${KEPT_KEYS[chord]}: take another key.`)
      change(waiting.action, waiting.place, chord)
      setWaiting(undefined)
    }
    const away = () => setWaiting(undefined)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', away)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('blur', away) }
  })
  return (
    <>
      <FormGrid>
        {ROWS.map(({ action, label, note }) => {
          const shared = [...new Set(keys[action].filter(Boolean).flatMap((k) => actionsOf(k, keys)))].filter((a) => a !== action)
          return (
            <FormRow key={action} label={label} {...(note ? { note } : {})} {...(shared.length ? { hint: `Also: ${shared.map(labelOf).join(', ')}` } : {})}>
              {keys[action].map((chord, place) => {
                const on = waiting?.action === action && waiting.place === place
                return (
                  <BindField key={place} label={label} value={chord || undefined} icon={<Keyboard aria-hidden="true" />} ask="Press a key" waiting={on}
                    onPress={() => { setProblem(undefined); setWaiting(on ? undefined : { action, place }) }} onClear={() => change(action, place, '')} />
                )
              })}
            </FormRow>
          )
        })}
      </FormGrid>
      {problem && waiting && <ScreenNote>{problem}</ScreenNote>}
      <ActionRow>
        <Button size="sm" disabled={JSON.stringify(keys) === JSON.stringify(DEFAULT_KEYS)} onClick={() => { setWaiting(undefined); setAppKeys(DEFAULT_KEYS) }}><RotateCcw aria-hidden="true" />Restore the keys</Button>
      </ActionRow>
    </>
  )
}
