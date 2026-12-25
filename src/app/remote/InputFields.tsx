import { useEffect, useRef, useState } from 'react'
import { Gamepad2, Keyboard, X } from 'lucide-react'
import { Button, FormRow } from '@ui/components'
import { keyName, movedInput, padInputName, readPad } from './inputs'
import { withInput } from './panel'
import type { ChannelInput } from './panel'

/** A key or a gamepad's input to map: its place in the input, its name, and what the button asks for while it waits. */
export interface InputRow {
  readonly part: 'plus' | 'minus' | 'pad' | 'padMinus'
  readonly label: string
  readonly ask: string
}

const isPad = (part: InputRow['part']): part is 'pad' | 'padMinus' => part === 'pad' || part === 'padMinus'

/** The keys and the gamepad's inputs that move something: a press on a button waits for the key or the input the user moves then. */
export function InputFields({ rows, input, onChange }: { rows: readonly InputRow[]; input: ChannelInput; onChange: (input: ChannelInput | undefined) => void }) {
  const [waiting, setWaiting] = useState<InputRow['part']>()
  const latest = useRef({ input, onChange })
  latest.current = { input, onChange }
  useEffect(() => {
    if (!waiting) return
    const take = <K extends InputRow['part']>(part: K, value: ChannelInput[K]) => { latest.current.onChange(withInput(latest.current.input, part, value)); setWaiting(undefined) }
    const key = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') setWaiting(undefined)
      else if (!isPad(waiting)) take(waiting, event.code)
    }
    const away = () => setWaiting(undefined)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', away)
    let before = readPad()
    let frame = 0
    if (isPad(waiting)) {
      frame = requestAnimationFrame(function look() {
        const now = readPad()
        const moved = before && now && movedInput(before, now)
        if (moved) return take(waiting, moved)
        before ??= now
        frame = requestAnimationFrame(look)
      })
    }
    return () => { cancelAnimationFrame(frame); window.removeEventListener('keydown', key, true); window.removeEventListener('blur', away) }
  }, [waiting])

  const nameOf = (part: InputRow['part']): string | undefined => {
    if (isPad(part)) return input[part] && padInputName(input[part])
    return input[part] === undefined ? undefined : keyName(input[part])
  }
  return (
    <>
      {rows.map(({ part, label, ask }) => {
        const value = nameOf(part)
        return (
          <FormRow key={part} label={label}>
            <span className="remote-bind">
              <Button size="sm" aria-pressed={waiting === part} variant={waiting === part ? 'primary' : 'default'} title={ask} onClick={() => setWaiting(waiting === part ? undefined : part)}>
                {isPad(part) ? <Gamepad2 aria-hidden="true" /> : <Keyboard aria-hidden="true" />}<span className="remote-bind-name">{waiting === part ? ask : value ?? 'None'}</span>
              </Button>
              <Button size="sm" aria-label={`Clear ${label}`} title="Clear" disabled={value === undefined} onClick={() => onChange(withInput(input, part, undefined))}><X aria-hidden="true" /></Button>
            </span>
          </FormRow>
        )
      })}
    </>
  )
}
