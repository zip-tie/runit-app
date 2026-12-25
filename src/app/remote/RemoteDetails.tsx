import { useEffect, useMemo, useRef, useState } from 'react'
import { Gamepad2, Keyboard, Link2, X } from 'lucide-react'
import { findVariable } from '@engine'
import type { Catalog, Project } from '@engine'
import { ActionRow, Button, Card, CardStack, ChoiceField, ColorField, FieldError, FormGrid, FormRow, LinkPicker, NumberField, PanelHeader, Switch, TextField } from '@ui/components'
import type { LinkChoice } from '@ui/components'
import { resolveIcon } from '@ui/framework'
import { listScreenSources, screenSourceLabel } from '../screens/screenBindings'
import type { ScreenSource } from '../screens/screenBindings'
import { keyName, movedInput, padInputName, readPad } from './inputs'
import { hasRange, propOf, springs, usualRange, withEntry } from './panel'
import type { ChannelInput, RemoteWidget } from './panel'
import { isWritable } from './remoteApi'
import type { RemotePanelState } from './useRemote'
import type { WidgetChannel, WidgetDef, WidgetProp } from './widgetLibrary'

const VARIABLES = 'Variables'

interface SourceChoice extends LinkChoice { readonly source: ScreenSource }

/** What a channel can be bound to: a control writes a variable, so only one the app may write; a display reads block outputs too. */
const choicesFor = (program: Project, catalog: Catalog, channel: WidgetChannel): SourceChoice[] =>
  listScreenSources(program, catalog, []).filter(({ source, type }) => {
    if (type === 'str') return channel.kind === 'text'
    if (channel.dir === 'show') return true
    const variable = source.kind === 'variable' ? findVariable(program.variables, source.id) : undefined
    return variable?.kind === 'value' && isWritable(variable)
  }).map((s) => ({ key: s.key, source: s.source, label: s.block === undefined ? s.label : s.name, group: s.block ?? VARIABLES, ...(s.type ? { type: s.type } : {}) }))

/** The variable a channel is bound to: a button that opens the picker, and one that takes the binding off. */
function BindField({ label, bound, choices, onPick, onClear }: { label: string; bound: string | undefined; choices: readonly SourceChoice[]; onPick: (source: ScreenSource) => void; onClear: () => void }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const button = anchor.current?.querySelector('button')
  return (
    <span ref={anchor} className="remote-bind">
      <Button size="sm" aria-expanded={open} title={bound ?? 'Choose a variable'} onClick={() => setOpen((o) => !o)}><Link2 aria-hidden="true" /><span className="remote-bind-name">{bound ?? 'Choose a variable…'}</span></Button>
      <Button size="sm" aria-label={`Unbind ${label}`} title="Unbind" disabled={bound === undefined} onClick={onClear}><X aria-hidden="true" /></Button>
      {open && button && <LinkPicker anchor={button} title={`Bind ${label}`} choices={choices} empty="No variable that fits: add one in Code." folds={(group) => group !== VARIABLES} onPick={(c) => { setOpen(false); onPick(c.source) }} onClose={() => setOpen(false)} />}
    </span>
  )
}

type Waiting = 'plus' | 'minus' | 'pad'

/** The keys and the gamepad's input that move a control: a press on a button waits for the key or the input the user moves then. */
function InputFields({ channel, spring, input, onChange }: { channel: WidgetChannel; spring: boolean; input: ChannelInput; onChange: (input: ChannelInput | undefined) => void }) {
  const [waiting, setWaiting] = useState<Waiting>()
  const latest = useRef({ input, onChange })
  latest.current = { input, onChange }
  useEffect(() => {
    if (!waiting) return
    const take = (part: ChannelInput) => { latest.current.onChange({ ...latest.current.input, ...part }); setWaiting(undefined) }
    const key = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') setWaiting(undefined)
      else if (waiting !== 'pad') take({ [waiting]: event.code })
    }
    const away = () => setWaiting(undefined)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', away)
    let before = readPad()
    let frame = 0
    if (waiting === 'pad') {
      frame = requestAnimationFrame(function look() {
        const now = readPad()
        const moved = before && now && movedInput(before, now)
        if (moved) return take({ pad: moved })
        before ??= now
        frame = requestAnimationFrame(look)
      })
    }
    return () => { cancelAnimationFrame(frame); window.removeEventListener('keydown', key, true); window.removeEventListener('blur', away) }
  }, [waiting])

  const clear = (part: Waiting) => {
    const { [part]: _gone, ...rest } = input
    onChange(Object.keys(rest).length > 0 ? rest : undefined)
  }
  const field = (part: Waiting, label: string, value: string | undefined, ask: string) => (
    <FormRow label={label}>
      <span className="remote-bind">
        <Button size="sm" aria-pressed={waiting === part} variant={waiting === part ? 'primary' : 'default'} title={ask} onClick={() => setWaiting(waiting === part ? undefined : part)}>
          {part === 'pad' ? <Gamepad2 aria-hidden="true" /> : <Keyboard aria-hidden="true" />}<span className="remote-bind-name">{waiting === part ? ask : value ?? 'None'}</span>
        </Button>
        <Button size="sm" aria-label={`Clear ${label}`} title="Clear" disabled={value === undefined} onClick={() => clear(part)}><X aria-hidden="true" /></Button>
      </span>
    </FormRow>
  )
  const flag = channel.kind === 'flag'
  const named = (code: string | undefined) => (code === undefined ? undefined : keyName(code))
  return (
    <>
      {field('plus', flag ? (spring ? 'Key, held' : 'Key, flips it') : 'Key, higher', named(input.plus), 'Press a key…')}
      {!flag && field('minus', 'Key, lower', named(input.minus), 'Press a key…')}
      {field('pad', 'Gamepad', input.pad && padInputName(input.pad), flag ? 'Press a button…' : 'Push it to the highest…')}
    </>
  )
}

