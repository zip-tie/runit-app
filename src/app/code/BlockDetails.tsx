import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Check, Link2, Minus, Plus, Search, X } from 'lucide-react'
import { CASES_EDITOR, TEXT_EDITOR, casesOf, draftForVariable, flattenVariables, formatSteps, outputKey, shapeOf, sourceReads, toPath, variantOf } from '@engine'
import type { BlockInstance, BlockType, CaseValue, Field, FieldValue, ObjectPath, PathStep, Pin, Source, SourceReads } from '@engine'
import { MQTT_TOPIC_WIRE_SIZE, onboardActions } from '@backend'
import { Badge, Button, Card, CardStack, ChoiceField, ColorField, colorHex, colorNumber, FieldError, FormRow, LinkPicker, NumberField, PanelHeader, SegmentedSwitch, Slider, Switch, TextField, TypeLead, useErrorToast } from '@ui/components'
import type { Choice, LinkChoice } from '@ui/components'
import { useAppPrefs } from '../appSettings/AppPrefs'
import { ErrorsCard } from '../console/ErrorView'
import { colorFields, joinColor, splitColor } from '../devices/colorParts'
import { channelChoices, devicePins, pinChoiceLabel, pinHint, pinNumber } from '../devices/devices'
import { childStep, liveTreeSummary, useLive } from '../run/live'
import type { LiveTreeNode } from '../run/live'
import type { MqttChannel } from '../project/projectFile'
import { findMqttChannelsByTopic, mqttBlocks, mqttChannelLabel, mqttTopicError } from '../settings/mqttChannels'
import { blockDiagnostics, connect, connectWithFlow, disconnect, formulaSources, groupCount, isBlockTarget, messageSource, pinsOf, pointerOptions, pointersOf, showsInput, sourceLabel, standIn, keepFlow, withField, withGroupCount, withKind, withTemplate } from './blocks'
import type { PinTarget } from './blocks'
import { TextEditor } from './TextEditor'
import { MessageField } from './MessageField'
import { ExpressionEditor } from './ExpressionEditor'
import { pathOf } from './variables'
import { PathEditor, pinLead } from './PathEditor'
import { blockPinChoices, deviceChoicesFor, eventChoicesFor, eventPlaces, hasMatchingDevice, runsOperation, withFieldValue } from './useBlocks'
import type { BlocksState } from './useBlocks'
import type { CodeState } from './useCode'
import { VARIABLE_DRAG_TYPE } from './VariablesExplorer'
import './Blocks.css'

const ANY = 'any'

/** A field's stored value as a choice key (`any`, an option's value as text). */
const keyOf = (value: FieldValue | undefined): string | undefined => (value === undefined ? undefined : String(value))

/** The variable selected in the tree, as a path a pin can read. */
const selectedPath = (code: CodeState): ObjectPath | undefined => {
  const id = code.selected?.variable.id
  const draft = id === undefined ? undefined : draftForVariable(code.tree, id)
  return draft && toPath(draft)
}

