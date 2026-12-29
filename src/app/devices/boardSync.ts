import { createEngine } from '@engine'
import type { LoadFrame } from '@engine'
import { ACTIONS_COMMANDS, BoardLinks, bundledEnumValue, deviceCall, frameImage, lifecycleOf, linkFrames, linksRecordId, listRecords, onboardActionIds, PROVIDER_COMMANDS, readRecord, recordMaxBytes, removeRecord, requestFrame, runRecord, serviceCall, Services, storeRecord } from '@backend'
import type { LinkDefinitions, RunitLink, ServiceCatalog } from '@backend'
import type { BoardPart, BoardView, ProjectSettings } from '../project/projectFile'
import { projectDiagnostics } from '../code/useBlocks'
import { customProviders, removeProviders } from '../settings/customProviders'
import { gattProblems } from '../settings/gatt'
import { mqttChannelProblems } from '../settings/mqttChannels'
import { routesSection } from '../settings/channelRoutes'
import { settingsRecords } from '../settings/settingsRecords'
import { powerManagerSection, powerRecordId } from './boardProfile'
import { RENDER, screenDisplay, screenProblems, screensOf, screensSection } from '../screens/screens'
import { programScreens, screenBindingFrames, sourcesOf } from '../screens/screenBindings'
import { compileForBoard } from '../run/boardProgram'
import { powerSettingsOf } from '../settings/settings'
import { safeReasonOf, STEP_MS_BOARD } from '../useVm'
import { actionRecordOf, DEVICE_CLASS, DEVICE_COMMANDS, deviceList, deviceProblems, deviceSections, PROJECT_CLASS, PROJECT_RECORD_ID, recordClass, SETTINGS_CLASS, stepFrame, usedDevices, USER_CLASS } from './devices'
import type { Section } from './devices'
import { boardProblems } from '../boards/boards'
import { boardLinkKind, targetFrom } from '../linkedBoards/linkedBoards'
import type { BoardDescriptor } from './boardDescriptor'
import type { PackageWork } from '../library/boardPackages'

/*
 * The project's settings, devices, VM program (autorun at boot) and actions on the board (sys_actions.md):
 *
 *   write   the VM is reset first (stopping any running program before devices change), the power manager stopped and
 *           the render adapter reset (the screens of the last Write gone: a project with no screens leaves none), then
 *           the devices the project made before go (the registry's REMOVE sweep leaves the board's own), the packages the
 *           devices need and the board lacks are installed (library/boardPackages.ts), then the
 *           project's power manager when it has one (`powerManagerSection`: its start, `SYS_ACTIONS_ID_POWER_LAYOUT`),
 *           the settings the project keeps as their records (settings/settingsRecords.ts), every device record (the
 *           board's devices with start commands, then the project's devices in creation order), the screens' record
 *           after them (`SYS_ACTIONS_ID_SCREENS`, screens/screens.ts), the links the board makes to others
 *           (`SYS_ACTIONS_ID_LINKS`), and (when `autorun !== false` and the program compiles cleanly) the VM program
 *           load + `VM EXEC normal` records (`0x03000001..`) are stored. A project boot record
 *           (`SYS_ACTIONS_ID_PROJECT`, 0x03000000) listing `ACTIONS RUN_ALL` for settings/devices and `ACTIONS RUN` for
 *           the VM program records is stored so firmware replays them at every boot after the board profile
 *           (`sys_board_boot_project`), each section is run live now, and the project's actions are stored as user
 *           records. Stale device, settings and project-class records are removed so they do not come back; the Wi-Fi
 *           and MQTT records (the Wi-Fi screen's, `connectionRecords`) stay, so the board stays reachable over Wi-Fi.
 *           The project's tag (`PROJECT_TAG_RECORD_ID`: its id in the app's list, its name, which board of it this is)
 *           is stored too, so a board that connects opens the project it runs (`readProjectTag`). The links are settled
 *           last (`BoardLinks.settle`): the ones that changed are made or released, the others stay as they are, since
 *           the Write may have come over one. The records are stored in `writePlan`'s order: the boot list and the tag
 *           go first and come back last, so a Write cut off on any link (BLE, UART, Wi-Fi) or by a power cut leaves a
 *           board that boots its profile only and names no project, never one that boots a mix of two projects. Every
 *           image is checked against the board's largest record before anything is sent.
 *   read    nothing: the board keeps no copy of the project (its profile has its own tab, boardProfile.ts).
 */

