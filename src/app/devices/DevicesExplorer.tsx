import { Fragment, useEffect, useState } from 'react'
import { ListChecks, Monitor, Plug } from 'lucide-react'
import { DEVICE_AWAY } from '@backend'
import { Badge, Button, DeviceTile, PaletteSearch, PaletteSectionHeader, SegmentedSwitch, TreeAction, TreeSlab, matchesSearch } from '@ui/components'
import { usePersistedChoice } from '@ui/hooks/useStorage'
import { boardDeviceId, isBuiltinType } from './devices'
import type { DeviceInfo } from './devices'
import type { LiveDevice } from './liveDevices'
import type { DevicesState } from './useDevices'
import { boardNameOf, isKnownRemoteDevice, remoteBoardGroups, remoteDeviceLabel } from '../boards/boards'
import { useErrors } from '../console/useConsole'
import { controllerKindOf, isInterfaceType } from '../interfaces/interfaces'
import type { ControllerKind } from '../interfaces/interfaces'

/**
 * What its board says of a device, as a badge: on the board, suspended, of another type, not there; or its board not
 * reached.
 */
export function LiveBadge({ device, live, connected }: { device: DeviceInfo; live: LiveDevice | undefined; connected: boolean }) {
  if (!connected || !live) return null
  if (live.state === 'away') return <Badge tone="neutral" title={DEVICE_AWAY}>not available</Badge>
  if (live.state === 'missing') return <Badge tone={device.system ? 'danger' : 'neutral'} title={device.board === undefined ? 'The board has no device with this ID' : 'Its board has no such device: write the project to that board'}>not installed</Badge>
  if (device.type?.typeId !== undefined && live.typeId !== device.type.typeId) return <Badge tone="danger" title="The board has a device of another type under this ID">other type</Badge>
  if (live.suspended) return <Badge tone="warning" title="Suspended: its outputs are safe and it refuses writes until resumed">suspended</Badge>
  // A board device is on the board by definition: only a state that differs from that is shown.
  if (device.system) return null
  return <Badge tone="success" title="On the board">on board</Badge>
}

