import { useEffect, useState } from 'react'
import { ArrowLeftRight, BookOpen, ListChecks, Play, Plus, RotateCcw } from 'lucide-react'
import { bundledEnums, frameRequest, onboardActions, PIN_REF_SIZE } from '@backend'
import { ActionRow, Badge, Button, Card, CardStack, ChoiceField, DeviceTile, EditableField, FormGrid, FormRow, PageShell, PaletteSearch, PanelHeader, RefPill, ScreenNote, TreeSlab, bestMatch, deviceIcon, matchesSearch, useErrorToast } from '@ui/components'
import { JsonLayoutRenderer } from '@ui/framework'
import type { LayoutNode } from '@ui/framework'
import workspaceSpec from '../ui-specs/workspace.json'
import { ErrorsCard } from '../console/ErrorView'
import { useErrors } from '../console/useConsole'
import type { Choice } from '@ui/components'
import type { CatalogEntry, FieldInput, FieldValues } from '@backend'
import type { ProjectAction, Step } from '../project/projectFile'
import { FieldsForm } from './FieldsForm'
import { LiveBadge } from './DevicesExplorer'
import { StepList } from './StepList'
import { boardNameOf } from '../boards/boards'
import { PinLiveCell } from './PinLive'
import { addressProblem, admittedSeverities, defaultsDeviceId, pinModeLabel, pinStartOf, baseConfig, devicePins, shownPins, extraSettingCommands, isBuiltinType, isBusField, isLiveSettingsStep, isPinStart, liveSettingsArgs, liveSettingsChange, liveSettingsOf, PIN_START_COMMANDS, pinHint, pinNotes, pinNumber, startSettings, stepCall, usedBy } from './devices'
import { POLICY } from '../project/references'
import { isInterfaceType } from '../interfaces/interfaces'
import { isElement } from '../library/elements'
import { categoryLabel } from './categories'
import type { DeviceInfo } from './devices'
import type { DevicesState } from './useDevices'
import { ActionCommandAdder } from './DeviceTestPanel'
import './Devices.css'
import { useBusy } from '../useBusy'
import { PresetField } from './PresetField'
import { NEEDS_BOARD } from '../connection/needsBoard'

/** Opens the library's page of a device type, or its shelf. */
type OpenLibrary = (type?: string) => void


/*
 * A device's settings: its config (what CREATE takes). The fields its live settings command writes (`liveSettingsOf`: the DRV8962's
 * topology, current limit, braking) change on the board at once while it is there; on a board device they are kept as that write in
 * its start commands (its config is the firmware's), on a project device in its config too. The board's answer to the read shows
 * while connected.
 */