/** Base ID for stored VM program boot chunks in `SYS_ACTIONS_CLASS_PROJECT` (0x03000001, 0x03000002, ...). */
export const PROJECT_PROGRAM_RECORD_BASE = ((PROJECT_CLASS << 24) | 1) >>> 0

export interface SyncProgress {
  readonly step: string
  readonly done: number
  readonly total: number
}

const vmRouterFrame = (defs: LinkDefinitions, frame: LoadFrame): Uint8Array =>
  Uint8Array.of(defs.keys.vm!, defs.dir.write, frame.op, ...frame.payload)

/**
 * Compiles the board's program into chunked `PROJECT_CLASS` records (`0x03000001..`) that load and start the VM at boot
 * (`VM RESET`, load frames, `VM SPEED`, `VM EXEC normal`). Returns empty sections when autorun is off or the program is
 * empty, or `kind: 'invalid'` when the program has errors so Write can still install devices without storing a broken VM image.
 */
export const programBootSections = (
  defs: LinkDefinitions,
  catalog: ServiceCatalog,
  board: BoardDescriptor,
  view: BoardView,
): { readonly kind: 'ok' | 'empty' | 'disabled' | 'invalid'; readonly reason?: string; readonly sections: readonly Section[] } => {
  if (view.program.blocks.length === 0 && view.program.variables.length === 0) return { kind: 'empty', sections: [] }
  if (view.autorun === false) return { kind: 'disabled', sections: [] }
  if (defs.keys.vm === undefined) return { kind: 'empty', sections: [] }
  const engine = createEngine()
  const result = compileForBoard(engine, view.program)
  const errors = [...result.diagnostics, ...projectDiagnostics(engine.catalog, view, { catalog, devices: deviceList(view, catalog, board) })].filter((d) => d.severity === 'error')
  if (!result.ok || errors.length > 0) {
    return { kind: 'invalid', reason: errors[0]?.message ?? 'program has errors', sections: [] }
  }
  const rawFrames: Uint8Array[] = [
    vmRouterFrame(defs, engine.reset()),
    ...result.frames.map((f) => vmRouterFrame(defs, f)),
    ...screenBindingFrames(catalog, programScreens(view), result, view.program, engine.catalog),
    vmRouterFrame(defs, engine.speed(1, STEP_MS_BOARD)),
    vmRouterFrame(defs, engine.exec('normal')),
  ]
  const sections: Section[] = []
  let chunk: Uint8Array[] = []
  let chunkBytes = 0
  const flush = () => {
    if (chunk.length === 0) return
    sections.push({ id: (PROJECT_PROGRAM_RECORD_BASE + sections.length) >>> 0, frames: chunk })
    chunk = []
    chunkBytes = 0
  }
  for (const frame of rawFrames) {
    const entryBytes = 2 + frame.length
    if (chunk.length > 0 && chunkBytes + entryBytes > recordMaxBytes()) flush()
    chunk.push(frame)
    chunkBytes += entryBytes
  }
  flush()
  return { kind: 'ok', sections }
}

/**
 * The frames of `SYS_ACTIONS_ID_PROJECT`: `ACTIONS RUN_ALL` for every setting/device section, followed by `ACTIONS RUN`
 * for each VM program boot chunk, replayed at boot after `sys_board_boot`.
 */
export const projectBootFrames = (catalog: ServiceCatalog, sections: readonly Section[], programSections: readonly Section[] = []): Uint8Array[] => [
  ...sections.map((s) => requestFrame(serviceCall(catalog, ACTIONS_COMMANDS.service, ACTIONS_COMMANDS.runAll, { [ACTIONS_COMMANDS.field.id]: s.id }).request)),
  ...programSections.map((s) => requestFrame(serviceCall(catalog, ACTIONS_COMMANDS.service, ACTIONS_COMMANDS.run, { [ACTIONS_COMMANDS.field.id]: s.id }).request)),
]

/** The links the board of `view` makes: what its links record holds. */
const linksOfBoard = (view: BoardView) => view.links.filter((l) => l.from === view.id)