/** One setting of a block, by its type: a choice, a number, a switch, a device, a pin, an event, an action. */
function FieldInput({ field, block, blocks, onChange }: { field: Field; block: BlockInstance; blocks: BlocksState; onChange: (value: FieldValue | undefined) => void }) {
  const value = block.values?.[field.id]
  const prefs = useAppPrefs()
  const any = field.any !== undefined ? ANY : undefined
  const choose = (choices: Choice<string>[], empty?: string, unavailable: (v: string) => string = () => 'No longer available') => (
    <ChoiceField<string> aria-label={field.alias} value={keyOf(value) ?? (field.default !== undefined ? keyOf(field.default === field.any ? ANY : field.default) : undefined)} choices={choices}
      emptyLabel={empty} placeholder={`Choose ${field.alias.toLowerCase()}`} unavailableLabel={unavailable}
      onChange={(next) => onChange(next === undefined ? undefined : next === ANY ? ANY : Number.isNaN(Number(next)) ? next : Number(next))} />
  )
  const anyChoice: Choice<string>[] = any ? [{ value: ANY, label: 'Any' }] : []
  const deviceOf = (): number | undefined => {
    const v = field.deviceField ? block.values?.[field.deviceField] : block.device
    return typeof v === 'number' ? v : undefined
  }
  const { devices } = blocks
  // The setting beside this one that names the same device (an event's pin, a pin's event): a number when one is chosen, not Any.
  const sibling = (type: string): number | undefined => {
    const other = blocks.catalog.get(block.type)?.fields.find((f) => f.type === type && f.deviceField === field.deviceField)
    const v = other ? block.values?.[other.id] : undefined
    return typeof v === 'number' ? v : undefined
  }
  switch (field.type) {
    case 'enum':
      return choose([...anyChoice, ...(field.options ?? []).map((o) => ({ value: String(o.value), label: o.alias, description: o.description }))])
    case 'boolean':
      return <Switch checked={value === true || (value === undefined && field.default === true)} label={field.alias} onChange={(on) => onChange(on)} />
    case 'device':
      return choose([...anyChoice, ...devices.devices.map((d) => ({ value: String(d.id), label: d.name, description: d.type?.label }))], undefined, () => 'A removed device')
    case 'pin': {
      const device = deviceOf()
      const info = device === undefined ? undefined : devices.devices.find((d) => d.id === device)
      // Where an event comes from: the pins or channels that raise the chosen one; of any device, any.
      if (field.deviceField) {
        const places = info ? eventPlaces(devices, info, sibling('event')) : []
        return choose([...anyChoice, ...places.map((p) => ({ ...p, value: String(p.value) }))], undefined, (n) => `${pinNumber(Number(n))} (not available)`)
      }
      if (info === undefined || devicePins(info) === undefined) break
      // The pins this block's command may take on that device, as the device's test panel offers them.
      return choose([...anyChoice, ...blockPinChoices(devices, blocks.catalog.get(block.type)!, block.variant, field.id, info).map((pin) => {
        const hint = pinHint(info, pin)
        return { value: String(pin), label: pinChoiceLabel(devices.devices, info.id, pin), ...(hint ? { description: hint } : {}) }
      })], undefined, (pin) => `${pinNumber(Number(pin))} (not available)`)
    }
    case 'event': {
      // Only what can happen there: an IO event where a pin's interrupt raises it (that pin's, when one is chosen).
      const events = eventChoicesFor(devices, deviceOf(), sibling('pin')).map((e) => ({ value: String(e.code), label: e.label, ...(e.description ? { description: e.description } : {}), ...(e.group ? { group: e.group } : {}) }))
      return choose([...anyChoice, ...events])
    }
    case 'action':
      return choose([
        ...blocks.devices.project.actions.map((a) => ({ value: String(a.id), label: a.name, group: 'The project\'s' })),
        ...onboardActions().map((a) => ({ value: String(a.id), label: a.alias, group: 'The board\'s' })),
      ], undefined, () => 'A removed action')
    case 'screen':
      // A screen by its name; one removed from the project is said so, never by its ID.
      return choose(blocks.ctx.screens.map((s) => ({ value: String(s.id), label: s.name })), undefined, () => 'A removed screen')
    case 'screen_element':
      return choose(blocks.ctx.elements.map((e) => ({ value: String(e.id), label: e.name, group: e.screen })), undefined, () => 'A removed element')
    case 'mqtt_channel':
      return <MqttChannelField field={field} block={block} blocks={blocks} onChange={onChange} />
    case 'ble_channel':
      return <BleChannelField field={field} block={block} blocks={blocks} onChange={onChange} />
    case 'string':
      return <TextField aria-label={field.alias} value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value || undefined)} />
    default:
      break
  }
  const channels = field.channel ? channelChoices(devices.devices.find((d) => d.id === deviceOf())) : []
  if (channels.length > 0) return choose(channels.map((c) => ({ ...c, value: String(c.value) })), undefined, (n) => `Channel ${Number(n) + 1} (not available)`)
  const integer = field.rawType !== undefined && field.rawType !== 'float' && (field.scale === undefined || field.scale === 1)
  const number = typeof value === 'number' ? value : typeof field.default === 'number' ? field.default : undefined
  if (field.slider && prefs.sliders && field.min !== undefined && field.max !== undefined) {
    return <Slider label={field.alias} value={number} min={field.min} max={field.max} step={field.step ?? 1} format={(n) => `${n}${field.unit ? ` ${field.unit}` : ''}`} onChange={onChange} />
  }
  return (
    <span className="block-number">
      <NumberField aria-label={field.alias} integer={integer} min={field.min} max={field.max} value={number === field.any ? undefined : number} placeholder={field.anyLabel ?? (field.min !== undefined ? `${field.min} or more` : 'A number')} onCommit={(n) => onChange(n)} />
      {field.unit && <span className="block-unit">{field.unit}</span>}
    </span>
  )
}

/** The value of a switch's case: a number, a text when the selector is one, either when what it reads is known only at run time. */
function CaseField({ value, place, reads, onChange }: { value: CaseValue; place: number; reads: SourceReads; onChange: (value: CaseValue) => void }) {
  const label = `Value of case ${place + 1}`
  if (reads === 'number' && typeof value !== 'string') return <NumberField aria-label={label} integer value={value ?? place} onCommit={(n) => onChange(n === place ? null : n)} />
  const typed = (text: string): CaseValue => (text === '' ? null : reads !== 'text' && String(Number(text)) === text ? Number(text) : text)
  return <TextField aria-label={label} value={value === null ? '' : String(value)} placeholder={reads === 'text' ? 'A text' : String(place)} onChange={(event) => onChange(typed(event.target.value))} />
}

/** Setting editor for a Bluetooth channel: pick one of the project's, or make a new one without leaving Code. */
function BleChannelField({ field, block, blocks, onChange }: {
  field: Field
  block: BlockInstance
  blocks: BlocksState
  onChange: (value: FieldValue | undefined) => void
}) {
  const { showError } = useErrorToast()
  return (
    <div className="block-channel-row">
      <ChoiceField<string>
        aria-label={field.alias}
        value={keyOf(block.values?.[field.id])}
        choices={(blocks.ctx.bleChannels ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
        placeholder="Choose channel"
        unavailableLabel={() => 'A removed Bluetooth channel'}
        onChange={(next) => onChange(next === undefined ? undefined : Number(next))}
      />
      <Button size="sm" title="Add a Bluetooth channel to the project and use it here (its name and UUIDs: Project → Bluetooth)"
        onClick={() => { if (!blocks.addBleChannel(block.id, field.id)) showError('The board takes no more channels: remove one in Project, Bluetooth first.') }}>
        <Plus aria-hidden="true" />New
      </Button>
    </div>
  )
}

/** The topic of the chosen channel, changed in place: taken on Enter or when the field is left, Escape puts it back. */
function MqttTopicField({ channel, direction, others, onTopic }: { channel: MqttChannel; direction: 'pub' | 'sub'; others: number; onTopic: (topic: string) => void }) {
  const saved = direction === 'pub' ? channel.pubTopic : channel.subTopic
  const [draft, setDraft] = useState(saved)
  const changed = draft.trim() !== saved.trim()
  const problem = changed ? mqttTopicError(draft, direction) : undefined
  const take = () => { if (changed && !problem) onTopic(draft.trim()) }
  return (
    <>
      <div className="block-mqtt-input-row">
        <span className="block-mqtt-text">Topic</span>
        <TextField
          aria-label={direction === 'pub' ? 'Topic it publishes on' : 'Topic it hears'}
          maxLength={MQTT_TOPIC_WIRE_SIZE - 1}
          value={draft}
          placeholder={direction === 'pub' ? 'Topic, e.g. robot/telemetry' : 'Topic, e.g. robot/cmd'}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={take}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); take() }
            if (event.key === 'Escape') { event.stopPropagation(); setDraft(saved) }
          }}
        />
      </div>
      {problem && <FieldError>{problem}</FieldError>}
      {others > 0 && <span className="block-mqtt-text">{others === 1 ? 'Another block uses this channel too.' : `${others} other blocks use this channel too.`}</span>}
    </>
  )
}