function SettingsCard({ device, state }: { device: DeviceInfo; state: DevicesState }) {
  const { showError } = useErrorToast()
  const type = device.type
  const context = { devices: state.devices, own: device, board: state.board }
  const live = liveSettingsOf(type)
  const liveIds = new Set((live?.write?.args?.fields ?? []).map((f) => f.id))
  const present = state.isPresent(device.id)
  const [read, setRead] = useState<FieldValues | undefined>()
  useEffect(() => {
    setRead(undefined)
    if (!live || !type || !present) return
    let stopped = false
    state.services.device(device.id, type.id, live.id, undefined, { side: 'read' })
      .then(({ value }) => { if (!stopped && value !== null && typeof value === 'object' && !Array.isArray(value)) setRead(value as FieldValues) })
      .catch(() => undefined)
    return () => { stopped = true }
  }, [live, type, present, device.id, state.services])
  const sendLive = async (args: FieldValues) => {
    if (!live || !type || !present) return
    try {
      await state.services.device(device.id, type.id, live.id, args, { side: 'write' })
    } catch (failure) {
      showError(state.explain(failure))
    }
  }
  if (!type?.config || type.config.fields.length === 0) return <Card title="Settings" subhead="No configuration fields." />
  const liveNote = live && <ScreenNote>{present ? 'Changes apply immediately on the board.' : 'Changes apply immediately when connected.'}{device.system ? ' Stored in start commands.' : ''}</ScreenNote>
  if (device.system) {
    // The bus and the address the board's profile gives the device (its `i2c`) are its values, as the fields show them.
    const boardValues: FieldValues = Object.fromEntries(type.config.fields.flatMap((f): [string, FieldInput][] => {
      const pins = device.uses.filter((u) => u.field === f.id).map((u) => u.pin)
      const fromI2c = f.id === 'i2c_bus' ? device.i2c?.bus : f.id === 'i2c_addr' ? device.i2c?.address : undefined
      const value = fromI2c ?? device.config[f.id] ?? (f.pinRef ? ((f.size ?? PIN_REF_SIZE) / PIN_REF_SIZE === 1 ? pins[0] : pins) : undefined)
      return value === undefined || value === null || (Array.isArray(value) && value.length === 0) ? [] : [[f.id, value as FieldInput]]
    }))
    const savedStart = live ? startSettings(device, live) : undefined
    const values: FieldValues = { ...boardValues, ...read, ...savedStart }
    const change = (next: FieldValues) => {
      if (!live) return
      const args = liveSettingsArgs(live, { ...values, ...next })
      state.setDefaults(device, (steps) => [...steps.filter((s) => !isLiveSettingsStep(s, device, live)), { kind: 'device', device: device.id, contract: type.id, command: live.id, args }], `device-live-settings:${device.id}`)
      void sendLive(args)
    }
    const pinAtStart = () => {
      if (!live) return
      const args = liveSettingsArgs(live, values)
      state.setDefaults(device, (steps) => [...steps.filter((s) => !isLiveSettingsStep(s, device, live)), { kind: 'device', device: device.id, contract: type.id, command: live.id, args }])
    }
    return (
      <Card
        title="Settings"
        actions={live && !savedStart ? <Button size="sm" title="Save current settings to Run at start" onClick={pinAtStart}>Save at start</Button> : undefined}
      >
        {live && <FieldsForm layout={type.config} values={values} context={context} hide={(f) => !liveIds.has(f.id)} onChange={change} />}
        {liveNote}
        {/* The rest only as board.json gives it, locked: the type's default need not be what the board's firmware sets. */}
        <FieldsForm layout={type.config} values={boardValues} context={context} disabled hide={(f) => liveIds.has(f.id) || boardValues[f.id] === undefined} onChange={() => undefined} />
      </Card>
    )
  }
  /** The config changed, by a field, a preset or Defaults: the project's, and at once the board's where it can be. */
  const setConfig = (config: FieldValues, key?: string) => {
    state.updateDevice(device.id, (d) => ({ ...d, config }), key)
    const args = live && liveSettingsChange(live, device.config, config)
    if (args) void sendLive(args)
  }
  return (
    <Card title="Settings" actions={<Button size="sm" onClick={() => setConfig(baseConfig(type, state.board, state.scope))}><RotateCcw aria-hidden="true" />Defaults</Button>}>
      {type.presets && type.presets.length > 0 && (
        <FormRow label="Preset">
          <PresetField presets={type.presets} devices={state.devices} config={device.config} onApply={(values) => setConfig({ ...device.config, ...values })} />
        </FormRow>
      )}
      <FieldsForm layout={type.config} values={device.config} context={context} hide={state.scope === 'board' ? undefined : isBusField} errors={{ i2c_addr: addressProblem(state.devices, device) }} onChange={(config) => setConfig(config, `device-config:${device.id}`)} />
      {liveNote}
    </Card>
  )
}

