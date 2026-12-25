import { useMemo, useRef, useState } from 'react'
import { Link2, X } from 'lucide-react'
import { findVariable } from '@engine'
import type { Catalog, Project } from '@engine'
import { ActionRow, Button, Card, CardStack, ChoiceField, ColorField, DisclosureSection, FieldError, FormGrid, FormRow, LinkPicker, NumberField, PanelHeader, Switch, TextField } from '@ui/components'
import type { LinkChoice } from '@ui/components'
import { resolveIcon } from '@ui/framework'
import { listScreenSources, screenSourceLabel } from '../screens/screenBindings'
import type { ScreenSource } from '../screens/screenBindings'
import { DEAD_ZONE, FULL_TRAVEL_MS } from './drive'
import { InputFields } from './InputFields'
import type { InputRow } from './InputFields'
import { DEAD_ZONE_MAX, hasRange, propOf, springs, TRAVEL_MS, usualRange, withEntry, withInput } from './panel'
import type { ChannelInput, ChannelTune, RemoteWidget } from './panel'
import { isWritable, stepOf } from './remoteApi'
import type { RemotePanelState } from './useRemote'
import type { WidgetChannel, WidgetDef, WidgetProp } from './widgetLibrary'

const VARIABLES = 'Variables'

interface SourceChoice extends LinkChoice { readonly source: ScreenSource }