/**
 * What a Write puts on the board of `view`, as text: while it is the text of the last Write, there is nothing to write.
 * The canvas, the Live power display, the remote's panel and the list of packages are the app's own and the aliases nothing uses stay off the board. Of the other
 * boards it has the links this one makes, the kind of link each alias goes over and the values of this program their
 * screens show.
 */
export const writtenText = (view: BoardView): string => {
  const { canvas: _canvas, wiring: _wiring, powerDisplay: _display, remote: _remote, packages: _packages, id: _id, name: _name, ble: _ble, boards: _boards, links: _links, ...part } = view
  const used = usedDevices(view)
  const kept = view.devices.filter((d) => d.board === undefined || used.has(d.id))
  return JSON.stringify({
    ...part,
    devices: kept.map((d) => (d.board === undefined ? d : { ...d, link: boardLinkKind(view, d.board) })),
    pinAliases: view.pinAliases.filter((a) => kept.some((d) => d.id === a.device) || !view.devices.some((d) => d.id === a.device)),
    links: linksOfBoard(view).map((l) => targetFrom(l, view.id)),
    shown: view.boards.flatMap((b) => (b.part.screens?.objects ?? []).flatMap((o) => (sourcesOf(o).some((s) => s.board === view.id) ? [[b.id, o.id, o.bindings, o.textTemplate]] : []))),
  })
}

/** The records a Write stores and runs at boot, each as a section: settings, devices, VM program, links, boot list. */
const projectRecords = (defs: LinkDefinitions, catalog: ServiceCatalog, board: BoardDescriptor, view: BoardView) => {
  // The project's power manager is started first (its record), then its settings can be taken; without it the board has none.
  const settings = [
    ...(view.powerManager ? [powerManagerSection(catalog, board)] : []),
    ...settingsRecords(catalog, view.settings, defs, powerSettingsOf(view, board.power)),
  ]
  // The screens after the devices: their record starts the render adapter on the display.
  const display = view.screens && screensOf(view.screens).length > 0 ? screenDisplay(deviceList(view, catalog, board)) : undefined
  const screens = view.screens && display ? [screensSection(catalog, view.screens, display.id)] : []
  // What the channels carry comes after the devices: a channel may forward to a UART's provider.
  const routes = routesSection(defs, catalog, view.settings, deviceList(view, catalog, board))
  const sections = [...settings, ...deviceSections(catalog, view, board), ...screens, ...(routes ? [routes] : [])]
  const program = programBootSections(defs, catalog, board, view)
  const made = linksOfBoard(view)
  const links: Section | undefined = made.length > 0 ? { id: linksRecordId(), frames: linkFrames(defs, catalog, made) } : undefined
  const boot: Section | undefined = sections.length > 0 || program.sections.length > 0
    ? { id: PROJECT_RECORD_ID, frames: projectBootFrames(catalog, sections, program.sections) }
    : undefined
  return { settings: [...settings, ...(routes ? [routes] : [])], screens, sections, program, links, boot }
}

/** Which project the board runs, and which board of it this one is (its id there). */
export interface ProjectTag {
  /** The project's id in the app's list (projectStore.ts). */
  readonly project: string
  readonly name: string
  readonly board: number
}

/**
 * The record that names the project the board was last written with (`ProjectTag`, one frame of its JSON): a project-class record
 * no boot list runs (sys_actions.md: the store checks framing only), read when the board connects to open that project.
 */
export const PROJECT_TAG_RECORD_ID = ((PROJECT_CLASS << 24) | 0xffffff) >>> 0

const projectTagFrames = (tag: ProjectTag): Uint8Array[] => [new TextEncoder().encode(JSON.stringify(tag))]

/** The project tag the board holds; undefined when it holds none (never written, or by another app) or it is not readable. */
export const readProjectTag = async (link: RunitLink, catalog: ServiceCatalog): Promise<ProjectTag | undefined> => {
  try {
    // LIST first: the board logs an error for an INFO or a READ of a record it does not hold (a board never written so).
    if (!(await listRecords(link, catalog)).includes(PROJECT_TAG_RECORD_ID)) return undefined
    const [frame] = await readRecord(link, catalog, PROJECT_TAG_RECORD_ID)
    const data = JSON.parse(new TextDecoder().decode(frame)) as Record<string, unknown>
    if (typeof data.project !== 'string' || typeof data.name !== 'string' || typeof data.board !== 'number') return undefined
    return { project: data.project, name: data.name, board: data.board }
  } catch {
    return undefined
  }
}