/** A device-own mirror settings command not in `type.config` (e.g. TPS55289 Protection): live-edited and stored in Run at start. */
function OwnSettingCard({ device, command, state }: { device: DeviceInfo; command: NonNullable<DeviceInfo['type']>['commands'] extends ReadonlyMap<string, infer C> ? C : never; state: DevicesState }) {
  const { showError } = useErrorToast()
  const type = device.type!
  const layout = command.write!.args!
  const context = { devices: state.devices, own: device, board: state.board }
  const present = state.isPresent(device.id)
  const [read, setRead] = useState<FieldValues | undefined>()
  useEffect(() => {
    setRead(undefined)
    if (!present) return
    let stopped = false
    state.services.device(device.id, type.id, command.id, undefined, { side: 'read' })
      .then(({ value }) => { if (!stopped && value !== null && typeof value === 'object' && !Array.isArray(value)) setRead(value as FieldValues) })
      .catch(() => undefined)
    return () => { stopped = true }
  }, [command.id, type.id, present, device.id, state.services])
  const saved = startSettings(device, command)
  const values: FieldValues = { ...read, ...saved }
  const saveStep = (next: FieldValues, send: boolean) => {
    const args = liveSettingsArgs(command, { ...values, ...next })
    state.setDefaults(
      device,
      (steps) => [...steps.filter((s) => !isLiveSettingsStep(s, device, command)), { kind: 'device', device: device.id, contract: type.id, command: command.id, args }],
      send ? `device-own-setting:${device.id}:${command.id}` : undefined,
    )
    if (!send || !present) return
    state.services.device(device.id, type.id, command.id, args, { side: 'write' })
      .catch((failure) => showError(state.explain(failure)))
  }
  const removeStep = () => state.setDefaults(device, (steps) => steps.filter((s) => !isLiveSettingsStep(s, device, command)))
  return (
    <Card
      title={command.label}
      help={command.write?.description ?? command.description}
      actions={saved
        ? <Button size="sm" title="Remove from Run at start" onClick={removeStep}><RotateCcw aria-hidden="true" />Default</Button>
        : <Button size="sm" title="Save current values to Run at start" onClick={() => saveStep(values, false)}>Save at start</Button>}
    >
      <FieldsForm layout={layout} values={values} context={context} onChange={(next) => saveStep(next, true)} />
      <ScreenNote>{present ? 'Changes apply immediately on the board.' : 'Changes apply immediately when connected.'} {saved ? 'Stored in Run at start.' : 'Using board defaults until changed or saved.'}</ScreenNote>
    </Card>
  )
}

/** The error policy a device starts with: its POLICY write in the start commands (`sys_device` starts at LOW, no actions). */
interface Policy { readonly importance: number; readonly actions: readonly number[] }

const isPolicyStep = (step: Step): boolean =>
  step.kind === 'device' && step.contract === POLICY.service && step.command === POLICY.command

function policyOf(device: DeviceInfo): Policy {
  const step = device.defaults.find((s) => isPolicyStep(s))
  const args = step?.kind === 'device' ? (step.args ?? {}) : {}
  const actions = Array.isArray(args.actions) ? (args.actions as readonly number[]) : []
  return { importance: typeof args.importance === 'number' ? args.importance : 1, actions: Array.from({ length: 4 }, (_, i) => actions[i] ?? 0) }
}

/** The policy as the device's start command: the one policy step, replaced by a change. */
const setPolicy = (device: DeviceInfo, state: DevicesState, policy: Policy) =>
  state.setDefaults(device, (steps) => [
    ...steps.filter((s) => !isPolicyStep(s)),
    { kind: 'device', device: device.id, contract: POLICY.service, command: POLICY.command, args: { importance: policy.importance, actions: [...policy.actions] } },
  ])

