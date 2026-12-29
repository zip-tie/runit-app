import { useMemo, useRef, useState } from 'react'
import { concretePins, newBlock, variantOf } from '@engine'
import type { BlockInstance, BlockType, Catalog, Diagnostic, Engine, FieldValue, ObjectPath } from '@engine'
import { onboardActionIds, onboardActions } from '@backend'
import type { DeviceLack, ServiceCatalog } from '@backend'
import { changesPin, channelLabel, commandLack, deviceChannels, devicePins, deviceRaises, forConfig, mayOffer, pinChoiceLabel, pinHint, pinIoEvents, pinList, pinReady, pinStateOf, pinUsers } from '../devices/devices'
import type { DeviceInfo } from '../devices/devices'
import type { LiveDevice } from '../devices/liveDevices'
import type { DevicesState } from '../devices/useDevices'
import type { BoardPart, BoardView } from '../project/projectFile'
import { mentions } from '../project/references'
import { bindingProblems, programScreens } from '../screens/screenBindings'
import { EMPTY_SCREENS, isWidget, screenOf, screensOf } from '../screens/screens'
import { channelsOf, FIRST_WAY_PROVIDER, MAX_WAY_PROVIDER, messageChannels, newGattChannel, ownGattService, servicesOf } from '../settings/gatt'
import { findMqttChannelsByTopic, mqttChannelLabel, withMqttTopic } from '../settings/mqttChannels'
import type { BoardProject } from '../project/useProject'
import { blockName, copyBlocks, disconnect, markStands, newBlockId, removeBlocks, withStartFormula } from './blocks'
import type { BlockContext, Mark } from './blocks'
import type { UsedIds } from './usedIds'
import { blockExtent, blockShape, chipFor, newChipId, positionOf, withoutBlocks } from './canvas/layout'
import { DEFAULT_VIEWPORT, extentRect, freeSpot, GRID, screenToCanvas, snapPoint } from '@ui/canvas/geometry'
import type { Point } from '@ui/canvas/geometry'
import { useKeptView } from '@ui/canvas/usePanZoom'
import type { CanvasLayout } from './canvas/layout'

/** What a palette entry places: a block type, and for a device block its variant (`io#set_level`). */
export interface Placement {
  readonly type: string
  readonly variant?: string
}

export const encodePlacement = (p: Placement): string => (p.variant ? `${p.type}#${p.variant}` : p.type)
export const decodePlacement = (text: string): Placement => {
  const [type = '', variant] = text.split('#')
  return variant ? { type, variant } : { type }
}

/**
 * The pins a pin setting of a device block may take on `device`, as the device's test panel offers them for the same command: not a pin
 * the board keeps for itself, not one another device manages when the command changes the pin, and only a pin in the state the command
 * wants (`pin_state`) when the project starts, so the board does not refuse it. A block that runs no known command is offered every pin.
 */
export const blockPinChoices = (state: Pick<DevicesState, 'catalog' | 'board' | 'devices'>, type: BlockType, variant: string | undefined, field: string, device: DeviceInfo): number[] => {
  const operation = variantOf(type, variant)?.operation
  const command = operation && (operation.source === 'contract' ? state.catalog.contracts.get(operation.of) : device.type)?.commands.get(operation.command)
  const side = operation && state.catalog.sideOfDir(operation.dir)
  const wants = side && command?.[side]?.args?.fields.find((f) => f.id === field)?.pinState
  const ownerBoard = device.remoteBoard ?? state.board
  const users = pinUsers(state.devices, device)
  return pinList(devicePins(device))
    .filter((pin) => mayOffer(state.board, device, pin))
    .filter((pin) => !command || !side || !changesPin(side) || !users.some((u) => u.use.pin.pin === pin))
    .filter((pin) => pinReady(pinStateOf(device, ownerBoard, pin, !device.type?.pins?.fixedModes), wants))
}