/** What a channel can be bound to: a control writes a variable, so only one the app may write; a display reads block outputs too. */
const choicesFor = (program: Project, catalog: Catalog, channel: WidgetChannel): SourceChoice[] =>
  listScreenSources(program, catalog, []).filter(({ source, type }) => {
    if (type === 'str' && channel.kind !== 'text') return false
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

/** The inputs that may move a control, by its kind. */
const rowsOf = (channel: WidgetChannel, spring: boolean): readonly InputRow[] => (channel.kind === 'flag'
  ? [{ part: 'plus', label: spring ? 'Key, held' : 'Key, flips it', ask: 'Press a key…' }, { part: 'pad', label: 'Gamepad', ask: 'Press a button…' }]
  : [
    { part: 'plus', label: 'Key, higher', ask: 'Press a key…' },
    { part: 'minus', label: 'Key, lower', ask: 'Press a key…' },
    { part: 'pad', label: 'Gamepad, higher', ask: 'Push it to the highest…' },
    { part: 'padMinus', label: 'Gamepad, lower', ask: 'Push it to the lowest…' },
  ])

const percent = (part: number): number => Math.round(part * 100)

/** How the control answers to its inputs: of a stick its dead zone and its curve, of a control that stays its pace. */
function TuneFields({ spring, tune, onChange }: { spring: boolean; tune: ChannelTune; onChange: (tune: ChannelTune) => void }) {
  return (
    <FormGrid>
      <FormRow label="Dead zone, %" note="How far a stick must leave its middle before the control moves, so that one that does not come back exactly does nothing.">
        <NumberField aria-label="Dead zone in percent" integer min={0} max={percent(DEAD_ZONE_MAX)} value={percent(tune.deadZone ?? DEAD_ZONE)} onCommit={(n) => onChange({ ...tune, deadZone: n / 100 })} />
      </FormRow>
      <FormRow label="Expo, %" note="Makes the gamepad finer near the middle, the ends still reached: 0 is straight, 100 the finest.">
        <NumberField aria-label="Expo in percent" integer min={0} max={100} value={percent(tune.expo ?? 0)} onCommit={(n) => onChange({ ...tune, expo: n / 100 })} />
      </FormRow>
      {!spring && (
        <FormRow label="Full travel, ms" note="How long a key or the gamepad, held at its end, takes to move the control from its lowest to its highest.">
          <NumberField aria-label="Full travel in ms" integer min={TRAVEL_MS.min} max={TRAVEL_MS.max} value={tune.travelMs ?? FULL_TRAVEL_MS} onCommit={(travelMs) => onChange({ ...tune, travelMs })} />
        </FormRow>
      )}
    </FormGrid>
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

/** The right panel of the Remote view: for each channel of the selected widget its variable and the values at its ends, then the widget's look, then what moves its controls. */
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
          const bound = binding?.source.kind === 'variable' ? findVariable(program.variables, binding.source.id) : undefined
          const type = bound?.kind === 'value' ? bound.type : undefined
          /** The step its range asks for; undefined when it has none. */
          const usual = type && binding && stepOf(type, { from: binding.from, to: binding.to })
          const whole = type !== undefined && type !== 'f32'
          const setStep = (step: number) => update((w) => {
            const { step: _old, ...rest } = w.bind[c.id]!
            return { ...w, bind: { ...w.bind, [c.id]: step === usual ? rest : { ...rest, step } } }
          }, `remote-range:${widget.id}.${c.id}`)
          const { from, to } = binding ?? range
          const setRest = (value: number | undefined) => update((w) => {
            const { rest: _old, ...others } = w.bind[c.id]!
            return { ...w, bind: { ...w.bind, [c.id]: value === undefined ? others : { ...others, rest: value } } }
          }, `remote-range:${widget.id}.${c.id}`)
          return (
            <Card key={c.id} title={c.label} help={c.dir === 'show' ? 'The value this shows.' : c.kind === 'text' ? 'The variable this writes while the panel is in control.' : 'The variable this control writes while the panel is in control, and the values at its ends.'}>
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
                  {c.dir === 'control' && c.kind !== 'flag' && (
                    <FormRow label="Step" note="How far apart the values are that the control takes. A move within a step writes nothing, so a wider one sends less. It follows the range until it is set to another one.">
                      <NumberField aria-label={`${c.label}: step`} integer={whole} min={whole ? 1 : (usual ?? 1) / 1000} step={whole ? 1 : (usual ?? 1) / 10} value={usual && (binding?.step ?? usual)} disabled={usual === undefined} onCommit={setStep} />
                    </FormRow>
                  )}
                  {c.dir === 'control' && c.kind === 'level' && (
                    <FormRow label="Default" note="Where the control goes, and what it writes, each time you start to drive; one that goes back when let go goes back here. None: it starts at the board's value and goes back to the lowest.">
                      <span className="remote-bind">
                        <NumberField aria-label={`${c.label}: default`} placeholder="None" integer={whole} min={Math.min(from, to)} max={Math.max(from, to)} step={usual ?? 1} value={binding?.rest} disabled={!binding} onCommit={setRest} />
                        <Button size="sm" aria-label={`Clear ${c.label}: default`} title="Clear" disabled={binding?.rest === undefined} onClick={() => setRest(undefined)}><X aria-hidden="true" /></Button>
                      </span>
                    </FormRow>
                  )}
                </FormGrid>
              )}
            </Card>
          )
        })}
        {def.props.length > 0 && (
          <Card title="Look">
            {def.props.map((prop) => <PropField key={prop.id} prop={prop} value={propOf(widget, def, prop.id)!} onChange={(value) => update((w) => ({ ...w, props: { ...w.props, [prop.id]: value } }), `remote-prop:${widget.id}.${prop.id}`)} />)}
          </Card>
        )}
        {def.channels.filter((c) => c.dir === 'control' && c.kind !== 'text').map((c) => {
          const spring = springs(widget, def, c)
          const input = widget.input[c.id] ?? {}
          const setInput = (next: ChannelInput | undefined, key?: string) => update((w) => ({ ...w, input: withEntry(w.input, c.id, next) }), key)
          return (
            <Card key={c.id} title={`${c.label}: keys and gamepad`} help="The keys and the gamepad inputs that move this control while the panel is in control.">
              <InputFields rows={rowsOf(c, spring)} input={input} onChange={setInput} />
              {c.kind !== 'flag' && (
                <DisclosureSection label="Advanced">
                  <TuneFields spring={spring} tune={input.tune ?? {}} onChange={(tune) => setInput(withInput(input, 'tune', tune), `remote-tune:${widget.id}.${c.id}`)} />
                </DisclosureSection>
              )}
            </Card>
          )
        })}
        <ActionRow><Button size="sm" onClick={() => state.remove(widget.id)}><X aria-hidden="true" />Remove the widget</Button></ActionRow>
      </CardStack>
    </div>
  )
}