/** Setting editor for an MQTT channel: pick one and change its topic, or search/create by topic inline without leaving Code. */
function MqttChannelField({ field, block, blocks, onChange }: {
  field: Field
  block: BlockInstance
  blocks: BlocksState
  onChange: (value: FieldValue | undefined) => void
}) {
  const direction: 'pub' | 'sub' = block.type === 'mqtt_recv' ? 'sub' : 'pub'
  const channels = blocks.ctx.mqttChannels ?? []
  const rawChannels = blocks.mqttChannelsRaw
  const value = block.values?.[field.id]
  const chosen = rawChannels.find((c) => c.provider === value)
  const [open, setOpen] = useState(channels.length === 0)
  const [topic, setTopic] = useState('')
  const [name, setName] = useState('')
  const [createErr, setCreateErr] = useState<string>()

  useEffect(() => {
    setOpen(channels.length === 0)
    setTopic('')
    setName('')
    setCreateErr(undefined)
  }, [block.id])

  const lookup = findMqttChannelsByTopic(rawChannels, topic, direction, blocks.providerNames)
  const trimmed = topic.trim()
  const topicProblem = trimmed ? mqttTopicError(trimmed, direction) : undefined

  const finish = (id: number | undefined) => {
    if (id === undefined) {
      setCreateErr('The board takes no more MQTT channels: remove one in Project, Wi-Fi & MQTT first.')
      return
    }
    setTopic('')
    setName('')
    setCreateErr(undefined)
    setOpen(false)
  }

  const pickExisting = (id: number) => {
    onChange(id)
    setTopic('')
    setName('')
    setCreateErr(undefined)
    setOpen(false)
  }

  const handlePrimary = () => {
    if (lookup.exact) {
      pickExisting(lookup.exact.provider)
      return
    }
    if (topicProblem || !trimmed) {
      setCreateErr(topicProblem ?? mqttTopicError('', direction))
      return
    }
    if (lookup.opposite) {
      finish(blocks.ensureMqttChannel(block.id, field.id, direction, trimmed, { reuseProvider: lookup.opposite.provider }))
      return
    }
    finish(blocks.ensureMqttChannel(block.id, field.id, direction, trimmed, { name }))
  }

  const handleCreateNew = () => {
    if (topicProblem || !trimmed) {
      setCreateErr(topicProblem ?? mqttTopicError('', direction))
      return
    }
    finish(blocks.ensureMqttChannel(block.id, field.id, direction, trimmed, { name }))
  }

  return (
    <div className="block-mqtt-field">
      <div className="block-channel-row">
        <ChoiceField<string>
          aria-label={field.alias}
          value={keyOf(value)}
          choices={channels.map((c) => {
            const topics = [c.pubTopic && `TX: ${c.pubTopic}`, c.subTopic && `RX: ${c.subTopic}`].filter(Boolean).join(' · ')
            return { value: String(c.id), label: c.name, ...(topics ? { description: topics } : {}) }
          })}
          placeholder="Choose channel"
          unavailableLabel={() => 'A removed MQTT channel'}
          onChange={(next) => onChange(next === undefined ? undefined : Number(next))}
        />
        <Button size="sm" title={open ? 'Hide the search and the new channel' : 'Another channel: find or create one by its topic'} onClick={() => setOpen((o) => !o)}>
          {open ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {open ? 'Close' : 'New'}
        </Button>
      </div>
      {chosen && (
        <MqttTopicField
          key={`${block.id} ${chosen.provider} ${chosen.pubTopic} ${chosen.subTopic}`}
          channel={chosen} direction={direction}
          others={mqttBlocks(blocks.catalog, blocks.program.blocks, chosen.provider).filter((b) => b.id !== block.id).length}
          onTopic={(next) => blocks.setMqttTopic(chosen.provider, direction, next)}
        />
      )}

      {open && (
        <div className="block-mqtt-panel">
          <div className="block-mqtt-input-row">
            <Search aria-hidden="true" className="block-mqtt-icon" />
            <TextField
              aria-label={direction === 'pub' ? 'Publish topic' : 'Subscribe topic'}
              maxLength={MQTT_TOPIC_WIRE_SIZE - 1}
              value={topic}
              placeholder={direction === 'pub' ? 'Find or add TX topic (e.g. robot/telemetry)' : 'Find or add RX topic (e.g. robot/cmd)'}
              onChange={(event) => { setTopic(event.target.value); setCreateErr(undefined) }}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); handlePrimary() } }}
            />
          </div>

          {lookup.exact && (
            <div className="block-mqtt-match is-exact">
              <span>Exists: <b>{mqttChannelLabel(lookup.exact, blocks.providerNames)}</b></span>
              <Button size="sm" onClick={() => pickExisting(lookup.exact!.provider)}>
                <Check aria-hidden="true" />Use
              </Button>
            </div>
          )}

          {lookup.opposite && (
            <div className="block-mqtt-match is-opposite">
              <span>
                <b>{mqttChannelLabel(lookup.opposite, blocks.providerNames)}</b> already uses this topic for {direction === 'pub' ? 'RX' : 'TX'}
              </span>
              <div className="block-mqtt-actions">
                <Button size="sm" onClick={() => finish(blocks.ensureMqttChannel(block.id, field.id, direction, trimmed, { reuseProvider: lookup.opposite!.provider }))}>
                  Add {direction === 'pub' ? 'TX' : 'RX'} &amp; use
                </Button>
                <Button size="sm" onClick={handleCreateNew} disabled={!!topicProblem}>
                  New channel
                </Button>
              </div>
            </div>
          )}

          {lookup.matches.length > 0 && (
            <div className="block-mqtt-suggestions">
              {lookup.matches.slice(0, 4).map((ch) => (
                <button key={ch.provider} type="button" className="block-mqtt-chip" onClick={() => pickExisting(ch.provider)}>
                  <b>{mqttChannelLabel(ch, blocks.providerNames)}</b>
                  <span>{[ch.pubTopic && `TX ${ch.pubTopic}`, ch.subTopic && `RX ${ch.subTopic}`].filter(Boolean).join(' · ')}</span>
                </button>
              ))}
            </div>
          )}

          {!lookup.exact && !lookup.opposite && trimmed.length > 0 && (
            <div className="block-mqtt-create">
              <TextField
                aria-label="Channel name (optional)"
                maxLength={32}
                value={name}
                placeholder="Optional channel name"
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); handleCreateNew() } }}
              />
              <Button size="sm" disabled={!!topicProblem} onClick={handleCreateNew}>
                <Plus aria-hidden="true" />Create &amp; select
              </Button>
            </div>
          )}

          {(topicProblem || createErr) && <FieldError>{createErr ?? topicProblem}</FieldError>}
        </div>
      )}
    </div>
  )
}