function DeviceRow({ device, state, onOpenRemoteDevice, idClash = false, sectionBoardName }: { device: DeviceInfo; state: DevicesState; onOpenRemoteDevice?: (boardId: number, remoteDeviceId: number) => boolean; idClash?: boolean; sectionBoardName?: string }) {
  const selected = state.selection?.kind === 'device' && state.selection.id === device.id
  // The board's errors about the device or a pin of it, not read yet: the row is red and counts them.
  const unread = useErrors()?.console.unread(`device:${device.id}`) ?? 0
  const isRemote = device.board !== undefined
  const boardName = isRemote ? (sectionBoardName ?? boardNameOf(state.view!, device.board) ?? `Board ${device.board}`) : undefined
  const label = isRemote && sectionBoardName ? remoteDeviceLabel(device.name, sectionBoardName) : device.name
  const live = state.live.get(device.id)
  const canRemove = !state.locked && !device.system && (isRemote ? !isKnownRemoteDevice(state.view!, device) : !isBuiltinType(device.type))
  return (
    <TreeSlab
      twoRow
      className={isRemote ? 'devices-remote-ghost' : undefined}
      isReference={isRemote}
      icon={<DeviceTile size="small" tags={device.type?.tags} />}
      label={label}
      title={idClash ? `${device.name} · ID #${device.id} conflicts with a board device — remove this project duplicate` : isRemote ? `${device.name} · device of ${boardName} (click to open it there)` : `${device.name} · ${device.type?.label ?? 'unknown type'}`}
      selected={selected}
      refKey={`device:${device.id}`}
      isError={unread > 0 || idClash}
      badges={isRemote
        ? <>{!sectionBoardName && <Badge tone="neutral" size="compact" title={`Lives on ${boardName}`}>on {boardName}</Badge>}<LiveBadge device={device} live={live} connected={state.connected} />{unread > 0 && <Badge tone="danger" size="compact" title={`${unread} errors not read (Console)`}>{unread}</Badge>}</>
        : <>{idClash && <Badge tone="danger" size="compact" title={`ID #${device.id} is already used by the board profile`}>ID #{device.id} clash</Badge>}<LiveBadge device={device} live={live} connected={state.connected} />{unread > 0 && <Badge tone="danger" size="compact" title={`${unread} errors not read (Console)`}>{unread}</Badge>}</>}
      actions={canRemove ? <TreeAction label={`Remove ${device.name}`} onClick={() => state.removeDevice(device.id)} /> : undefined}
      onClick={() => {
        if (isRemote && onOpenRemoteDevice?.(device.board!, boardDeviceId(device))) return
        state.select({ kind: 'device', id: device.id })
      }}
    />
  )
}

/** Whose a controller or display is: the board's (its profile's), or the project's. */
const OwnerBadge = ({ device, state }: { device: DeviceInfo; state: DevicesState }) => (
  <Badge tone="neutral" size="compact">{device.system || state.scope === 'board' ? 'Board' : 'Project'}</Badge>
)

/** A UART, I2C or SPI controller in a device list: only shown, it is set on its Interfaces tab (a click opens it). */
function InterfaceRow({ device, state, onOpen, selected, duplicate = false }: { device: DeviceInfo; state: DevicesState; onOpen?: (kind: ControllerKind, id: number) => void; selected: boolean; duplicate?: boolean }) {
  const kind = controllerKindOf(device.type)
  const canRemove = !device.system && !state.locked
  return (
    <TreeSlab icon={<DeviceTile size="small" icon={Plug} />} label={device.name} selected={selected}
      title={duplicate ? `${device.name} (project duplicate): remove or configure in Interfaces` : `${device.name}: set it in Project, Interfaces`}
      isError={duplicate}
      badges={<>{duplicate && <Badge tone="danger" size="compact">Duplicate</Badge>}<OwnerBadge device={device} state={state} /></>}
      actions={canRemove ? <TreeAction label={`Remove ${device.name}`} onClick={() => state.removeDevice(device.id)} /> : undefined}
      onClick={() => kind && onOpen?.(kind, device.id)} />
  )
}

/** A DISPLAY device in the Devices explorer: managed on the dedicated Project → Display tab (a click opens it). */
function DisplayRow({ device, state, onOpen, selected }: { device: DeviceInfo; state: DevicesState; onOpen?: (id: number) => void; selected: boolean }) {
  const unread = useErrors()?.console.unread(`device:${device.id}`) ?? 0
  const live = state.live.get(device.id)
  const canRemove = !device.system && !state.locked
  return (
    <TreeSlab
      twoRow
      icon={<DeviceTile size="small" icon={Monitor} />}
      label={device.name}
      selected={selected}
      title={`${device.name}: manage panel and LVGL in Project, Display`}
      refKey={`device:${device.id}`}
      isError={unread > 0}
      badges={<><LiveBadge device={device} live={live} connected={state.connected} /><OwnerBadge device={device} state={state} />{unread > 0 && <Badge tone="danger" size="compact" title={`${unread} errors not read (Console)`}>{unread}</Badge>}</>}
      actions={canRemove ? <TreeAction label={`Remove ${device.name}`} onClick={() => state.removeDevice(device.id)} /> : undefined}
      onClick={() => onOpen?.(device.id)}
    />
  )
}

/**
 * The left panel of the Devices view: the devices (the board's own and the project's, with what the board answers about each)
 * and Add, the UART, I2C, SPI controllers and Display panels apart (managed on their Project tabs); or the actions and Add.
 */
export function DevicesExplorer({ state, openedId, onOpenRemoteDevice, onOpenInterface, onOpenDisplay }: {
  state: DevicesState
  onOpenRemoteDevice?: (boardId: number, remoteDeviceId: number) => boolean
  /** The controller or display whose page (on its Project tab) is in the centre. */
  openedId?: number
  /** Opens the Interfaces tab of a controller's kind. */
  onOpenInterface?: (kind: ControllerKind, id: number) => void
  /** Opens the Project → Display tab. */
  onOpenDisplay?: (id: number) => void
}) {
  const [tab, setTab] = usePersistedChoice('runit.devices.tab', ['devices', 'actions'] as const, 'devices')
  const [open, setOpen] = useState({ board: state.scope === 'board', project: true, display: true, interfaces: true })
  const [openBoards, setOpenBoards] = useState<Readonly<Record<number, boolean>>>({})
  const [query, setQuery] = useState('')
  const q = query.trim()
  const matches = (d: DeviceInfo) => !q || matchesSearch(d.name, q) || (d.type?.label !== undefined && matchesSearch(d.type.label, q))
  const isInterface = (d: DeviceInfo) => isInterfaceType(d.type)
  const isDisplay = (d: DeviceInfo) => Boolean(d.type?.contracts?.includes('DISPLAY'))
  const displays = state.devices.filter((d) => d.board === undefined && isDisplay(d) && matches(d))
  const interfaces = state.devices.filter((d) => d.board === undefined && isInterface(d) && matches(d))
  const listed = state.devices.filter((d) => d.board === undefined && !isInterface(d) && !isDisplay(d) && matches(d))
  const system = listed.filter((d) => d.system)
  const own = listed.filter((d) => !d.system)
  const remoteAll = state.devices.filter((d) => !d.system && d.board !== undefined)
  const remoteGroups = (state.view ? remoteBoardGroups(state.view, remoteAll) : []).flatMap((group) => {
    if (!q || matchesSearch(group.name, q)) return [group]
    const matched = group.devices.filter(matches)
    return matched.length > 0 ? [{ ...group, devices: matched }] : []
  })
  const systemIds = new Set(state.devices.filter((d) => d.system).map((d) => d.id))
  const systemPorts = new Set(state.devices.filter((d) => d.system && isInterface(d)).map((d) => {
    const kind = controllerKindOf(d.type)
    const pf = d.type?.controller?.portField
    return kind && pf ? `${kind}:${String(d.config[pf])}` : ''
  }).filter(Boolean))
  const isDuplicateInterface = (d: DeviceInfo): boolean => {
    if (d.system) return false
    if (systemIds.has(d.id)) return true
    const kind = controllerKindOf(d.type)
    const pf = d.type?.controller?.portField
    return Boolean(kind && pf && systemPorts.has(`${kind}:${String(d.config[pf])}`))
  }
  const displayList = displays.length > 0 && (
    <>
      <PaletteSectionHeader label="Display" count={displays.length} open={q ? true : open.display} onToggle={() => setOpen((o) => ({ ...o, display: !o.display }))} />
      {(q || open.display) && displays.map((d) => <DisplayRow key={`${d.system ? 'b' : 'p'}:${d.id}`} device={d} state={state} selected={d.id === openedId} {...(onOpenDisplay ? { onOpen: onOpenDisplay } : {})} />)}
    </>
  )
  const interfaceList = interfaces.length > 0 && (
    <>
      <PaletteSectionHeader label="Interfaces" count={interfaces.length} open={q ? true : open.interfaces} onToggle={() => setOpen((o) => ({ ...o, interfaces: !o.interfaces }))} />
      {(q || open.interfaces) && interfaces.map((d) => <InterfaceRow key={`${d.system ? 'b' : 'p'}:${d.id}`} device={d} state={state} selected={d.id === openedId} duplicate={isDuplicateInterface(d)} {...(onOpenInterface ? { onOpen: onOpenInterface } : {})} />)}
    </>
  )
  const actions = state.selection?.kind === 'action' ? state.selection.id : undefined
  // What is selected is shown in its list: an action chosen elsewhere (Add to action, a pill) switches to the actions.
  const kind = state.selection?.kind
  useEffect(() => {
    if (kind) setTab(kind === 'action' ? 'actions' : 'devices')
  }, [kind, actions])

  // The board profile mode (App.tsx): the profile's devices alone, the board's own, no actions; its controllers and displays
  // apart, as in Devices: a click opens their tab, where the profile's are edited as the board's. The profile as a file is the
  // Project view's landing page in this mode.
  if (state.scope === 'board') {
    return (
      <div className="devices-explorer">
        <PaletteSearch value={query} onChange={setQuery} placeholder="Filter devices…" label="Filter onboard devices" />
        <PaletteSectionHeader label="Devices" count={listed.length} open={q ? true : open.board} onToggle={() => setOpen((o) => ({ ...o, board: !o.board }))} />
        {(q || open.board) && listed.map((d) => <DeviceRow key={d.id} device={d} state={state} />)}
        {displayList}
        {interfaceList}
        <Button variant="dashed" block disabled={state.locked} title={state.locked ? 'The profile is locked: unlock it on its page to add a device' : undefined} onClick={() => state.select({ kind: 'add' })}>Add device</Button>
      </div>
    )
  }

  return (
    <div className="devices-explorer">
      <SegmentedSwitch label="Devices or actions" value={tab} options={[['devices', 'Devices'], ['actions', 'Actions']]} onChange={(next) => { if (next !== tab) state.select(undefined); setTab(next) }} />
      {tab === 'devices'
        ? (
          <>
            <PaletteSearch value={query} onChange={setQuery} placeholder="Filter devices…" label="Filter devices" />
            <PaletteSectionHeader label="Board" count={system.length} open={q ? true : open.board} onToggle={() => setOpen((o) => ({ ...o, board: !o.board }))} />
            {(q || open.board) && system.map((d) => <DeviceRow key={`b:${d.id}`} device={d} state={state} />)}
            <PaletteSectionHeader label="Project" count={own.length} open={q ? true : open.project} onToggle={() => setOpen((o) => ({ ...o, project: !o.project }))} />
            {(q || open.project) && own.map((d) => <DeviceRow key={`p:${d.id}`} device={d} state={state} idClash={systemIds.has(d.id)} />)}
            {remoteGroups.map((group) => {
              const isOpen = q ? true : (openBoards[group.id] ?? true)
              return (
                <Fragment key={`board:${group.id}`}>
                  <PaletteSectionHeader label={group.name} count={group.devices.length} open={isOpen}
                    onToggle={() => setOpenBoards((o) => ({ ...o, [group.id]: !(o[group.id] ?? true) }))} />
                  {isOpen && group.devices.map((d) => (
                    <DeviceRow key={`p:${d.id}`} device={d} state={state} sectionBoardName={group.name} idClash={systemIds.has(d.id)} onOpenRemoteDevice={onOpenRemoteDevice} />
                  ))}
                </Fragment>
              )
            })}
            {displayList}
            {interfaceList}
            <Button variant="dashed" block onClick={() => state.select({ kind: 'add' })}>Add device</Button>
          </>
        )
        : (
          <>
            {state.project.actions.map((a) => (
              <TreeSlab key={a.id} icon={<DeviceTile size="small" icon={ListChecks} />} label={a.name} selected={actions === a.id}
                actions={<TreeAction label={`Delete ${a.name}`} onClick={() => state.removeAction(a.id)} />}
                onClick={() => state.select({ kind: 'action', id: a.id })} />
            ))}
            <Button variant="dashed" block onClick={() => state.select({ kind: 'action', id: state.addAction() })}>Add action</Button>
          </>
        )}
    </div>
  )
}