/** Whether device `d` implements the contract or matches the device type required by block `type`. */
const deviceFitsBlock = (d: DeviceInfo, type: BlockType): boolean =>
  type.device?.contract
    ? !!d.type?.contracts.includes(type.device.contract)
    : type.device?.deviceType
      ? d.type?.id === type.device.deviceType
      : false

/** Why device `d` does not run the operation of the block's variant (`lacks` of its descriptor); undefined when it does, or there is none. */
const operationLack = (services: ServiceCatalog, d: DeviceInfo, type: BlockType, variant: string | undefined): DeviceLack | undefined => {
  const operation = variantOf(type, variant)?.operation
  const side = operation && services.sideOfDir(operation.dir)
  return operation && side && commandLack(d, operation.of, operation.command, side)
}

/** Whether device `d` runs the operation of the block's variant. */
export const runsOperation = (services: ServiceCatalog, d: DeviceInfo, type: BlockType, variant: string | undefined): boolean => operationLack(services, d, type, variant) === undefined

/** Whether at least one device in the project can work with the block: with this variant, or with any of its variants. */
export const hasMatchingDevice = (state: Pick<DevicesState, 'catalog' | 'devices'>, type: BlockType, variant?: string): boolean => {
  if (type.integration === 'core') return true
  const variants = variant !== undefined || type.variants.length === 0 ? [variant] : type.variants.map((v) => v.id)
  return state.devices.some((d) => deviceFitsBlock(d, type) && variants.some((v) => runsOperation(state.catalog, d, type, v)))
}

/** The devices a device block can work on: those that implement its contract, or are of its device type, run its operation, and have a pin it may take when it takes one. */
export const deviceChoicesFor = (state: Pick<DevicesState, 'catalog' | 'board' | 'devices'>, type: BlockType, variant?: string) => {
  const pinField = variantOf(type, variant)?.fields.find((f) => f.type === 'pin' && !f.deviceField)
  return state.devices
    .filter((d) => deviceFitsBlock(d, type) && runsOperation(state.catalog, d, type, variant))
    .filter((d) => !pinField || blockPinChoices(state, type, variant, pinField.id, d).length > 0)
}

/** What a program works with beside its variables and blocks: what the board's part holds, and the screens of the project's boards. */
export type ProgramPlace = Pick<BoardView, 'id' | 'program' | 'actions' | 'screens' | 'settings' | 'boards'>

/** The kinds of things of the project a block names by a field, and what its mistake says when that one is gone. */
const GONE = {
  action: { code: 'action-unknown', message: 'The action it runs is not in the project any more. Choose another one.' },
  screen: { code: 'screen-unknown', message: 'The screen it shows is not in the project any more. Choose another one.' },
  screen_element: { code: 'screen-element-unknown', message: 'The element it shows or hides is not on a screen of the project any more. Choose another one.' },
  mqtt_channel: { code: 'mqtt-channel-unknown', message: 'This MQTT channel is not in the project. Add one in Project → Wi-Fi & MQTT or choose an existing channel.' },
  ble_channel: { code: 'ble-channel-unknown', message: 'This Bluetooth channel is not in the project, or its Framing is on. Choose another one, or add one in Project → Bluetooth.' },
} as const

const isGoneKind = (type: string): type is keyof typeof GONE => type in GONE

/**
 * What the compiler cannot tell of a program: whether what it names of the project is there. Every device of a block exists in
 * `devices`, matches the block's contract/type, runs its operation, and (when live board info is available) is installed on the board with the
 * expected type; every action, screen, element of a screen, MQTT and Bluetooth channel is in the project; the screens show values it has (`bindingProblems`).
 */
