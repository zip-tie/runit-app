import { useState } from 'react'
import { formatSteps, outputKey, parseSteps } from '@engine'
import type { PathStep } from '@engine'
import { Button, FieldError, TextField } from '@ui/components'
import { liveFields, useLive } from '../run/live'
import type { OutputSource } from './blocks'
import './PathEditor.css'

const MAX_FIELDS = 12

/** Steps as they are typed: no dot before the first name. */
const fieldText = (steps: readonly PathStep[]): string => formatSteps([], steps).replace(/^\./, '')

/**
 * The field a pin reads in an object made at run time (a message's JSON): typed by name, or picked from what the board last held
 * while it is watched live. Empty: the whole object. `onChange` gets undefined while the text is no path.
 */
export function MessageField({ source, label, autoFocus, onChange }: {
  source: OutputSource
  label: string
  autoFocus?: boolean
  onChange: (steps: readonly PathStep[] | undefined) => void
}) {
  const [text, setText] = useState(fieldText(source.steps ?? []))
  const tree = useLive().tree(outputKey(source.block, source.pin))
  const read = parseSteps(text)
  const typed = text.trim().toLowerCase()
  const seen = (tree ? liveFields(tree) : []).map((steps) => ({ steps, text: fieldText(steps) }))
  const fields = seen.some((f) => f.text.toLowerCase() === typed) ? seen : seen.filter((f) => f.text.toLowerCase().includes(typed))
  const type = (next: string) => {
    setText(next)
    const parsed = parseSteps(next)
    onChange('steps' in parsed ? parsed.steps : undefined)
  }
  return (
    <div className="message-field">
      <TextField className="message-field-text" value={text} placeholder="field: temp, motor.speed" aria-label={label} autoFocus={autoFocus}
        title="The field of the message to read, by its name in the JSON; empty: the whole message" aria-invalid={'problem' in read}
        onChange={(event) => type(event.target.value)} />
      <FieldError>{'problem' in read ? read.problem : undefined}</FieldError>
      {fields.length > 0 && (
        <div className="path-chips">
          {fields.slice(0, MAX_FIELDS).map((f) => <Button key={f.text} size="sm" title={`Read ${f.text}`} onClick={() => type(f.text)}>{f.text}</Button>)}
          {fields.length > MAX_FIELDS && <span className="path-more">+{fields.length - MAX_FIELDS} more: type a name</span>}
        </div>
      )}
    </div>
  )
}