/** Recursive live dynamic object monitor rendered in BlockDetails for pointer/JSON outputs (e.g. MQTT receive). */
function LiveObjectTree({ node, pathPrefix, depth = 0 }: { node: LiveTreeNode; pathPrefix?: string; depth?: number }) {
  const indent = Math.max(0, depth - 1) * 14
  const kids = node.children
  if (!kids) {
    return (
      <div className="block-live-leaf" style={{ paddingLeft: `${6 + indent}px` }}>
        <span className="live-dyn-type">{node.type ?? '?'}</span>
        <span className="block-live-key">{node.name || 'value'}</span>
        {pathPrefix && <code className="block-live-path" title="Accessor path">{pathPrefix}</code>}
        <Badge size="compact" tone="success" className={`live-value ${node.changed ? 'is-changed' : ''}`}>{node.valueText ?? '…'}</Badge>
      </div>
    )
  }
  return (
    <div className="block-live-group">
      {depth > 0 && (
        <div className="block-live-leaf" style={{ paddingLeft: `${6 + indent}px` }}>
          <span className="live-dyn-type">obj</span>
          <span className="block-live-key">{node.name || 'object'}</span>
          <Badge size="compact" tone="success" className={`live-value ${node.changed ? 'is-changed' : ''}`}>{liveTreeSummary(node)}</Badge>
        </div>
      )}
      {kids.length === 0
        ? <p className="block-muted" style={{ paddingLeft: `${6 + indent}px` }}>{'{}'} (empty)</p>
        : kids.map((child, i) => {
            const childPath = pathPrefix ? `${pathPrefix}${formatSteps([], [childStep(child)])}` : undefined
            return <LiveObjectTree key={`${child.id}:${i}`} node={child} pathPrefix={childPath} depth={depth + 1} />
          })}
    </div>
  )
}

/** The fields the user sets: the block's and its variant's, not those the variant fixes or hides. */
const settingFields = (type: BlockType, block: BlockInstance): Field[] =>
  shapeOf(type, block.variant).fields.filter((f) => f.fixed === undefined && !f.hidden && f.type !== 'accessor')

/**
 * The right panel of the Code view for the selected block: its name, what it is, its settings (the operation and the device of a
 * device block), its formula, its pins (a click opens what a pin reads; the variable selected in the tree goes on with one click),
 * what it runs on, what the compiler says of it and the board's errors about it.
 */