export const projectDiagnostics = (
  catalog: Catalog,
  place: ProgramPlace,
  { catalog: services, devices }: Pick<DevicesState, 'catalog' | 'devices'>,
  live?: ReadonlyMap<number, LiveDevice>,
): Diagnostic[] => {
  const { program } = place
  const byId = new Map(devices.map((d) => [d.id, d]))
  const known: Readonly<Record<keyof typeof GONE, ReadonlySet<number>>> = {
    action: new Set([...onboardActionIds(), ...place.actions.map((a) => a.id)]),
    screen: new Set(screensOf(place.screens ?? EMPTY_SCREENS).map((s) => s.id)),
    screen_element: new Set((place.screens ?? EMPTY_SCREENS).objects.filter(isWidget).map((o) => o.id)),
    mqtt_channel: new Set((place.settings.mqttChannels ?? []).map((c) => c.provider)),
    ble_channel: new Set(messageChannels(place.settings.gatt ?? []).map((c) => c.provider)),
  }
  const hasLive = !!live && live.size > 0
  const diagnostics: Diagnostic[] = bindingProblems(programScreens(place), program, catalog)
    .map((message) => ({ severity: 'error', code: 'screen-value', message, where: { kind: 'program' } }))
  for (const block of program.blocks) {
    const type = catalog.get(block.type)
    if (!type) continue
    /** A wired value wins over the field's own. */
    const wired = new Set(concretePins(type, block).inputs.flatMap(({ pin, index }) => (pin.overrides !== undefined && block.inputs[index] ? [pin.overrides] : [])))
    const variant = variantOf(type, block.variant)
    if (type.integration !== 'core' && typeof block.device === 'number') {
      const info = byId.get(block.device)
      if (!info) {
        diagnostics.push({
          severity: 'error',
          code: 'device-unknown',
          message: 'Its device is not in the project any more. Choose another one.',
          where: { kind: 'block', id: block.id },
        })
      } else if (!deviceFitsBlock(info, type)) {
        diagnostics.push({
          severity: 'error',
          code: 'device-incompatible',
          message: `'${info.name}' (${info.type?.label ?? 'unknown type'}) cannot run '${type.alias}'. Choose a compatible device.`,
          where: { kind: 'block', id: block.id },
        })
      } else if (!runsOperation(services, info, type, block.variant)) {
        diagnostics.push({
          severity: 'error',
          code: 'device-incompatible',
          message: `'${info.name}' cannot do '${variant?.alias ?? type.alias}'${operationLack(services, info, type, block.variant)?.unwired ? ': the pins it needs for that are not wired' : ''}. Choose another device.`,
          where: { kind: 'block', id: block.id },
        })
      } else if (hasLive) {
        const boardDev = live!.get(block.device)
        if (boardDev?.state === 'missing') {
          diagnostics.push({
            severity: 'error',
            code: 'device-not-on-board',
            message: `'${info.name}' is not installed on ${info.board === undefined ? 'the board' : 'its board'} yet. Write the project to ${info.board === undefined ? 'the board' : 'that board'} first.`,
            where: { kind: 'block', id: block.id },
          })
        } else if (boardDev?.state === 'present' && info.type && boardDev.typeId !== info.type.typeId) {
          diagnostics.push({
            severity: 'error',
            code: 'device-other-type',
            message: `On the board, device ${block.device} is a different type than '${info.name}'. Write the project to the board first.`,
            where: { kind: 'block', id: block.id },
          })
        }
      }
    }
    const fields = [...type.fields, ...(variant?.fields ?? [])]
    for (const field of fields) {
      if (isGoneKind(field.type)) {
        const raw = block.values?.[field.id]
        if (typeof raw === 'number' && !wired.has(field.id) && !known[field.type].has(raw)) {
          diagnostics.push({ severity: 'error', ...GONE[field.type], where: { kind: 'block', id: block.id, field: field.id } })
        }
        continue
      }
      if (field.type !== 'device') continue
      const raw = block.values?.[field.id]
      if (typeof raw !== 'number' || raw === field.any) continue
      if (!byId.has(raw)) {
        diagnostics.push({
          severity: 'error',
          code: 'device-unknown',
          message: 'Its device is not in the project any more. Choose another one.',
          where: { kind: 'block', id: block.id, field: field.id },
        })
      }
    }
  }
  return diagnostics
}