/** Stores the tag alone: the board runs the same project under another id. */
export const writeProjectTag = (link: RunitLink, catalog: ServiceCatalog, tag: ProjectTag): Promise<void> =>
  storeRecord(link, catalog, PROJECT_TAG_RECORD_ID, projectTagFrames(tag))

/** Whether the board runs a power manager: it keeps the record that starts one. False when it cannot be asked. */
export const readPowerRunning = async (link: RunitLink, catalog: ServiceCatalog): Promise<boolean> =>
  listRecords(link, catalog).then((ids) => ids.includes(powerRecordId()), () => false)

/** Removes the project's boot list, so the board starts without the project; whether it had one. */
export const removeProjectBoot = async (link: RunitLink, catalog: ServiceCatalog): Promise<boolean> => {
  if (!(await listRecords(link, catalog)).includes(PROJECT_RECORD_ID)) return false
  await removeRecord(link, catalog, PROJECT_RECORD_ID)
  return true
}

/** One step of a Write's storing (`writePlan`). */
export type RecordStep =
  | { readonly kind: 'store'; readonly id: number; readonly frames: readonly Uint8Array[] }
  | { readonly kind: 'remove'; readonly id: number }

/**
 * The records a Write stores and removes, in an order a cut-off Write cannot turn into a mixed project: first the boot list
 * and the tag go (a board cut off from here on boots its profile only, and the app finds no project on it), then every record
 * is stored and the unwanted ones removed, and last the boot list, which names only records already whole, then the tag.
 * `ids`: the records on the board; `records`: what the project keeps (settings, devices, program, link, actions);
 * `drop`: records it no longer keeps (stale ones, old actions).
 */
export const writePlan = (ids: readonly number[], records: readonly Section[], drop: readonly number[], boot: Section | undefined, tag: Section): RecordStep[] => [
  ...[PROJECT_RECORD_ID, tag.id].filter((id) => ids.includes(id)).map((id): RecordStep => ({ kind: 'remove', id })),
  ...records.map((r): RecordStep => ({ kind: 'store', id: r.id, frames: r.frames })),
  ...drop.map((id): RecordStep => ({ kind: 'remove', id })),
  ...(boot ? [{ kind: 'store', id: boot.id, frames: boot.frames } as const] : []),
  { kind: 'store', id: tag.id, frames: tag.frames },
]

/** A problem for every record too large for the board (`recordMaxBytes`): none is sent then. */
export const recordSizeProblems = (records: readonly Section[]): string[] => records
  .map((r) => ({ id: r.id, bytes: frameImage(r.frames).length }))
  .filter((r) => r.bytes > recordMaxBytes())
  .map((r) => `Record ${r.id.toString(16).padStart(8, '0')} has ${r.bytes} bytes; the board stores at most ${recordMaxBytes()}: make that part of the project smaller.`)

/** What keeps the screens off the board: a screen with no display to draw on, a limit of the board's. */
const writeScreenProblems = (part: BoardPart, catalog: ServiceCatalog, board: BoardDescriptor): string[] => {
  if (!part.screens || screensOf(part.screens).length === 0) return []
  if (!screenDisplay(deviceList(part, catalog, board))) return ['The screens need a display: turn the screen on in Project, Display.']
  return screenProblems(part.screens)
}

/** The Wi-Fi and MQTT records: the Wi-Fi screen stores them, a Write never touches them (the link a Write may come over). */
export const connectionRecords = (): ReadonlySet<number> => new Set(['SYS_ACTIONS_ID_WIFI', 'SYS_ACTIONS_ID_MQTT'].map((n) => bundledEnumValue('settings_record', n)))

/**
 * The records of `ids` a Write removes because the project no longer keeps them (`kept`), so they do not come back at boot:
 * a device, a setting (the system class: the power manager, the screens and the links too), an old VM program chunk.
 * The project's boot list, the board profile's records and the Wi-Fi screen's (`connectionRecords`) are never among them.
 */