/** `onDocs`: shows the docs' page of a block type; undefined: it has none. */
export function BlockDetails({ blocks, code, onDocs }: { blocks: BlocksState; code: CodeState; onDocs?: (type: string) => (() => void) | undefined }) {
  const block = blocks.selected
  const live = useLive()
  const context = blocks.ctx
  const sources = useMemo(() => (block && context.language(block.type) ? formulaSources(context, block.id) : []), [context, block?.id, block?.type])
  const [active, setActive] = useState<PinTarget>()
  // The link picker open on a setting's link button: the pin it wires, the button, the pin's name.
  const [linking, setLinking] = useState<{ target: PinTarget; anchor: HTMLElement; title: string }>()
  const pinsRef = useRef<HTMLDivElement>(null)
  useEffect(() => setActive(undefined), [block?.id])
  // The pin editor belongs to the pin being filled: a press elsewhere closes it (the variables' tree excepted: a variable is picked there).
  useEffect(() => {
    if (!active) return
    const onPress = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null
      if (pinsRef.current?.contains(target) || target?.closest('.code-explorer')) return
      setActive(undefined)
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setActive(undefined) }
    document.addEventListener('pointerdown', onPress, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPress, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [active])
  if (!block) return null
  const type = blocks.catalog.get(block.type)
  if (!type) return <div className="block-details"><PanelHeader title={`Unknown block ${block.type}`} /></div>
  const openDocs = onDocs?.(type.id)
  const variant = variantOf(type, block.variant)
  const pins = pinsOf(blocks.catalog, block)!
  const language = blocks.ctx.language(block.type)
  const ctx = blocks.ctx
  const tree = code.tree
  const chosen = selectedPath(code)
  const chosenName = code.selected ? code.selected.variable.name : undefined
  const change = (fn: (b: BlockInstance) => BlockInstance, key?: string) => blocks.update(block.id, fn, key)
  const setValue = (id: string, value: FieldValue | undefined) => change((b) => ({ ...b, values: withFieldValue(blocks.devices, type, b.values ?? {}, id, value) }), `block-value:${block.id}:${id}`)
  const diagnostics = blockDiagnostics(blocks.compiled.diagnostics, block.id)
  const fieldProblem = (id: string) => diagnostics.filter((d) => d.where.field === id).map((d) => d.message).join(' ')
  // A required input left unwired is marked on its slot (`pin-unwired`); what else the compiler says of a pin goes under it.
  const pinProblem = (side: 'in' | 'out' | 'en', index: number) => diagnostics.filter((d) => d.where.pin?.side === side && d.where.pin.index === index && d.code !== 'pin-unwired').map((d) => d.message).join(' ')
  const missing = (index: number) => diagnostics.find((d) => d.code === 'pin-unwired' && d.where.pin?.side === 'in' && d.where.pin.index === index)?.message
  const general = diagnostics.filter((d) => !d.where.field && !d.where.pin && !(type.integration !== 'core' && d.code.startsWith('device')))
  // A setting that has an input pin is edited on that pin's row (Pins): the choice is the input's constant until a variable is wired.
  const fields = settingFields(type, block)
  // What the link picker offers: every variable but the folders, by its path (a key is the variable's id).
  const linkChoices: LinkChoice[] = linking ? flattenVariables(tree).filter((v) => v.kind !== 'folder')
    .map((v) => ({ key: v.id, label: pathOf(tree, v.id) ?? v.name, group: 'Variables', ...(v.kind === 'value' ? { type: v.type } : {}) })) : []
  // The setting a pin stands for while unwired: a field with an input (a device command's argument), or a pin the block lists that
  // overrides one (Set's source: the Value, or the Text into a text variable).
  const standsFor = (pin: Pin) => standIn(ctx, block, pin)
  const onPin = (field: Field) => pins.inputs.some(({ pin }) => pin.overrides === field.id || pin.overridesText === field.id)
  const color = colorFields(fields)
  const settingsOnly = fields.filter((f) => !onPin(f))
  const cases = type.editor === CASES_EDITOR ? casesOf(block.editor, pins.outputs.length) : undefined
  const setCase = (index: number, value: CaseValue) => change((b) => ({ ...b, editor: { cases: casesOf(b.editor, pins.outputs.length).map((v, i) => (i === index ? value : v)) } }), `block-case:${block.id}:${index}`)
  const inputGroup = groupCount(type, block, 'inputs')
  const outputGroup = groupCount(type, block, 'outputs')
  const devices = type.integration === 'core' ? [] : deviceChoicesFor(blocks.devices, type, block.variant)
  // The operations of the chosen device first, then those only another one runs: picking one of them takes the block to that device.
  const own = blocks.devices.devices.find((d) => d.id === block.device)
  const operations: Choice<string>[] = type.variants
    .filter((v) => v.id === variant?.id || hasMatchingDevice(blocks.devices, type, v.id))
    .map((v) => ({ value: v.id, label: v.alias, ...(v.description ? { description: v.description } : {}), ...(own && !runsOperation(blocks.devices.catalog, own, type, v.id) ? { group: 'Other devices' } : {}) }))
    .sort((a, b) => Number(a.group === 'Other devices') - Number(b.group === 'Other devices'))
  const setOperation = (next: string) => change((b) => {
    const fitting = type.integration === 'core' ? [] : deviceChoicesFor(blocks.devices, type, next)
    const stays = !own || runsOperation(blocks.devices.catalog, own, type, next)
    return { ...withKind(type, b, next), ...(stays ? {} : { device: fitting.length === 1 ? fitting[0]!.id : null }) }
  })
  const wiredField = (id: string) => {
    const pin = pins.inputs.find(({ pin }) => pin.overrides === id || pin.overridesText === id)
    const source = pin ? block.inputs[pin.index] : undefined
    return source ? sourceLabel(ctx, source) : undefined
  }

  const setPin = (target: PinTarget, source: Source | null) => change((b) => (source ? connect(b, target, source) : disconnect(b, target)))
  /** A variable dragged from the tree onto an input's pin. */
  const dropOn = (target: PinTarget) => ({
    onDragOver: (event: React.DragEvent) => { if (event.dataTransfer.types.includes(VARIABLE_DRAG_TYPE)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } },
    onDrop: (event: React.DragEvent) => {
      const draft = draftForVariable(tree, event.dataTransfer.getData(VARIABLE_DRAG_TYPE))
      const path = draft && toPath(draft)
      if (!path) return
      event.preventDefault()
      setPin(target, { kind: 'variable', path })
    },
  })
  const pathEditor = (target: PinTarget, title: string, value: Parameters<typeof pinLead>[0], path: ObjectPath | undefined) => (
    <PathEditor key={`${target.side}:${target.index}`} tree={tree} title={title} value={value} path={path} selected={chosen}
      onChange={(p) => {
        if (target.side === 'en') {
          if (p) change((b) => connect(b, { block: b.id, side: 'en' }, { kind: 'variable', path: p }))
          return
        }
        setPin(target, p ? { kind: 'variable', path: p } : null)
      }}
      onCreate={(name, t) => code.create(name, t)} onClose={() => setActive(undefined)} />
  )

  return (
    <div className="block-details">
      <PanelHeader icon={<span className={`block-details-swatch cat-${type.category}`} aria-hidden="true" />} title={(
        <TextField className="block-name-field" value={block.name ?? ''} placeholder={type.alias} aria-label="Name of the block" title="The block's name: empty, it is called by its type"
          onChange={(event) => change((b) => ({ ...b, name: event.target.value || undefined }), `block-name:${block.id}`)} />
      )}>
        {openDocs && <Button size="icon-sm" aria-label="How it works" title={`How ${type.alias} works, with an example to try`} onClick={openDocs}><BookOpen aria-hidden="true" /></Button>}
      </PanelHeader>
      <p className="block-description">{variant?.description ?? type.description}</p>
      <CardStack>
        <ErrorsCard match={(target) => isBlockTarget(target, block.id)} />
        {general.length > 0 && <Card title="To fix">{general.map((d, i) => <FieldError key={i}>{d.message}</FieldError>)}</Card>}

        {(type.variants.length > 0 || type.integration !== 'core' || settingsOnly.length > 0) && (
          <Card title="Settings">
            <div className="block-fields">
              {type.variants.length > 0 && (
                <FormRow label={type.integration === 'core' ? 'Kind' : 'Operation'} hint={variant?.activation?.text}>
                  <ChoiceField<string> aria-label="Operation" value={variant?.id} choices={operations}
                    onChange={(next) => next && next !== variant?.id && setOperation(next)} />
                </FormRow>
              )}
              {type.integration !== 'core' && (
                <FormRow label="Device" hint={devices.length === 0 ? (deviceChoicesFor(blocks.devices, type).length > 0 ? "No device has a pin ready for this: set the pin's mode in its start commands (Devices) first." : 'No device of the project can do this: add one in Devices.') : undefined}>
                  <ChoiceField<number> aria-label="Device" value={block.device ?? undefined} placeholder="Choose the device" choices={devices.map((d) => ({ value: d.id, label: d.name, description: d.type?.label }))}
                    unavailableLabel={(id) => {
                      const found = blocks.devices.devices.find((d) => d.id === id)
                      return found ? `${found.name} (incompatible)` : 'A removed device'
                    }} onChange={(id) => change((b) => ({ ...b, device: id ?? null }))} />
                  <FieldError>{diagnostics.filter((d) => d.code.startsWith('device')).map((d) => d.message).join(' ')}</FieldError>
                </FormRow>
              )}
              {settingsOnly.map((field) => {
                const wired = wiredField(field.id)
                const emptyMqtt = field.type === 'mqtt_channel' && (blocks.ctx.mqttChannels?.length ?? 0) === 0
                  ? 'Type a topic above to create a channel here (the same as in Project → Wi-Fi & MQTT).'
                  : undefined
                return (
                  <FormRow key={field.id} label={field.alias} note={field.description} hint={wired ? `Read from ${wired} while wired.` : emptyMqtt ?? field.hints.find((h) => h.text)?.text}>
                    <FieldInput field={field} block={block} blocks={blocks} onChange={(v) => setValue(field.id, v)} />
                    <FieldError>{fieldProblem(field.id)}</FieldError>
                  </FormRow>
                )
              })}
            </div>
          </Card>
        )}

        {language && (
          <Card title="Formula">
            <ExpressionEditor key={block.id} language={language} text={String((block.editor as { text?: string } | undefined)?.text ?? '')}
              inputCount={pins.inputs.length} maxInputs={inputGroup?.max ?? pins.inputs.length}
              inputLabel={(pin) => {
                const s = block.inputs[pin]
                return s ? sourceLabel(ctx, s) : undefined
              }}
              onApply={(text, needed) => change((b) => ({ ...withGroupCount(type, b, 'inputs', Math.max(needed, groupCount(type, b, 'inputs')?.count ?? 0)), editor: { text } }))}
              selectedName={chosen ? chosenName : undefined}
              accepts={(data) => data.types.includes(VARIABLE_DRAG_TYPE)}
              onLink={(pin, text, needed, dropped) => {
                const id = dropped?.getData(VARIABLE_DRAG_TYPE)
                const draft = id ? draftForVariable(tree, id) : undefined
                const path = (draft && toPath(draft)) ?? chosen
                if (!path) return
                change((b) => {
                  const grown = withGroupCount(type, b, 'inputs', Math.max(needed, groupCount(type, b, 'inputs')?.count ?? 0))
                  return connect({ ...grown, ...(text !== undefined ? { editor: { text } } : {}) }, { block: b.id, side: 'in', index: pin }, { kind: 'variable', path })
                })
                // The tree's pick is used up, as on the canvas: the next click in the formula edits it.
                if (!dropped) code.select(undefined)
              }}
              sources={sources}
              onLinkSources={(links, text, needed) => change((b) => {
                let next = withGroupCount(type, b, 'inputs', Math.max(needed, groupCount(type, b, 'inputs')?.count ?? 0))
                if (text !== undefined) next = { ...next, editor: { text } }
                for (const link of links) next = connectWithFlow(ctx.catalog, ctx.project.blocks, next, { block: b.id, side: 'in', index: link.pin }, link.source)
                return next
              })} />
          </Card>
        )}

        {type.editor === TEXT_EDITOR && (
          <Card title="Text">
            <TextEditor ctx={ctx} block={block} max={inputGroup?.max ?? 0} picked={chosen}
              onChange={(template) => change((b) => keepFlow(ctx.catalog, ctx.project.blocks, b, withTemplate(b, template)))} />
          </Card>
        )}

        <div ref={pinsRef}>
          <Card title="Pins" actions={(
            <span className="block-group-actions">
              {([['inputs', inputGroup], ['outputs', outputGroup]] as const).map(([side, group]) => group && (
                <span key={side} className="block-group" title={`${group.alias}: ${group.min} to ${group.max}`}>
                  <Button size="icon-sm" aria-label={`One ${group.alias.toLowerCase()} less`} disabled={group.count <= group.min} onClick={() => change((b) => withGroupCount(type, b, side, group.count - 1))}><Minus aria-hidden="true" /></Button>
                  <span>{group.count} {group.alias.toLowerCase()}s</span>
                  <Button size="icon-sm" aria-label={`One ${group.alias.toLowerCase()} more`} disabled={group.count >= group.max} onClick={() => change((b) => withGroupCount(type, b, side, group.count + 1))}><Plus aria-hidden="true" /></Button>
                </span>
              ))}
            </span>
          )}>
            {pins.inputs.length === 0 && pins.outputs.length === 0 && <p className="block-muted">{type.integration !== 'core' && !variant ? 'Choose an operation: it decides the pins.' : 'This block has no pins.'}</p>}
            <div className="block-pins">
              {pins.inputs.filter((p) => showsInput(ctx, block, p)).map((p) => {
                const source = block.inputs[p.index]
                const target: PinTarget = { block: block.id, side: 'in', index: p.index }
                const open = active?.side === 'in' && active.index === p.index
                // A pin reading a pointer output (iterate's Item) chooses where inside the element it reads.
                const message = messageSource(ctx, source)
                const inside = source ? pointerOptions(ctx, source) : undefined
                const setting = fields.find((f) => f.id === standsFor(p.pin)?.id)
                const dropVariable = dropOn(target)
                // The colour dial over red, green and blue: it sets the three while none of them reads a variable.
                const dial = color && setting === color[0] && !color.some((f) => wiredField(f.id)) && (
                  <div className="block-pin has-setting">
                    <span className="block-pin-name" title="Sets red, green and blue together">Colour</span>
                    <span className="block-pin-setting">
                      <ColorField aria-label="Colour" value={colorHex(joinColor(color, (f) => block.values?.[f.id] ?? f.default))} inherited={colorHex(joinColor(color, (f) => f.default))}
                        onChange={(next) => change((b) => ({ ...b, values: { ...b.values, ...splitColor(color, next === undefined ? joinColor(color, (f) => f.default) : colorNumber(next)) } }), `block-color:${block.id}`)} />
                    </span>
                  </div>
                )
                // Unwired, a setting's input is its choice itself; the link button wires a variable instead (the one picked in the tree at once).
                if (setting && !source) {
                  return (
                    <Fragment key={`in${p.index}`}>{dial}
                    <div className={`block-pin has-setting ${open ? 'is-editing' : ''}`}>
                      <span className="block-pin-name" title={setting.description ?? p.pin.description}><TypeLead kind={pinLead(p.pin.value)} title={p.pin.value} />{p.pin.alias}</span>
                      <span className="block-pin-setting" {...dropVariable}>
                        <FieldInput field={setting} block={block} blocks={blocks} onChange={(v) => setValue(setting.id, v)} />
                      </span>
                      <Button size="icon-sm" aria-label={`Read ${p.pin.alias} from a variable`} title={chosen ? `Read it from ${chosenName}` : 'Read it from a variable instead'}
                        aria-expanded={linking?.target.side === 'in' && linking.target.index === p.index}
                        onClick={(event) => {
                          if (chosen) setPin(target, { kind: 'variable', path: chosen })
                          else setLinking(linking?.target.side === 'in' && linking.target.index === p.index ? undefined : { target, anchor: event.currentTarget, title: `Read ${p.pin.alias} from` })
                        }}>
                        <Link2 aria-hidden="true" />
                      </Button>
                      <FieldError>{[fieldProblem(setting.id), pinProblem('in', p.index)].filter(Boolean).join(' ')}</FieldError>
                      {open && pathEditor(target, p.pin.alias, p.pin.value, undefined)}
                    </div>
                    </Fragment>
                  )
                }
                return (
                  <div key={`in${p.index}`} className={`block-pin ${open ? 'is-editing' : ''}`}>
                    <span className="block-pin-name" title={p.pin.description}><TypeLead kind={pinLead(p.pin.value)} title={p.pin.value} />{p.pin.alias}</span>
                    <span className={`block-pin-source ${source ? 'is-wired' : ''} ${missing(p.index) ? 'is-missing' : ''}`} role="button" tabIndex={0}
                      title={`${missing(p.index) ? `${missing(p.index)} ` : ''}${chosen && !source ? `Click to read ${chosenName}` : source ? 'Click to change what it reads' : 'Click to choose a variable'}`}
                      onClick={() => {
                        if (chosen && !source) setPin(target, { kind: 'variable', path: chosen })
                        setActive(target)
                      }}
                      onKeyDown={(event) => { if (event.key === 'Enter') setActive(target) }}
                      {...dropVariable}>
                      {source ? `← ${sourceLabel(ctx, source)}` : chosen ? `← use ${chosenName}` : standsFor(p.pin) ? 'its setting' : missing(p.index) ? 'required' : 'not wired'}
                    </span>
                    {source && <button type="button" className="block-pin-clear" aria-label={`Unwire ${p.pin.alias}`} title="Unwire" onClick={() => { setPin(target, null); if (open) setActive(undefined) }}><X aria-hidden="true" /></button>}
                    <FieldError>{pinProblem('in', p.index)}</FieldError>
                    {open && (message ? (
                      <FormRow label="Field" note="Which field of the message the pin reads, by its name in the JSON: temp, motor.speed, list[0]. Empty: the whole message.">
                        <MessageField key={`${message.block}:${message.pin}`} source={message} label={`Field ${p.pin.alias} reads`} autoFocus
                          onChange={(steps) => steps && setPin(target, withField(message, steps))} />
                      </FormRow>
                    ) : inside ? (
                      <FormRow label="Inside" note="What the pin reads in the element the output points at: the element itself, or a value in it.">
                        <ChoiceField<string> aria-label={`What ${p.pin.alias} reads inside`} value={JSON.stringify(source?.kind === 'output' ? source.steps ?? [] : [])}
                          choices={inside.map((o) => ({ value: JSON.stringify(o.steps), label: o.label }))}
                          onChange={(v) => source?.kind === 'output' && v !== undefined && setPin(target, { ...source, steps: JSON.parse(v) as PathStep[] })} />
                      </FormRow>
                    ) : pathEditor(target, p.pin.alias, p.pin.value, source?.kind === 'variable' ? source.path : undefined))}
                  </div>
                )
              })}
              {pins.outputs.map((p) => {
                const written = block.outputs[p.index]
                const target: PinTarget = { block: block.id, side: 'out', index: p.index }
                const open = active?.side === 'out' && active.index === p.index
                return (
                  <div key={`out${p.index}`} className={`block-pin is-output ${open ? 'is-editing' : ''}`}>
                    <span className={`block-pin-name ${cases ? 'is-case' : ''}`} title={p.pin.description}><TypeLead kind={pinLead(p.pin.value)} title={p.pin.value} />
                      {cases ? <CaseField value={cases[p.index]!} place={p.index} reads={sourceReads(pointersOf(ctx), block.inputs[0])} onChange={(v) => setCase(p.index, v)} /> : p.pin.alias}
                    </span>
                    <span className={`block-pin-target ${written ? 'is-wired' : ''}`} role="button" tabIndex={0}
                      title={chosen && !written ? `Click to write it to ${chosenName}` : 'Click to choose the variable it writes'}
                      onClick={() => {
                        if (chosen && !written) setPin(target, { kind: 'variable', path: chosen })
                        setActive(target)
                      }}
                      onKeyDown={(event) => { if (event.key === 'Enter') setActive(target) }}>
                      <span className="block-pin-arrow">→</span>
                      {written ? <strong>{sourceLabel(ctx, { kind: 'variable', path: written.path })}</strong> : <em>{chosen ? `write to ${chosenName}` : `${blocks.nameOf(block.id)}.${p.pin.alias}`}</em>}
                    </span>
                    {written && <button type="button" className="block-pin-clear" aria-label={`Stop writing ${p.pin.alias} to a variable`} title="Stop writing the variable" onClick={() => { setPin(target, null); if (open) setActive(undefined) }}><X aria-hidden="true" /></button>}
                    <FieldError>{pinProblem('out', p.index)}</FieldError>
                    {open && pathEditor(target, p.pin.alias, p.pin.value, written?.path)}
                  </div>
                )
              })}
            </div>
          </Card>

          {pins.outputs.some((p) => p.pin.value === 'object') && (() => {
            const objPin = pins.outputs.find((p) => p.pin.value === 'object')!
            const dynTree = live.tree(outputKey(block.id, objPin.index))
            const written = block.outputs[objPin.index]
            const refPrefix = written ? `${sourceLabel(ctx, { kind: 'variable', path: written.path })}[0]` : objPin.pin.alias
            return (
              <Card
                title={`Live ${objPin.pin.alias.toLowerCase()}`}
                help="Live dynamic object tree streamed from the board via VM telemetry while Watch Live or Debug is active."
                actions={dynTree ? <Badge size="compact" tone="success" className={`live-value ${dynTree.changed ? 'is-changed' : ''}`}>{liveTreeSummary(dynTree)}</Badge> : undefined}
              >
                {live.mode === undefined
                  ? <p className="block-muted">Start Watch Live (eye) or Debug to inspect incoming dynamic objects here.</p>
                  : !dynTree
                    ? <p className="block-muted">Waiting for an incoming message on this block…</p>
                    : (
                      <div className="block-live-tree">
                        <LiveObjectTree node={dynTree} pathPrefix={refPrefix} />
                      </div>
                    )}
              </Card>
            )
          })()}

          <Card title={`Run when${type.enable?.alias ? ` (${type.enable.alias})` : ''}${block.enables.length === 0 ? ': Always' : ''}`} help={type.enable?.description ?? type.activation.text}
            actions={block.enables.length > 1 ? <SegmentedSwitch label="Conditions combine" value={block.enableMode ?? 'any'} options={[['any', 'Any'], ['all', 'All']] as const} onChange={(mode) => change((b) => ({ ...b, enableMode: mode }))} /> : undefined}>
            <ul className="block-gates">
              {block.enables.map((s, i) => (
                <li key={i}>
                  <span className="block-gate-dot" aria-hidden="true" />
                  <span>{sourceLabel(ctx, s)}</span>
                  <button type="button" aria-label={`Remove the condition ${sourceLabel(ctx, s)}`} title="Remove this condition" onClick={() => change((b) => disconnect(b, { block: b.id, side: 'en', index: i }))}><X aria-hidden="true" /></button>
                </li>
              ))}
            </ul>
            <FieldError>{diagnostics.filter((d) => d.where.pin?.side === 'en').map((d) => d.message).join(' ')}</FieldError>
            {active?.side === 'en'
              ? pathEditor({ block: block.id, side: 'en' }, 'Run when', 'bool', undefined)
              : <Button size="sm" variant="dashed" onClick={() => (chosen ? change((b) => connect(b, { block: b.id, side: 'en' }, { kind: 'variable', path: chosen })) : setActive({ block: block.id, side: 'en' }))}><Plus aria-hidden="true" />{chosen ? `Run while ${chosenName}` : 'A variable'}</Button>}
          </Card>
        </div>

        <Card>
          <FormRow label="On a fault" note="Both report the error. Skip what follows: after a failed call its When done is off, so the blocks that run on it skip that pass.">
            <SegmentedSwitch label="On a fault" value={block.onError ?? 'continue'} options={[['continue', 'Go on'], ['stop', 'Skip what follows']] as const} onChange={(onError) => change((b) => ({ ...b, onError }))} />
          </FormRow>
        </Card>
      </CardStack>
      {linking && (
        <LinkPicker anchor={linking.anchor} title={linking.title} choices={linkChoices} empty="No matching variables."
          onPick={(c) => {
            const draft = draftForVariable(tree, c.key)
            const path = draft && toPath(draft)
            if (path) setPin(linking.target, { kind: 'variable', path })
            setLinking(undefined)
          }}
          onClose={() => setLinking(undefined)} />
      )}
    </div>
  )
}