/** An event an event field offers: its code, name and what it means, under its contract. */
export interface EventChoice {
  readonly code: number
  readonly label: string
  readonly description?: string
  readonly group?: string
}

/**
 * The events an event setting offers for `device` (undefined: any device, every contract's events) and the pin or channel
 * chosen beside it (undefined: any). An IO event is offered only where a pin can raise it, by the interrupt in its start settings
 * (`pinIoEvents`): that pin's, or any pin's of the device; of the other contracts' events those the device publishes.
 */
export const eventChoicesFor = (state: Pick<DevicesState, 'catalog' | 'devices'>, device: number | undefined, channel: number | undefined): EventChoice[] => {
  const info = device === undefined ? undefined : state.devices.find((d) => d.id === device)
  const contracts = device === undefined ? [...state.catalog.contracts.keys()] : info?.type?.contracts ?? []
  const pins = channel !== undefined ? [channel] : pinList(devicePins(info))
  const raised = info ? new Set(pins.flatMap((pin) => pinIoEvents(info, pin))) : undefined
  return contracts.flatMap((c) => {
    const entry = state.catalog.contracts.get(c)
    return (entry?.events ?? [])
      .filter((e) => e.code !== undefined && (!info || deviceRaises(info, c, e.id)) && (c !== 'IO' || !raised || raised.has(e.id)))
      .map((e) => ({ code: e.code!, label: e.label, ...(e.description ? { description: e.description } : {}), ...(entry?.label ? { group: entry.label } : {}) }))
  })
}

/** Where on a device an event comes from: a pin or a channel by its number, with its name. */
export interface EventPlace {
  readonly value: number
  readonly label: string
  readonly description?: string
}

/**
 * The pins or channels an event's channel setting offers on `device`: for an IO event the pins whose interrupt raises it, for the
 * event of another contract what its commands take (a motor driver's bridges, a power monitor's channels), none for an event of the
 * whole device (it was suspended, a regulator's fault). For any event (undefined) every pin, else every channel.
 */
export const eventPlaces = (state: Pick<DevicesState, 'catalog' | 'devices'>, device: DeviceInfo, event: number | undefined): EventPlace[] => {
  const contract = event === undefined ? undefined : device.type?.contracts.map((c) => state.catalog.contracts.get(c)).find((c) => c?.events.some((e) => e.code === event))
  const id = contract?.events.find((e) => e.code === event)?.id
  const takes = (type: 'pin' | 'channel') => [...(contract?.commands.values() ?? [])].some((c) => [c.read, c.write].some((side) => side?.args?.fields.some((f) => f.type === type)))
  const pins = pinList(devicePins(device))
  if (event === undefined ? pins.length > 0 : takes('pin')) {
    return pins.filter((pin) => contract?.id !== 'IO' || pinIoEvents(device, pin).includes(id!)).map((pin) => {
      const hint = pinHint(device, pin)
      return { value: pin, label: pinChoiceLabel(state.devices, device.id, pin), ...(hint ? { description: hint } : {}) }
    })
  }
  if (event !== undefined && !takes('channel')) return []
  return Array.from({ length: deviceChannels(device)?.count ?? 0 }, (_, i) => ({ value: i, label: channelLabel(device, i) }))
}

/**
 * The values of a block with `field` set. A setting that hangs on it and does not fit any more goes back to its default (Any): the
 * event another device does not publish, the pin or channel another event does not come from.
 */