export const staleRecords = (ids: readonly number[], kept: ReadonlySet<number>): number[] => ids.filter((id) => !connectionRecords().has(id) && (
  recordClass(id) === DEVICE_CLASS
  || recordClass(id) === SETTINGS_CLASS
  || (recordClass(id) === PROJECT_CLASS && id !== PROJECT_RECORD_ID)
) && !kept.has(id))

/** What keeps a Write of the project off the board of `view`, every mistake of it (the Project page lists them). */
export const writeProblems = (view: BoardView, catalog: ServiceCatalog, board: BoardDescriptor): string[] => [
  ...deviceProblems(view, catalog, board), ...boardProblems(view, catalog),
  ...gattProblems(view.settings.gatt ?? []), ...mqttChannelProblems(view.settings.mqttChannels ?? [], (id) => view.providerNames?.[String(id)] ?? ''), ...writeScreenProblems(view, catalog, board),
]

/** The problems as the one line a refused Write says: the first, and how many more the Project page lists. */
export const problemsLine = (problems: readonly string[]): string =>
  problems.length <= 1 ? (problems[0] ?? '') : `${problems[0]} ${problems.length - 1} more to fix: the Project page lists them.`

/** Ends what the project on the board runs, its program first, and removes its devices; the board's own stay. What is stored stays too. */
export const sweepBoard = async (link: RunitLink, catalog: ServiceCatalog): Promise<void> => {
  // Stop any running VM before sweeping devices so it cannot call devices being removed.
  if (link.defs.keys.vm !== undefined) {
    const reset = createEngine().reset()
    await link.request({ key: link.defs.keys.vm, body: Uint8Array.of(link.defs.dir.write, reset.op, ...reset.payload) }, { label: 'VM RESET' }).catch(() => undefined)
  }

  // The power manager of the last Write stops: a project with one starts it again.
  await link.request(serviceCall(catalog, 'POWER_MANAGER', 'STOP', undefined, 'write').request, { label: 'POWER_MANAGER STOP' }).catch(() => undefined)

  // Its screens go before their display: RENDER RESET removes every object.
  await link.request(serviceCall(catalog, RENDER, 'RESET', undefined, 'write').request, { label: 'RENDER RESET' }).catch(() => undefined)

  // Its devices: the CREATEs of the next Write would find them there. The board's own stay (SYS_DEVICE_CREATE_SYSTEM).
  await link.request(deviceCall(catalog, catalog.allDevices!, lifecycleOf(catalog).id, DEVICE_COMMANDS.remove, undefined, 'write').request, { timeoutMs: 10_000, label: 'devices REMOVE (sweep)' })
}

/**
 * The Bluetooth and MQTT providers of the last Write go, as the project's records create its own. Its Bluetooth channels are made
 * in the same go: the board changes its table once, and the link is opened again only once (`changeTable`). Gives the record of
 * `sections` that was run for it.
 */
const remakeChannels = async (link: RunitLink, catalog: ServiceCatalog, settings: ProjectSettings, sections: readonly Section[]): Promise<Section | undefined> => {
  if (!settings.gatt && !settings.mqttChannels) return undefined
  const { data } = await new Services(link, catalog).call(PROVIDER_COMMANDS.service, PROVIDER_COMMANDS.list)
  const remove = (kind: 'ble' | 'mqtt') => removeProviders(catalog, customProviders(catalog, data, kind).map((p) => p.provider))
    .map((call) => link.request(call.request, { label: 'provider REMOVE' }))
  if (settings.mqttChannels) await Promise.all(remove('mqtt'))
  if (!settings.gatt) return undefined
  const made = sections.find((s) => s.id === catalog.service('BLE').recordId)
  if (!made && customProviders(catalog, data, 'ble').length === 0) return undefined
  await link.changeTable(() => Promise.all([...remove('ble'), ...(made ? [runRecord(link, catalog, made.id, true)] : [])]))
  return made
}

/**
 * Writes what the project puts on the board of `view`: the devices, the settings, the VM program (autorun at boot), the
 * actions and the links it makes. `packages`: what the board needs so that it knows the types of the devices. Resolves with a line for
 * the user.
 */