function PolicyCard({ device, state }: { device: DeviceInfo; state: DevicesState }) {
  const policy = policyOf(device)
  const enums = bundledEnums()
  const importance = (enums.sys_device_importance_e?.members ?? []).map((m): Choice<number> => ({ value: m.value, label: m.alias ?? m.name, ...(m.description ? { description: m.description } : {}) }))
  // The four levels a policy answers: LOW to CRITICAL (NONE marks a context node, not a failure).
  const severities = (enums.err_sev_e?.members ?? []).filter((m) => /^ERR_SEV_(LOW|MEDIUM|HIGH|CRITICAL)$/.test(m.name))
  const admitted = admittedSeverities(policy.importance, severities)
  // What a severity can run: the policy's own responses on this device, the firmware's own actions (suspend all, reset all, ...) and
  // the project's, each under its origin.
  const actions: Choice<number>[] = [
    ...(enums.device_response?.members ?? []).map((m): Choice<number> => ({ value: m.value, label: m.alias ?? m.name, group: 'This device', ...(m.description ? { description: m.description } : {}) })),
    ...onboardActions().map((a): Choice<number> => ({ value: a.id, label: a.alias, group: 'Board' })),
    ...state.project.actions.map((a): Choice<number> => ({ value: a.id, label: a.name, group: 'Project' })),
  ]
  const set = (next: Policy) => setPolicy(device, state, next)
  return (
    <Card title="Error policy">
      <FormRow label="Importance" note="Which errors of this device get a response">
        <ChoiceField<number> aria-label="Importance" value={policy.importance} choices={importance} onChange={(value) => value !== undefined && set({ ...policy, importance: value })} />
      </FormRow>
      <FormGrid>
        {admitted.map((sev) => (
          <FormRow key={sev.value} label={`${sev.alias ?? sev.name} errors run`} note={sev.description}>
            <ChoiceField<number> aria-label={`${sev.alias ?? sev.name} errors run`} value={policy.actions[sev.value - 1] || undefined} choices={actions} emptyLabel="None" placeholder="None"
              onChange={(id) => set({ ...policy, actions: policy.actions.map((a, i) => (i === sev.value - 1 ? (id ?? 0) : a)) })} />
          </FormRow>
        ))}
      </FormGrid>
      {state.scope !== 'board' && state.project.actions.length === 0 && <p className="devices-hint">Add an action of your own in the Actions tab; the board's own are listed above.</p>}
    </Card>
  )
}

function StartCard({ device, state }: { device: DeviceInfo; state: DevicesState }) {
  // A pin's mode and interrupt are set in the pin's panel: the list names the pin, a click opens it.
  const pinSteps = device.defaults.filter((s) => isPinStart(s, device.id))
  const kept = (s: Step) => !isPolicyStep(s) && !isPinStart(s, device.id)
  return (
    <Card title="Run at start" subhead={state.scope === 'board' ? 'What the board runs on its own every time it loads, whatever the project: after this device is created.' : undefined}>
      {pinSteps.map((s, i) => {
        const pin = Number(s.kind === 'device' ? s.args?.pin : 0)
        return (
          <div key={i} className="devices-pin-start">
            <TreeSlab icon={<DeviceTile size="small" tags={device.type?.tags} />} label={`${state.pinName(device.id, pin)} · ${s.kind === 'device' && s.command === PIN_START_COMMANDS.interrupt ? 'Interrupt' : 'Mode'}`}
              onClick={() => state.selectPin(device.id, pin)} />
          </div>
        )
      })}
      <StepList steps={device.defaults.filter(kept)} state={state} showDevice={false}
        onChange={(steps) => state.setDefaults(device, (all) => [...all.filter((s) => !kept(s)), ...steps])} empty="None" />
    </Card>
  )
}

function PinsCard({ device, state }: { device: DeviceInfo; state: DevicesState }) {
  const errors = useErrors()
  if (!devicePins(device)) return null
  // The board profile mode shows a pin's name in its own field: nothing is noted there.
  const notes = state.scope === 'board' ? undefined : pinNotes(state.board, device.id)
  const users = usedBy(state.devices, device.id)
  return (
    <Card title="Pins">
      <div className="devices-pins">
        {shownPins(state.board, state.devices, device).map((pin) => {
          const stepDevice = defaultsDeviceId(device)
          const mode = pinModeLabel(device.defaults, stepDevice, pin)
          const interrupt = pinStartOf(device.defaults, stepDevice, pin).interrupt
          const user = users.filter((u) => u.use.pin.pin === pin)
          const note = notes?.get(pin)
          return (
            // A click on the row opens the pin's settings (mode, interrupt) in the right panel; the references and buttons in it keep their own action.
            <div key={pin} className={`devices-pin ${errors && errors.console.unread(`device:${device.id}/pin:${pin}`) > 0 ? 'has-error' : ''}`.trim()} data-key={`device:${device.id}/pin:${pin}`}
              onClick={(event) => { if (!(event.target as HTMLElement).closest('button, .ref-pill')) state.selectPin(device.id, pin) }}>
              <span className="devices-pin-name" title={pinHint(device, pin)}>{pinNumber(pin)}</span>
              {/* A pin another device uses is named by that use: the reference stands in place of the user's name. */}
              {user.length > 0
                ? (
                  <span className="devices-pin-uses">
                    {user.map((u) => (
                      <RefPill key={`${u.by.id}:${u.use.use}`} compact name={u.by.name} detail={u.use.use} icon={deviceIcon(u.by.type?.tags)} onJump={() => state.select({ kind: 'device', id: u.by.id })} />
                    ))}
                  </span>
                )
                : <EditableField className="devices-pin-alias" value={device.pinAliases.get(pin) ?? ''} placeholder="Name…" maxLength={32} aria-label={`Name of pin ${pinNumber(pin)}`}
                    onChange={(name) => state.setPinAlias(device.id, pin, name)} />}
              <span className="devices-pin-note">
                {/* What the pin is set to at start (its panel sets it): its mode, and whether it has an interrupt. */}
                {mode && <Badge tone="neutral" size="compact" title="Its mode at start (the pin's panel)">{mode}</Badge>}
                {interrupt && <Badge tone="neutral" size="compact" title="An interrupt at start (the pin's panel)">interrupt</Badge>}
                <PinLiveCell device={device} pin={pin} state={state} />
                {note && user.length === 0 && <Badge tone="info" size="compact">{note}</Badge>}
              </span>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

function LinksCard({ device, state }: { device: DeviceInfo; state: DevicesState }) {
  const inActions = state.project.actions.filter((a) => a.steps.some((s) => s.kind === 'device' && s.device === device.id))
  return (
    <Card title="Links">
      <FormRow label="Uses">
        <div className="devices-refs">
          {device.uses.length === 0 && <span className="devices-hint">No pins of other devices.</span>}
          {device.uses.map((u) => {
            const target = state.devices.find((d) => d.id === u.pin.device)
            return <RefPill key={u.use} name={target?.name ?? 'A removed device'} broken={!target} detail={`${state.pinName(u.pin.device, u.pin.pin)} · ${u.use}`} icon={deviceIcon(target?.type?.tags)}
              refKey={`device:${u.pin.device}/pin:${u.pin.pin}`} title={u.description} onJump={target ? () => state.select({ kind: 'device', id: target.id }) : undefined} />
          })}
        </div>
      </FormRow>
      <FormRow label="In actions">
        <div className="devices-refs">
          {inActions.length === 0 && <span className="devices-hint">No action sends it a command.</span>}
          {inActions.map((a) => <RefPill key={a.id} name={a.name} icon={ListChecks} onJump={() => state.select({ kind: 'action', id: a.id })} />)}
        </div>
      </FormRow>
    </Card>
  )
}

function RemoteGhostScreen({ device, state, onOpenRemoteDevice, onOpenBoards }: {
  device: DeviceInfo
  state: DevicesState
  onOpenRemoteDevice?: (boardId: number, remoteDeviceId: number) => boolean
  onOpenBoards?: () => void
}) {
  const boardId = device.board!
  const remoteId = device.remoteId ?? device.id
  const boardName = boardNameOf(state.view!, boardId) ?? `Board ${boardId}`
  return (
    <>
      <PanelHeader icon={<DeviceTile tags={device.type?.tags} />}
        title={<EditableField className="devices-title" value={device.name} maxLength={48} aria-label="Device name" onChange={(name) => state.updateDevice(device.id, (d) => ({ ...d, name }), `device-name:${device.id}`)} />}>
        <Badge tone="neutral" title={`Remote alias of device ${remoteId} on ${boardName}`}>Remote · {boardName}</Badge>
        <LiveBadge device={device} live={state.live.get(device.id)} connected={state.connected} />
      </PanelHeader>
      <JsonLayoutRenderer
        nodes={workspaceSpec.screens.deviceRemote as unknown as readonly LayoutNode[]}
        slots={{
          errors: () => <ErrorsCard about={`device:${device.id}`} />,
          'remote-alias': () => (
            <Card title="Remote alias" subhead={`Lives on ${boardName} (device ${remoteId}). Its settings, pin modes and start commands are edited on that board.`}>
              <ActionRow inline>
                {onOpenRemoteDevice && (
                  <Button size="sm" onClick={() => { if (!onOpenRemoteDevice(boardId, remoteId)) onOpenBoards?.() }}>
                    <ArrowLeftRight aria-hidden="true" />Edit on {boardName}
                  </Button>
                )}
                {onOpenBoards && <Button size="sm" onClick={onOpenBoards}>Open Boards</Button>}
              </ActionRow>
            </Card>
          ),
          policy: () => <PolicyCard device={device} state={state} />,
          links: () => <LinksCard device={device} state={state} />,
        }}
      />
    </>
  )
}

function DeviceScreen({ device, state, onOpenLibrary }: { device: DeviceInfo; state: DevicesState; onOpenLibrary: OpenLibrary }) {
  return (
    <>
      <PanelHeader icon={<DeviceTile tags={device.type?.tags} />}
        title={<EditableField className="devices-title" value={device.name} maxLength={48} aria-label="Device name" tag={device.type?.label ?? 'No descriptor'}
          {...(device.system ? { disabled: true, iconTitle: "The board's own device: its name is fixed" } : {})}
          onChange={(name) => state.updateDevice(device.id, (d) => ({ ...d, name }), `device-name:${device.id}`)} />}>
        <LiveBadge device={device} live={state.live.get(device.id)} connected={state.connected} />
        {device.type && isElement(device.type) && <Button size="icon" aria-label="Its page in the library" title="Its page in the library" onClick={() => onOpenLibrary(device.type!.id)}><BookOpen aria-hidden="true" /></Button>}
      </PanelHeader>
      {device.description && <ScreenNote>{device.description}</ScreenNote>}
      <JsonLayoutRenderer
        nodes={workspaceSpec.screens.device as unknown as readonly LayoutNode[]}
        slots={{
          errors: () => <ErrorsCard about={`device:${device.id}`} />,
          settings: () => <SettingsCard device={device} state={state} />,
          'extra-settings': () => <>{extraSettingCommands(device.type).map((cmd) => <OwnSettingCard key={cmd.id} device={device} command={cmd} state={state} />)}</>,
          policy: () => <PolicyCard device={device} state={state} />,
          pins: () => <PinsCard device={device} state={state} />,
          start: () => <StartCard device={device} state={state} />,
          links: () => <LinksCard device={device} state={state} />,
        }}
      />
    </>
  )
}

/** Sends a step (a write) live: a device's to where the device is, its policy and a raw frame to this board. */
const sendStep = async ({ services, catalog }: DevicesState, step: Step, label: string): Promise<void> => {
  if (step.kind === 'frame') await services.link.request(frameRequest(Uint8Array.from(step.bytes)), { label })
  else if (step.contract === POLICY.service) await services.send(stepCall(catalog, step), { label })
  else await services.device(step.device, step.contract, step.command, step.args, { side: 'write', label })
}

function ActionScreen({ action, state }: { action: ProjectAction; state: DevicesState }) {
  const { busy, run } = useBusy(state.explain)
  const runNow = () => run(async () => {
    for (const step of action.steps) await sendStep(state, step, `action ${action.name}`)
  })
  return (
    <>
      <PanelHeader
        title={<EditableField className="devices-title" value={action.name} maxLength={48} aria-label="Action name" onChange={(name) => state.updateAction(action.id, (a) => ({ ...a, name }), `action-name:${action.id}`)} />}>
        <Button size="sm" variant="primary" disabled={!state.connected || busy || action.steps.length === 0} title={state.connected ? 'Send these commands to the board now, in order' : NEEDS_BOARD} onClick={() => void runNow()}>
          <Play aria-hidden="true" />Run now
        </Button>
      </PanelHeader>
      <CardStack>
        <Card title="Commands">
          <StepList steps={action.steps} state={state} onChange={(steps) => state.updateAction(action.id, (a) => ({ ...a, steps }))} empty="None" />
        </Card>
        <Card title="Add command" help="A command of a device, added to this action: no board needed.">
          <ActionCommandAdder key={action.id} actionId={action.id} state={state} />
        </Card>
      </CardStack>
    </>
  )
}

/** Every type that can be installed, as a tile, by category; a tile adds the device and opens it. The controllers are turned on in Interfaces. */
function AddScreen({ state, onOpenLibrary }: { state: DevicesState; onOpenLibrary: OpenLibrary }) {
  const [query, setQuery] = useState('')
  const q = query.trim()
  const platform = state.board.platform
  const all = [...state.catalog.devices.values()]
    .filter((t) => !isBuiltinType(t) && (state.scope === 'board' || (!isInterfaceType(t) && !t.contracts.includes('DISPLAY'))) && (!t.platform || !platform || t.platform === platform))
    .filter((t) => !q || matchesSearch(t.label, q) || (t.category !== undefined && (matchesSearch(t.category, q) || matchesSearch(categoryLabel(t.category), q))) || (t.description !== undefined && matchesSearch(t.description, q)) || t.tags.some((tag) => matchesSearch(tag, q)))
    .sort((a, b) => a.label.localeCompare(b.label))
  const groups = new Map<string, CatalogEntry[]>()
  for (const t of all) {
    const group = t.category ?? (t.tags[0] ?? 'other')
    groups.set(group, [...(groups.get(group) ?? []), t])
  }
  return (
    <>
      <PanelHeader icon={<DeviceTile icon={Plus} />} title="Add device">
        <Button onClick={() => onOpenLibrary()}><BookOpen aria-hidden="true" />Library</Button>
      </PanelHeader>
      <PaletteSearch value={query} onChange={setQuery} placeholder="Filter device types…" label="Filter device types"
        onEnter={() => { if (state.locked) return; const hit = bestMatch(all, (t) => [t.label, ...(t.category ? [categoryLabel(t.category)] : [])], q); if (hit) state.addDevice(hit) }} />
      <CardStack>
        {state.locked && <ScreenNote>The profile is locked: unlock it on its page to add a device.</ScreenNote>}
        {groups.size === 0 && <ScreenNote>No matching device types.</ScreenNote>}
        {[...groups].sort(([a], [b]) => categoryLabel(a).localeCompare(categoryLabel(b))).map(([group, types]) => (
          <Card key={group} title={categoryLabel(group)}>
            <div className="devices-types">
              {types.map((t) => (
                <Button key={t.id} className="devices-type" title={t.description} data-key={`type:${t.id}`} disabled={state.locked} onClick={() => state.addDevice(t)}>
                  <DeviceTile tags={t.tags} />
                  <span className="devices-type-label">{t.label}</span>
                  {t.description && <span className="devices-type-note">{t.description}</span>}
                </Button>
              ))}
            </div>
          </Card>
        ))}
      </CardStack>
    </>
  )
}

/** The Devices view's details screen: the selected device or action. */
export function DevicesScreen({ state, onOpenLibrary, onOpenRemoteDevice, onOpenBoards }: {
  state: DevicesState
  onOpenLibrary: OpenLibrary
  onOpenRemoteDevice?: (boardId: number, remoteDeviceId: number) => boolean
  onOpenBoards?: () => void
}) {
  const selection = state.selection
  const device = selection?.kind === 'device' ? state.devices.find((d) => d.id === selection.id) : undefined
  const action = selection?.kind === 'action' ? state.project.actions.find((a) => a.id === selection.id) : undefined
  return (
    // A click in the centre outside a pin (its row, or its Run at start line) leaves the pin: the right panel is the device's again.
    <PageShell className="devices-screen" onClick={(event) => { if (state.pinSelection && !(event.target as HTMLElement).closest('.devices-pin, .devices-pin-start')) state.clearPin() }}>
      {selection?.kind === 'add'
        ? <AddScreen state={state} onOpenLibrary={onOpenLibrary} />
        : device && device.board !== undefined
        ? <RemoteGhostScreen device={device} state={state} onOpenRemoteDevice={onOpenRemoteDevice} onOpenBoards={onOpenBoards} />
        : device
        ? <DeviceScreen device={device} state={state} onOpenLibrary={onOpenLibrary} />
        : action
          ? <ActionScreen action={action} state={state} />
          : (
            <div className="view-placeholder">
              <h2>Devices</h2>
              <p>{state.scope === 'board' ? "Select a device of the board's profile on the left, or add one." : 'Select a device or action on the left, or add a new one.'}</p>
            </div>
          )}
    </PageShell>
  )
}