export const withFieldValue = (state: Pick<DevicesState, 'catalog' | 'devices'>, type: BlockType, values: Readonly<Record<string, FieldValue>>, field: string, value: FieldValue | undefined): Record<string, FieldValue> => {
  const without = (from: Readonly<Record<string, FieldValue>>, id: string) => Object.fromEntries(Object.entries(from).filter(([key]) => key !== id))
  let next = value === undefined ? without(values, field) : { ...without(values, field), [field]: value }
  const changed = type.fields.find((f) => f.id === field)
  if (changed?.type !== 'device' && changed?.type !== 'event') return next
  const number = (id: string | undefined) => { const v = id === undefined ? undefined : next[id]; return typeof v === 'number' ? v : undefined }
  const source = changed.type === 'device' ? field : changed.deviceField
  const beside = (kind: 'event' | 'pin') => type.fields.find((f) => f.type === kind && f.deviceField !== undefined && f.deviceField === source)?.id
  const [event, pin] = [beside('event'), beside('pin')]
  const device = state.devices.find((d) => d.id === number(source))
  if (changed.type === 'device' && number(event) !== undefined && !eventChoicesFor(state, number(source), undefined).some((e) => e.code === number(event))) next = without(next, event!)
  if (number(pin) !== undefined && !(device && eventPlaces(state, device, number(event)).some((p) => p.value === number(pin)))) next = without(next, pin!)
  return next
}

/**
 * The Code view's blocks: the board's blocks and where they sit on the canvas, the selected ones, what the compiler
 * says of them, the clipboard, the canvas's viewport (this session's), and the edits (each one an undo step of the
 * project).
 */