export const writeToBoard = async (link: RunitLink, catalog: ServiceCatalog, board: BoardDescriptor, view: BoardView, tag: ProjectTag, onProgress?: (p: SyncProgress) => void, packages?: () => Promise<PackageWork | undefined>): Promise<string> => {
  const defs = link.defs
  const problems = writeProblems(view, catalog, board)
  if (problems.length > 0) throw new Error(problemsLine(problems))
  const { settings, screens, sections, program, links, boot } = projectRecords(defs, catalog, board, view)
  const actions: Section[] = view.actions
    .filter((a) => a.steps.length > 0)
    .map((a) => ({ id: actionRecordOf(a.id), frames: a.steps.map((s) => stepFrame(catalog, s)) }))
  const tagRecord: Section = { id: PROJECT_TAG_RECORD_ID, frames: projectTagFrames(tag) }
  const records = [...sections, ...program.sections, ...(links ? [links] : []), ...actions]
  const tooBig = recordSizeProblems([...records, ...(boot ? [boot] : []), tagRecord])
  if (tooBig.length > 0) throw new Error(tooBig[0])

  // In the safe state the board creates and starts nothing: refused before anything on it is removed.
  const { value: safe } = await new Services(link, catalog).call('SYS', 'SAFE', undefined, { label: 'SYS SAFE' })
  if (safeReasonOf(safe)) throw new Error('The board is in its safe state: nothing can be written until you resume it (Resume on the safe-state notice).')

  // The packages are looked up before anything on the board goes: a missing file or no place left ends the Write here.
  const install = await packages?.()

  onProgress?.({ step: 'Devices', done: 0, total: sections.length })
  await sweepBoard(link, catalog)

  // With no device of theirs left the packages can be replaced; the records below make the new ones.
  await install?.run((share) => onProgress?.({ step: 'Packages', done: Math.round(100 * share), total: 100 }))

  // Stored in writePlan's order: a Write cut off anywhere leaves the profile only, never two projects mixed.
  const ids = await listRecords(link, catalog)
  const linksBefore = ids.includes(linksRecordId()) ? await readRecord(link, catalog, linksRecordId()) : []
  const stale = staleRecords(ids, new Set([...records.map((r) => r.id), PROJECT_TAG_RECORD_ID]))
  const onboard = onboardActionIds()
  const wanted = new Set(actions.map((a) => a.id))
  const oldActions = ids.filter((id) => recordClass(id) === USER_CLASS && !onboard.has(id & 0xffffff) && !wanted.has(id))
  const plan = writePlan(ids, records, [...stale, ...oldActions], boot, tagRecord)
  for (const [i, step] of plan.entries()) {
    onProgress?.({ step: 'Storing', done: i, total: plan.length })
    if (step.kind === 'store') await storeRecord(link, catalog, step.id, step.frames)
    else await removeRecord(link, catalog, step.id)
  }

  const totalRun = sections.length + program.sections.length
  onProgress?.({ step: 'Settings and devices', done: 0, total: totalRun })
  const channels = await remakeChannels(link, catalog, view.settings, sections)
  for (const [i, section] of sections.entries()) {
    if (section === channels) continue
    onProgress?.({ step: 'Settings and devices', done: i, total: totalRun })
    await runRecord(link, catalog, section.id, true)
  }
  for (const [i, section] of program.sections.entries()) {
    onProgress?.({ step: 'Program', done: sections.length + i, total: totalRun })
    await runRecord(link, catalog, section.id, false)
  }
  await new BoardLinks(link, () => linksOfBoard(view)).settle(linksBefore)

  const removed = stale.length > 0 ? ` ${stale.length} record(s) the project no longer has removed.` : ''
  const progNote = program.kind === 'ok'
    ? ' Program saved and started (autorun at boot).'
    : program.kind === 'invalid'
      ? ` Program not saved for autorun (${program.reason}).`
      : program.kind === 'disabled'
        ? ' Program autorun at boot is off.'
        : ''
  return `Written and run: ${settings.length} setting record(s), ${sections.length - settings.length - screens.length} device record(s), ${screens.length > 0 ? 'the screens, ' : ''}${view.actions.length} action(s). Saved to run automatically at boot.${progNote}${removed}`
}