function PropField({ prop, value, onChange }: { prop: WidgetProp; value: string | number | boolean; onChange: (value: string | number | boolean) => void }) {
  if (prop.type === 'switch') return <Switch checked={value === true} label={prop.label} onChange={onChange} />
  return (
    <FormRow label={prop.label}>
      {prop.type === 'number' ? <NumberField aria-label={prop.label} value={Number(value)} {...(prop.min === undefined ? {} : { min: prop.min })} {...(prop.max === undefined ? {} : { max: prop.max })} onCommit={onChange} />
        : prop.type === 'color' ? <ColorField aria-label={prop.label} value={String(value)} inherited={String(prop.default)} onChange={(color) => onChange(color ?? prop.default)} />
        : prop.type === 'choice' ? <ChoiceField<string> aria-label={prop.label} value={String(value)} choices={(prop.options ?? [])} onChange={(choice) => onChange(choice ?? prop.default)} />
        : <TextField aria-label={prop.label} value={String(value)} onChange={(event) => onChange(event.target.value)} />}
    </FormRow>
  )
}

/** The right panel of the Remote view: the selected widget's look, and for each channel its variable, the values at its ends and what moves it. */
export function RemoteDetails({ state, widget, def, program, catalog }: { state: RemotePanelState; widget: RemoteWidget; def: WidgetDef; program: Project; catalog: Catalog }) {
  const Icon = resolveIcon(def.icon)
  const update = (change: (w: RemoteWidget) => RemoteWidget, key?: string) => state.update(widget.id, change, key)
  const choices = useMemo(() => new Map(def.channels.map((c) => [c.id, choicesFor(program, catalog, c)])), [def, program, catalog])
  return (
    <div className="remote-details">
      <PanelHeader icon={<Icon aria-hidden="true" />} title={String(propOf(widget, def, 'caption') || def.label)} />
      <CardStack>
        {def.channels.map((c) => {
          const binding = widget.bind[c.id]
          const range = usualRange(c.kind)
          const gone = binding?.source.kind === 'variable' && !findVariable(program.variables, binding.source.id)
          const set = (change: { from?: number; to?: number }) => binding && update((w) => ({ ...w, bind: { ...w.bind, [c.id]: { ...binding, ...change } } }), `remote-range:${widget.id}.${c.id}`)
          return (
            <Card key={c.id} title={c.label} help={c.dir === 'control' ? 'The variable this control writes while the panel is in control, the values at its ends, and the keys and the gamepad input that move it.' : 'The value this shows.'}>
              <FormRow label={c.dir === 'control' ? 'Writes' : 'Shows'}>
                <BindField label={c.label} bound={binding && (gone ? 'Missing' : screenSourceLabel(program, catalog, binding.source, []))} choices={choices.get(c.id)!}
                  onPick={(source) => update((w) => ({ ...w, bind: { ...w.bind, [c.id]: { ...range, ...w.bind[c.id], source } } }))}
                  onClear={() => update((w) => ({ ...w, bind: withEntry(w.bind, c.id, undefined) }))} />
              </FormRow>
              {gone && <FieldError>The variable is no longer in the program.</FieldError>}
              {hasRange(c.kind) && (
                <FormGrid>
                  <FormRow label={c.kind === 'flag' ? 'Off' : 'Lowest'}><NumberField aria-label={`${c.label}: value at its start`} value={binding?.from ?? range.from} disabled={!binding} onCommit={(from) => set({ from })} /></FormRow>
                  <FormRow label={c.kind === 'flag' ? 'On' : 'Highest'}><NumberField aria-label={`${c.label}: value at its end`} value={binding?.to ?? range.to} disabled={!binding} onCommit={(to) => set({ to })} /></FormRow>
                </FormGrid>
              )}
              {c.dir === 'control' && <InputFields channel={c} spring={springs(widget, def, c)} input={widget.input[c.id] ?? {}} onChange={(input) => update((w) => ({ ...w, input: withEntry(w.input, c.id, input) }))} />}
            </Card>
          )
        })}
        {def.props.length > 0 && (
          <Card title="Look">
            {def.props.map((prop) => <PropField key={prop.id} prop={prop} value={propOf(widget, def, prop.id)!} onChange={(value) => update((w) => ({ ...w, props: { ...w.props, [prop.id]: value } }), `remote-prop:${widget.id}.${prop.id}`)} />)}
          </Card>
        )}
        <ActionRow><Button size="sm" onClick={() => state.remove(widget.id)}><X aria-hidden="true" />Remove the widget</Button></ActionRow>
      </CardStack>
    </div>
  )
}