export function useBlocks(
  project: BoardProject,
  engine: Engine,
  devices: DevicesState,
  usedIds: UsedIds,
  freeProviderId?: () => number | undefined,
  /** How the app calls a provider (`ProviderRegistry.name`). */
  providerName: (id: number) => string = () => 'Bluetooth channel',
) {
  const program = project.project.program
  const layout = project.project.canvas
  const catalog = engine.catalog
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([])
  /** Where the canvas was last looked at and its size on the screen (the surface sets them): where the middle of the view is. */
  const view = useKeptView()
  /** What is being dragged from the palette (a drag carries only its data types until the drop): the canvas shows where it lands. */
  const paletteDrag = useRef<Placement | undefined>(undefined)
  /** A block picked in the palette and not placed yet: the next click on the canvas places it there. */
  const [armed, setArmed] = useState<Placement | undefined>()
  const [clipboard, setClipboard] = useState<readonly BlockInstance[]>([])
  const pasted = useRef(0)
  /** The select tool (the toolbar): a drag on the canvas background draws a box, as with Shift, instead of panning. */
  const [selecting, setSelecting] = useState(false)
  const [marked, setMark] = useState<Mark | undefined>()

  const alone = useMemo(() => engine.compile(program), [engine, program])
  const compiled = useMemo(() => {
    const extra = projectDiagnostics(catalog, project.project, devices, devices.live)
    if (extra.length === 0) return alone
    return { ...alone, ok: false, diagnostics: [...alone.diagnostics, ...extra] }
  }, [alone, catalog, devices.catalog, devices.devices, devices.live, project.project])

  /** What the blocks' names and headers are made of: the project, and the names the Devices view gives devices, pins and actions. */
  const ctx = useMemo((): BlockContext => {
    const byId = new Map(devices.devices.map((d) => [d.id, d]))
    const screens = project.project.screens ?? EMPTY_SCREENS
    const actions = new Map<number, string>([...onboardActions().map((a) => [a.id, a.alias] as const), ...project.project.actions.map((a) => [a.id, a.name] as const)])
    return {
      catalog,
      project: program,
      deviceName: (id) => byId.get(id)?.name,
      forDevice: (when, id) => forConfig(when, byId.get(id)),
      deviceSuspended: (id) => {
        const live = devices.live.get(id)
        return live?.state === 'present' && live.suspended
      },
      pinName: (device, pin) => {
        const info = byId.get(device)
        return info?.type?.channels && !info.type.pins ? channelLabel(info, pin) : devices.pinName(device, pin)
      },
      channelName: (device, channel) => channelLabel(byId.get(device), channel),
      eventName: (device, code) => {
        const contracts = device === undefined ? [...devices.catalog.contracts.keys()] : byId.get(device)?.type?.contracts ?? []
        for (const c of contracts) {
          const event = devices.catalog.contracts.get(c)?.events.find((e) => e.code === code)
          if (event) return event.label
        }
        return undefined
      },
      actionName: (id) => actions.get(id),
      screens: screensOf(screens),
      elements: screens.objects.filter(isWidget).map((o) => ({ id: o.id, name: o.name, screen: screenOf(screens, o.id)?.name ?? '' })),
      mqttChannels: (project.project.settings.mqttChannels ?? []).map((ch) => ({
        id: ch.provider,
        name: mqttChannelLabel(ch, project.project.providerNames),
        pubTopic: ch.pubTopic.trim(),
        subTopic: ch.subTopic.trim(),
      })),
      bleChannels: messageChannels(project.project.settings.gatt ?? []).map((c) => ({ id: c.provider, name: providerName(c.provider) })),
      language: (type) => engine.expression(type),
    }
  }, [catalog, program, devices.devices, devices.pinName, devices.catalog, devices.live, project.project.actions, project.project.screens, project.project.settings.mqttChannels, project.project.settings.gatt, project.project.providerNames, providerName, engine])

  const selected = selectedIds.length === 1 ? program.blocks.find((b) => b.id === selectedIds[0]) : undefined

  /** Blocks and the canvas in one edit: one undo step. */
  const edit = (change: (p: BoardPart) => BoardPart, key?: string) => project.edit(change, key)
  const setLayout = (change: (layout: CanvasLayout) => CanvasLayout) => edit((p) => ({ ...p, canvas: change(p.canvas) }))

  const select = (id: string | undefined) => setSelectedIds(id === undefined ? [] : [id])
  const toggle = (id: string) => setSelectedIds((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]))
  const selectMany = (ids: readonly string[], add = false) => setSelectedIds((now) => (add ? [...now, ...ids.filter((id) => !now.includes(id))] : [...ids]))

  /** Where the blocks sit with their chips, as rectangles, for finding a free spot. */
  const rects = () => program.blocks.map((b) => extentRect(positionOf(layout, program.blocks, b.id), blockExtent(ctx, b, blockShape(ctx, b), layout)))

  /**
   * A new block of this type (and variant), selected: at `at` (a drop on the canvas), or near the middle of the view, moved down past
   * what it would cover. A device block with one device that fits starts on it.
   */
  const add = (placement: Placement, at?: Point) => {
    const type = catalog.get(placement.type)
    if (!type) return
    if (!hasMatchingDevice(devices, type, placement.variant)) return
    const id = newBlockId(program.blocks, type.id, usedIds.or(mentions(project.project)))
    const fitting = type.integration === 'core' ? [] : deviceChoicesFor(devices, type, placement.variant)
    const channelField = type.fields.find((f) => f.type === 'mqtt_channel' || f.type === 'ble_channel')
    const channels = (channelField?.type === 'ble_channel' ? ctx.bleChannels : ctx.mqttChannels) ?? []
    const block = withStartFormula(type, newBlock(id, type.id, {
      ...(placement.variant ? { variant: placement.variant } : {}),
      ...(type.integration !== 'core' ? { device: fitting.length === 1 ? fitting[0]!.id : null } : {}),
      ...(channelField && channels.length === 1 ? { values: { [channelField.id]: channels[0]!.id } } : {}),
    }), engine.expression(type.id))
    const size = blockShape(ctx, block)
    const seen = view.viewport.current ?? DEFAULT_VIEWPORT
    const { width, height } = view.surfaceSize.current
    const spot = at ?? freeSpot(screenToCanvas(seen, { x: width / 2 - size.width / 2, y: height / 3 }), blockExtent(ctx, block, size, layout), rects())
    edit((p) => ({ ...p, program: { ...p.program, blocks: [...p.program.blocks, block] }, canvas: { ...p.canvas, blocks: { ...p.canvas.blocks, [id]: spot } } }))
    select(id)
  }

  /** Changes a block (its id stays). Edits with the same `key` in quick succession (typing in a field) are one undo step. */
  const update = (id: string, change: (block: BlockInstance) => BlockInstance, key?: string) =>
    edit((p) => ({ ...p, program: { ...p.program, blocks: p.program.blocks.map((b) => (b.id === id ? { ...change(b), id } : b)) } }), key)

  const remove = (ids: readonly string[]) => {
    if (!ids.length) return
    edit((p) => ({ ...p, program: { ...p.program, blocks: removeBlocks(p.program.blocks, ids) }, canvas: withoutBlocks(p.canvas, ids) }))
    setSelectedIds((now) => now.filter((id) => !ids.includes(id)))
  }

  /** Moves blocks to their new corners: one undo step. */
  const moveTo = (places: Readonly<Record<string, Point>>) => setLayout((l) => ({ ...l, blocks: { ...l.blocks, ...places } }))
  const moveBy = (ids: readonly string[], by: Point) =>
    moveTo(Object.fromEntries(ids.map((id) => {
      const at = positionOf(layout, program.blocks, id)
      return [id, snapPoint({ x: at.x + by.x, y: at.y + by.y })]
    })))

  const copy = () => {
    const found = selectedIds.flatMap((id) => program.blocks.find((b) => b.id === id) ?? [])
    if (!found.length) return
    setClipboard(found)
    pasted.current = 0
  }
  /** The copied blocks again, each paste two cells further down and right; the copies are selected. */
  const paste = () => {
    if (!clipboard.length) return
    pasted.current += 1
    const step = 2 * GRID * pasted.current
    const { added, ids } = copyBlocks(program.blocks, clipboard, usedIds.or(mentions(project.project)))
    const places = Object.fromEntries(clipboard.map((b) => {
      const at = positionOf(layout, program.blocks, b.id)
      return [ids.get(b.id)!, snapPoint({ x: at.x + step, y: at.y + step })]
    }))
    edit((p) => ({ ...p, program: { ...p.program, blocks: [...p.program.blocks, ...added] }, canvas: { ...p.canvas, blocks: { ...p.canvas.blocks, ...places } } }))
    selectMany(added.map((b) => b.id))
  }

  /* ---- free chips: a variable pulled off its pin onto the canvas ---- */

  const addChip = (path: ObjectPath, at: Point) => setLayout((l) => (chipFor(l, path) ? l : { ...l, chips: [...l.chips, { id: newChipId(l), path, ...at }] }))
  const moveChip = (id: string, at: Point) => setLayout((l) => ({ ...l, chips: l.chips.map((c) => (c.id === id ? { ...c, ...at } : c)) }))
  const removeChip = (id: string) => setLayout((l) => ({ ...l, chips: l.chips.filter((c) => c.id !== id) }))
  const mark = marked && markStands(marked, program.blocks, layout.chips) ? marked : undefined
  /** Removes what is selected (Delete on the canvas, the toolbar's bin): the wire or the chip when one is, else the blocks. */
  const removeSelected = () => {
    if (!mark) return remove(selectedIds)
    if (mark.kind === 'free') removeChip(mark.id)
    else {
      const target = mark.kind === 'chip' ? mark.target : mark.wire.to
      update(target.block, (b) => disconnect(b, target))
    }
    setMark(undefined)
  }

  /**
   * Reuses an existing MQTT channel matching `topic` (or extends `reuseProvider` with the missing pub/sub direction),
   * or creates a new project MQTT channel and selects it on `blockId`'s `fieldId` — all in one atomic undo step.
   */
  const ensureMqttChannel = (
    blockId: string,
    fieldId: string,
    direction: 'pub' | 'sub',
    topic: string,
    opts?: { readonly name?: string; readonly reuseProvider?: number },
  ): number | undefined => {
    const trimmed = topic.trim()
    if (!trimmed) return undefined
    const existing = project.project.settings.mqttChannels ?? []
    const bindBlock = (p: BoardPart, providerId: number): BoardPart => ({
      ...p,
      program: {
        ...p.program,
        blocks: p.program.blocks.map((b) =>
          b.id === blockId ? { ...b, values: { ...b.values, [fieldId]: providerId } } : b,
        ),
      },
    })

    if (opts?.reuseProvider !== undefined) {
      const targetId = opts.reuseProvider
      edit((p) => {
        const list = p.settings.mqttChannels ?? []
        return bindBlock({ ...p, settings: { ...p.settings, mqttChannels: withMqttTopic(list, targetId, direction, trimmed) } }, targetId)
      })
      return targetId
    }

    const found = findMqttChannelsByTopic(existing, trimmed, direction, project.project.providerNames)
    if (found.exact) {
      edit((p) => bindBlock(p, found.exact!.provider))
      return found.exact.provider
    }

    const usedInProject = new Set<number>([
      ...(project.project.settings.gatt ?? []).flatMap((s) => s.characteristics.map((c) => c.provider)),
      ...existing.map((c) => c.provider),
    ])
    let providerId = freeProviderId?.()
    if (providerId === undefined || usedInProject.has(providerId)) {
      providerId = undefined
      for (let id = FIRST_WAY_PROVIDER; id <= MAX_WAY_PROVIDER; id++) {
        if (!usedInProject.has(id)) {
          providerId = id
          break
        }
      }
    }
    if (providerId === undefined) return undefined

    const cleanName = opts?.name?.trim()
    const nextChannel = {
      provider: providerId,
      pubTopic: direction === 'pub' ? trimmed : '',
      subTopic: direction === 'sub' ? trimmed : '',
      framed: false,
    }
    edit((p) => {
      const prev = p.settings.mqttChannels ?? []
      const nextNames = cleanName ? { ...p.providerNames, [String(providerId)]: cleanName } : p.providerNames
      return bindBlock(
        {
          ...p,
          ...(nextNames ? { providerNames: nextNames } : {}),
          settings: { ...p.settings, mqttChannels: [...prev, nextChannel] },
        },
        providerId,
      )
    })
    return providerId
  }

  /** Changes the topic of a channel of the project, for every block that uses it. */
  const setMqttTopic = (provider: number, direction: 'pub' | 'sub', topic: string) =>
    edit((p) => ({ ...p, settings: { ...p.settings, mqttChannels: withMqttTopic(p.settings.mqttChannels ?? [], provider, direction, topic) } }))

  /** Makes a Bluetooth channel in the project and selects it on `blockId`'s `fieldId`, in one undo step; false when the board takes no more. */
  const addBleChannel = (blockId: string, fieldId: string): boolean => {
    const provider = freeProviderId?.()
    if (provider === undefined) return false
    const own = ownGattService()
    edit((p) => {
      const channels = channelsOf(p.settings.gatt ?? [])
      return {
        ...p,
        settings: { ...p.settings, gatt: servicesOf([...channels, newGattChannel(channels, own ? [own] : [], provider)]) },
        program: { ...p.program, blocks: p.program.blocks.map((b) => (b.id === blockId ? { ...b, values: { ...b.values, [fieldId]: provider } } : b)) },
      }
    })
    return true
  }

  return {
    engine, catalog, ctx, program, layout, compiled, devices,
    selectedIds, selected, select, toggle, selectMany,
    view, paletteDrag,
    armed, arm: setArmed,
    selecting, setSelecting,
    /** What is selected on the canvas besides blocks. */
    mark, setMark,
    removeSelected, canRemove: mark !== undefined || selectedIds.length > 0,
    add, update, remove, moveTo, moveBy,
    copy, paste, canPaste: clipboard.length > 0,
    addChip, moveChip, removeChip,
    ensureMqttChannel, setMqttTopic, addBleChannel,
    mqttChannelsRaw: project.project.settings.mqttChannels ?? [],
    providerNames: project.project.providerNames,
    /** What the user calls a block. */
    nameOf: (id: string) => blockName(catalog, program.blocks, id),
    /** A change of the project and the canvas together: one undo step. */
    edit,
  }
}

export type BlocksState = ReturnType<typeof useBlocks>
