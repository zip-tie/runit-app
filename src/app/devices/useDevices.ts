import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createEngine } from '@engine'
import type { Project } from '@engine'
import { errorText, bundledServiceCatalog, combineResolvers, CommandError, deviceRefs, ErrorInterpreter, lifecycleOf, Services } from '@backend'
import type { CatalogEntry, LinkState, RunitLink } from '@backend'
import type { BoardProfileState, PartState } from './useBoardProfile'
import { serializeProfile } from '../project/projectFile'
import type { BoardProfile, BoardView, ProjectAction, ProjectDevice, Step } from '../project/projectFile'
import { withoutDevice } from '../wiring/projectWiring'
import { profileDiff } from './profileDiff'
import { boardRefs } from '../run/boardProgram'
import { boardLinkKind } from '../linkedBoards/linkedBoards'
import { boardHoldsJson, boardRunsProfile, chipProblem, eraseBoardProfile, otherBoardProfile, readBoardProfile, writeBoardProfile } from './boardProfile'
import { bootSteps, withBoard } from './boardEditor'
import { packagesOf, packageWork } from '../library/boardPackages'
import { replacePackages } from '../library/replacePackages'
import { problemsLine, removeProjectBoot, writeProblems, writeToBoard, writtenText } from './boardSync'
import type { ProjectTag, SyncProgress } from './boardSync'
import { baseConfig, boardDeviceId, decodeOps, DEVICE_COMMANDS, deviceList, deviceProblems, hydrateRemoteDevices, isBuiltinType, namedDevices, nextActionId, nextDeviceId, pinNamer, remoteDeviceOf, renumberDevice } from './devices'
import type { DeviceInfo, DeviceOps, RemoteBoardContext } from './devices'
import { missingAliases, onStarted, onSuspended, readDevices } from './liveDevices'
import type { InstalledDevice, LiveDevice } from './liveDevices'

/**
 * What is selected in the Devices view: a device (by its ID), an action, or the choice of a type to add (`add`: the
 * centre shows a tile for every type that can be installed).
 */
export type DeviceSelection = { readonly kind: 'device'; readonly id: number } | { readonly kind: 'action'; readonly id: number } | { readonly kind: 'add' }

/**
 * A line for the user in the toolbar: what became of the last thing they sent to the board, or (`error`) what is wrong with the
 * board, found without asking. A failure of what the user did is a toast instead (`onError`).
 */
export interface DevicesNote {
  readonly tone: 'info' | 'error'
  readonly text: string
}

/**
 * The Devices view's state: the devices (the board's and the project's), what is selected, what the board of each says
 * of it (liveDevices.ts, and OPS for the selected one), the project's edits of devices and actions, writing to and
 * reading from the board, and a failure read for a user (the error record with the devices' names).
 *
 * `tag`: which project this is and which board of it (boardSync.ts `ProjectTag`), written with the project so a board
 * that connects opens it. `routes`: how the aliases' boards are reached (`link.deviceRoute`): another text when that
 * changes, so what was asked of them is asked again. `onWriting`: a Write of the project begins and ends.
 *
 * `profile` is the board's own profile (useBoardProfile.ts). In the app's Devices view (`scope: 'app'`, `project` the
 * part and `view` the same part among the other boards) its devices are the board's system devices. In the board
 * profile mode (`scope: 'board'`, App.tsx) the edited part IS the profile: its devices are added, changed and removed
 * like a project's, and Write and Read are the profile's to and from the board; it has no actions and no program. When
 * the board connects, this instance loads the board's profile.
 */
export interface DevicesOptions {
  readonly link: RunitLink
  readonly linkState: LinkState
  readonly project: PartState
  readonly view?: BoardView
  readonly profile: BoardProfileState
  readonly scope?: 'app' | 'board'
  readonly remoteContext?: readonly RemoteBoardContext[]
  readonly routes?: string
  readonly onWriting?: (on: boolean) => void
  readonly onError?: (text: string) => void
  readonly tag?: ProjectTag
  readonly connection?: { readonly foreign: boolean; readonly onWritten: () => void }
  /** The program this session loaded over the written one (useVm.ts `sent`): the board's errors are about it. */
  readonly loadedProgram?: Project
}

/** What a Write would put on the board: the part (or the profile) as text, the program in it, and the project it is of. */
interface Snapshot {
  readonly text: string
  readonly program?: Project
  readonly project?: string
}

export function useDevices({ link, linkState, project, view, profile, scope = 'app', remoteContext, routes, onWriting, onError, tag, connection, loadedProgram }: DevicesOptions) {
  // The connected board runs another project than the open one: nothing is put on it until a Write.
  const foreign = connection?.foreign === true
  const catalog = bundledServiceCatalog()
  const board = scope === 'board' ? profile.bare : profile.board
  const chip = profile.board.platform ?? 'esp32s3'
  const boot = useMemo(() => bootSteps(profile.project), [profile.project])
  const engine = useMemo(() => createEngine(), [])
  // Made anew with the routes, so whatever asks a device asks where it is now.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const services = useMemo(() => new Services(link, catalog), [link, catalog, routes])
  const lifecycle = useMemo(() => lifecycleOf(catalog), [catalog])
  const connected = linkState === 'connected'
  const devices = useMemo(() => hydrateRemoteDevices(deviceList(project.project, catalog, board), scope === 'app' ? remoteContext : undefined), [project.project, catalog, board, scope, remoteContext])
  const [selection, setSelection] = useState<DeviceSelection | undefined>()
  /** The pin whose settings the right panel shows (of the selected device). */
  const [pinSelection, setPinSelection] = useState<{ readonly device: number; readonly pin: number } | undefined>()
  const select = useCallback((next: DeviceSelection | undefined) => { setSelection(next); setPinSelection(undefined) }, [])
  const selectPin = useCallback((device: number, pin: number) => { setSelection({ kind: 'device', id: device }); setPinSelection({ device, pin }) }, [])
  const clearPin = useCallback(() => setPinSelection(undefined), [])
  const [live, setLive] = useState<ReadonlyMap<number, LiveDevice>>(new Map())
  // What this board has under each ID, once it said: a device there keeps its ID, even when no project device uses it
  // now.
  const [here, setHere] = useState<ReadonlyMap<number, InstalledDevice> | undefined>()
  const [ops, setOps] = useState<DeviceOps | undefined>()
  const [busy, setBusy] = useState<SyncProgress | undefined>()
  /** How many times this session wrote the project to the board, one under way too. */
  const [writes, setWrites] = useState(0)
  const [note, setNote] = useState<DevicesNote | undefined>()
  // The state this session put pins in with live commands (`device/pin` -> a kind, or null after a reset): the board cannot be asked,
  // so a command's pin list follows it (pinStateOf). A board restart or a lost link forgets it: the boot and the start commands set the pins again.
  const [pinKinds, setPinKinds] = useState<ReadonlyMap<string, string | null>>(new Map())
  const setPinKind = useCallback((device: number, pin: number, kind: string | null) => setPinKinds((m) => new Map(m).set(`${device}/${pin}`, kind)), [])
  const resetPinKinds = useCallback((device: number) => setPinKinds((m) => new Map([...m].filter(([key]) => !key.startsWith(`${device}/`)))), [])

  const names = useMemo(() => new Map(devices.map((d) => [d.id, d.name])), [devices])
  const nameOf = useCallback((id: number) => names.get(id), [names])
  const pinName = useMemo(() => pinNamer(devices), [devices])

  // What the board holds, as the part was at the last write or read: a difference is something to write (the toolbar's
  // Write). The program on it is the one of that part, or the one Run put over it, compiled: its ids lead an error's objects, accessors and blocks
  // back to the user's variables and blocks (`boardRefs`). A program that does not compile was never written. Another project
  // opened is as its board has it, until it is changed; a board that runs another one than the open has all of it to be written.
  const openProject = tag?.project
  const snapshot = useMemo<Snapshot>(() => (view ? { text: writtenText(view), program: view.program, ...(openProject !== undefined ? { project: openProject } : {}) } : { text: serializeProfile(profile.project) }), [view, profile.project, openProject])
  const [kept, setSynced] = useState<Snapshot | undefined>()
  useEffect(() => { setSynced((s) => (s && s.project === snapshot.project ? s : snapshot)) }, [snapshot])
  const synced = kept?.project === snapshot.project ? kept : undefined
  const pending = (connected && foreign) || (synced !== undefined && synced.text !== snapshot.text)
  const writtenProgram = synced?.program
  const programNames = useMemo(() => boardRefs(engine, writtenProgram, loadedProgram), [writtenProgram, loadedProgram, engine])
  // The board's errors name pins as the user does: an alias first, then the devices' names, the project's boards and actions,
  // then the program's variables and blocks. Remote-board refs (`board:<id>/device:<id>`) resolve against that board's own devices.
  const { actions } = project.project
  const boards = view?.boards
  const interpreter = useMemo(() => {
    const remoteDevice = (boardId: number, devId: number) => remoteDeviceOf(boardId, devId, remoteContext, boards ?? [], devices)
    return new ErrorInterpreter({
      services: catalog,
      resolve: combineResolvers((ref) => {
        if (ref.kind === 'device' && ref.scope?.kind === 'board') {
          const d = remoteDevice(ref.scope.id, ref.id)
          return d ? { label: d.name } : undefined
        }
        if ((ref.kind === 'pin' || ref.kind === 'channel') && ref.scope?.kind === 'device') {
          if (ref.scope.scope?.kind === 'board') {
            const alias = remoteDevice(ref.scope.scope.id, ref.scope.id)?.pinAliases?.get(ref.id)
            return alias === undefined ? undefined : { label: `#${ref.id} ${alias}` }
          }
          const alias = devices.find((d) => d.id === ref.scope!.id)?.pinAliases.get(ref.id)
          return alias === undefined ? undefined : { label: `#${ref.id} ${alias}`, target: { kind: ref.kind, device: ref.scope.id, [ref.kind]: ref.id } }
        }
        return undefined
      }, deviceRefs(names), (ref) => {
        if (ref.scope?.kind === 'board') return undefined
        const name = ref.kind === 'board' ? boards?.find((b) => b.id === ref.id)?.name : ref.kind === 'action' ? actions.find((a) => a.id === ref.id)?.name : undefined
        return name ? { label: name } : undefined
      }, programNames),
    })
  }, [catalog, names, devices, remoteContext, boards, actions, programNames])

  /** A failure as a user reads it: the root cause of the board's error record, and where. */
  const explain = useCallback((failure: unknown): string => {
    if (failure instanceof CommandError && failure.record) {
      const report = interpreter.interpret(failure.record)
      const where = report.where[report.where.length - 1]?.replace(/^In /, '')
      const text = where && !report.message.includes(where) ? `${report.message} (${report.where[report.where.length - 1]})` : report.message
      return report.cause?.hint ? `${text}. ${report.cause.hint}` : text
    }
    return errorText(failure)
  }, [interpreter])

  /** The name of the board's error that a failure comes from (`ERR_DEV_NOT_FOUND`); undefined when the board refused nothing. */
  const causeOf = useCallback((failure: unknown): string | undefined =>
    (failure instanceof CommandError && failure.record ? interpreter.interpret(failure.record).cause?.name : undefined), [interpreter])

  // The IDs as one string: a rename does not ask the board again.
  const ids = devices.map((d) => d.id).join(',')
  const idList = useMemo(() => (ids ? ids.split(',').map(Number) : []), [ids])
  /** Asks which of the view's devices are there, their types and whether they are suspended (liveDevices.ts). */
  const probe = useCallback(async () => {
    if (!connected) return
    try {
      const read = await readDevices(services, idList)
      setHere(read.here)
      setLive(read.live)
    } catch {
      // The link dropped: the next probe asks again.
    }
  }, [connected, services, idList])

  useEffect(() => {
    if (connected) void probe()
    else { setHere(undefined); setLive(new Map()) }
  }, [connected, probe])

  useEffect(() => onStarted(services, () => void probe()), [services, probe])

  // The aliases the part uses are put on the board while it runs (a RAM alias with no hardware side effects), so one
  // used first after the last Write works at once.
  const aliasTried = useRef(new Set<string>())
  useEffect(() => { aliasTried.current.clear() }, [connected])
  useEffect(() => {
    if (!view || !connected || foreign || !here || busy !== undefined) return
    const tried = (d: ProjectDevice & { readonly board: number }) => `${d.id}:${d.board}:${boardDeviceId(d)}:${d.type}:${boardLinkKind(view, d.board)}`
    const missing = missingAliases(view, here).filter((d) => !aliasTried.current.has(tried(d)))
    if (missing.length === 0) return
    for (const d of missing) aliasTried.current.add(tried(d))
    let alive = true
    void (async () => {
      let installed = false
      for (const d of missing) {
        if (!alive) return
        try {
          await services.createRemote(d.id, d.type, d.board, boardDeviceId(d), boardLinkKind(view, d.board))
          installed = true
        } catch {
          // Not tried again until the link opens anew, so a refusal does not loop.
        }
      }
      if (alive && installed) void probe()
    })()
    return () => { alive = false }
  }, [view, connected, foreign, here, busy, services, probe])

  // A board says when a device is suspended or resumed (the DEVICE events, sys_device.md): the view follows it without
  // asking. A sweep (the safe state, a critical fault, every device at once) comes as one event: then every device is
  // asked again.
  useEffect(() => onSuspended(services, idList, ({ suspended, here: onThis, all, ids: changed, source }) => {
    const what = suspended ? 'suspended' : 'resumed'
    if (all) {
      void probe()
      if (onThis) setNote({ tone: 'info', text: `The board ${what} its devices${suspended ? ' (safe state or a fault)' : ''}.` })
      return
    }
    if (changed.length === 0 && !onThis) return
    setLive((live) => {
      const next = new Map(live)
      for (const id of changed) {
        const known = live.get(id)
        if (known?.state === 'present') next.set(id, { ...known, suspended })
      }
      return next
    })
    setNote({ tone: 'info', text: `${names.get(changed[0] ?? source) ?? `Device ${source}`} ${what}.` })
  }), [services, idList, probe, names])

  /** The packages the devices on the board are made of: none of them can go while they are there. */
  const packagesInUse = useMemo(() => new Set(packagesOf([...(here?.values() ?? [])].flatMap(({ typeId }) => catalog.byTypeId.get(typeId)?.id ?? []))), [here, catalog])

  const selectedDevice = selection?.kind === 'device' ? devices.find((d) => d.id === selection.id) : undefined
  /** OPS of the selected device: which commands it answers, and their sides. */
  const selectedId = selectedDevice?.id
  // By the ID and the type only: an edit of the device (a pin's start settings) does not ask again, nor clear what the view shows.
  const selectedTypeId = selectedDevice?.type?.typeId
  const refreshOps = useCallback(async () => {
    setOps(undefined)
    // The board's OPS answer is the device's own only when the board has this type under the ID (else it is another device's).
    const known = selectedId === undefined ? undefined : live.get(selectedId)
    if (!connected || selectedId === undefined || known?.state !== 'present' || (selectedTypeId !== undefined && known.typeId !== selectedTypeId)) return
    try {
      const { value } = await services.device(selectedId, lifecycle.id, DEVICE_COMMANDS.ops)
      setOps(decodeOps(value))
    } catch {
      setOps(undefined)
    }
  }, [connected, selectedId, selectedTypeId, live, services, lifecycle])
  useEffect(() => void refreshOps(), [refreshOps])

  /* ---- edits of the project ---- */

  const { edit } = project
  /** The IDs taken beside the project's own devices: what the board has, and what the other boards' aliases call devices of this one. */
  const elsewhere = useMemo(
    () => new Set([...(here?.keys() ?? []), ...(view?.boards ?? []).flatMap((b) => b.part.devices.filter((d) => d.board === view!.id).map(boardDeviceId))]),
    [here, view],
  )

  // A project device whose ID the board gives to another type (a device left there by an earlier project) moves to a free ID:
  // the board keeps the other device, and the project's references follow. A profile's devices never move: the profile says what
  // the board is, and the board connected may run another profile.
  useEffect(() => {
    if (scope !== 'app') return
    const clash = devices.find((d) => {
      const known = here?.get(d.id)
      return !d.system && d.type !== undefined && known !== undefined && known.typeId !== d.type.typeId
    })
    if (!clash) return
    const to = nextDeviceId(project.project, board, elsewhere)
    edit((p) => renumberDevice(p, clash.id, to))
    setSelection((s) => (s?.kind === 'device' && s.id === clash.id ? { kind: 'device', id: to } : s))
    setNote({ tone: 'info', text: `${clash.name} is ID ${to} now: ID ${clash.id} is another device on the board.` })
  }, [scope, here, devices, board, project.project, edit, elsewhere])
  const updateDevice = useCallback((id: number, change: (d: ProjectDevice) => ProjectDevice, key?: string) =>
    edit((p) => ({ ...p, devices: p.devices.map((d) => (d.id === id ? change(d) : d)) }), key), [edit])

  const addDevice = useCallback((type: CatalogEntry) => {
    if (isBuiltinType(type)) return
    const id = nextDeviceId(project.project, board, elsewhere)
    const taken = new Set(project.project.devices.map((d) => d.name))
    let n = 1
    while (taken.has(`${type.label} ${n}`)) n++
    edit((p) => ({
      ...p,
      devices: [...p.devices, { id, type: type.id, name: `${type.label} ${n}`, config: baseConfig(type, board, scope), defaults: [] }],
    }))
    setSelection({ kind: 'device', id })
  }, [edit, project.project, board, scope, elsewhere])

  const dropLocalDevice = useCallback((id: number) => {
    // Its pins' names and its place on the canvas are its own and go with it; what else names it is a mistake the user is told of.
    edit((p) => ({ ...p, devices: p.devices.filter((d) => d.id !== id), pinAliases: p.pinAliases.filter((a) => a.device !== id), ...(p.wiring ? { wiring: withoutDevice(p.wiring, id) } : {}) }))
    setSelection((s) => (s?.kind === 'device' && s.id === id ? undefined : s))
  }, [edit])

  const removeDevice = useCallback((id: number) => {
    const isBoardDev = board.devices.some((d) => d.id === id)
    // In project scope while connected, also uninstall an installed project device from the live board so its pins/ID are freed immediately.
    if (scope !== 'app' || !connected || isBoardDev || !here?.has(id)) {
      dropLocalDevice(id)
      return
    }
    void (async () => {
      try {
        await services.deviceHere(id, lifecycle.id, DEVICE_COMMANDS.remove)
      } catch (failure) {
        if (causeOf(failure) !== 'ERR_DEV_NOT_FOUND') {
          onError?.(explain(failure))
          void probe()
          return
        }
      }
      dropLocalDevice(id)
      void probe()
    })()
  }, [scope, connected, board.devices, here, services, lifecycle.id, causeOf, explain, onError, dropLocalDevice, probe])

  /** The device is there, on its board. */
  const isPresent = (id: number): boolean => connected && live.get(id)?.state === 'present'
  /** This board has the device, or its alias. */
  const isInstalled = (id: number): boolean => connected && here?.has(id) === true

  /** Takes a device off the board now (REMOVE). */
  const uninstall = (id: number) => services.deviceHere(id, lifecycle.id, DEVICE_COMMANDS.remove)

  /** What keeps a device off the connected board: a device its settings name that the board does not have (another board, or a project not written to it). */
  const missingFor = (d: Pick<ProjectDevice, 'type' | 'config' | 'board'>): string | undefined => {
    if (!connected || !here || d.board !== undefined) return undefined
    const lacks = namedDevices(catalog.devices.get(d.type), d.config).filter((id) => !here.has(id)).map((id) => nameOf(id) ?? `Device ${id}`)
    return lacks.length > 0 ? `The connected board has no ${lacks.join(', ')}: write the project to it, or connect the right one.` : undefined
  }

  /** Puts a project device on the board now with its settings: removed first when it is there. One on another board is its alias. */
  const install = async (d: Pick<ProjectDevice, 'id' | 'type' | 'config' | 'board' | 'remoteId'>) => {
    if (isInstalled(d.id)) await uninstall(d.id)
    if (d.board === undefined) await (await packageWork(link, { names: packagesOf([d.type]), chip, keep: 'all' }))?.run()
    return d.board === undefined || !view
      ? services.create(d.id, d.type, d.config)
      : services.createRemote(d.id, d.type, d.board, boardDeviceId(d), boardLinkKind(view, d.board))
  }

  /** The start commands of a device: a project device keeps them itself, a board device in `boardDefaults`. */
  const setDefaults = useCallback((device: DeviceInfo, change: (steps: readonly Step[]) => readonly Step[], key?: string) => edit((p) => {
    if (!device.system) return { ...p, devices: p.devices.map((d) => (d.id === device.id ? { ...d, defaults: change(d.defaults ?? []) } : d)) }
    const steps = change(p.boardDefaults.find((b) => b.device === device.id)?.steps ?? [])
    const others = p.boardDefaults.filter((b) => b.device !== device.id)
    return { ...p, boardDefaults: steps.length > 0 ? [...others, { device: device.id, steps }].sort((a, b) => a.device - b.device) : others }
  }, key), [edit])

  const addAction = useCallback((steps: readonly Step[] = []): number => {
    const id = nextActionId(project.project)
    edit((p) => ({ ...p, actions: [...p.actions, { id, name: `Action ${id}`, steps }] }))
    return id
  }, [edit, project.project])

  const updateAction = useCallback((id: number, change: (a: ProjectAction) => ProjectAction, key?: string) =>
    edit((p) => ({ ...p, actions: p.actions.map((a) => (a.id === id ? change(a) : a)) }), key), [edit])

  /** The user's name of a pin; an empty name removes it. */
  const setPinAlias = useCallback((device: number, pin: number, name: string) => edit((p) => {
    const others = p.pinAliases.filter((a) => !(a.device === device && a.pin === pin))
    return { ...p, pinAliases: name.trim() ? [...others, { device, pin, name: name.trim() }] : others }
  }, `pin-alias:${device}:${pin}`), [edit])

  const removeAction = useCallback((id: number) => {
    edit((p) => ({ ...p, actions: p.actions.filter((a) => a.id !== id) }))
    setSelection((s) => (s?.kind === 'action' && s.id === id ? undefined : s))
  }, [edit])

  /* ---- the board ---- */

  const run = useCallback(async (work: () => Promise<string>) => {
    setBusy({ step: 'Starting', done: 0, total: 1 })
    setNote(undefined)
    try {
      setNote({ tone: 'info', text: await work() })
    } catch (failure) {
      onError?.(explain(failure))
    } finally {
      setBusy(undefined)
      // The work changed what the board has, also when it failed half way.
      void probe()
    }
  }, [explain, onError, probe])

  // An info line is for the moment: it goes by itself.
  useEffect(() => {
    if (note?.tone !== 'info') return
    const timer = window.setTimeout(() => setNote((n) => (n === note ? undefined : n)), 8000)
    return () => window.clearTimeout(timer)
  }, [note])

  /** What keeps a Write off the board now: the project's mistakes, or the profile's. */
  const problems = useMemo(() => (view ? writeProblems(view, catalog, board) : deviceProblems(project.project, catalog, board)), [view, project.project, catalog, board])

  const write = useCallback(() => run(async () => {
    const otherChip = await chipProblem(link, catalog, profile.board, profile.project)
    if (otherChip) throw new Error(otherChip)
    if (scope === 'board') {
      // The profile, then a restart: only a boot creates the devices. What the board would refuse at boot is refused here.
      if (problems.length > 0) throw new Error(problemsLine(problems))
      // The project stored for another profile would fail at every boot: it no longer starts.
      const replaced = await otherBoardProfile(link, catalog, profile.project, profile.base)
      // The board's own devices are made at its start only, so the types they need are there before it.
      await (await packageWork(link, { names: packagesOf(profile.project.devices.map((d) => d.type)), chip, keep: packagesInUse }))?.run((share) => setBusy({ step: 'Packages', done: Math.round(100 * share), total: 100 }))
      const dropped = replaced !== undefined && (await removeProjectBoot(link, catalog))
      await writeBoardProfile(link, catalog, profile.board, profile.project, boot)
      await services.call('SYS', 'RESTART')
      setSynced(snapshot)
      setHeld(undefined)
      return `The profile is on the board; it restarts to create its devices.${dropped ? ' The project on it was made for another profile and no longer starts: Write it again.' : ''}`
    }
    const other = await otherBoardProfile(link, catalog, profile.project, profile.base)
    if (other) throw new Error(`The board holds another profile (${other.name}), so nothing was written. On the Project page: Write the project's profile, or Use the board's.`)
    onWriting?.(true)
    setWrites((n) => n + 1)
    let text: string
    try {
      const own = view!.devices.filter((d) => d.board === undefined).map((d) => d.type)
      // A package the board's own devices use stays as it is: they are not made anew by this Write.
      const kept = new Set(packagesOf(profile.project.devices.map((d) => d.type)))
      text = await writeToBoard(link, catalog, board, view!, tag!, setBusy, () => packageWork(link, { names: packagesOf(own), chip, keep: kept }))
    } finally {
      onWriting?.(false)
    }
    setSynced(snapshot)
    connection?.onWritten()
    return text
  }), [run, scope, link, catalog, board, problems, view, snapshot, boot, profile, services, onWriting, tag, connection, chip, packagesInUse])

  /** The board profile mode's Read: the profile the board holds becomes the project's. */
  const read = useCallback(() => run(async () => {
    const stored = await readBoardProfile(link, catalog)
    if (!stored) return 'The board keeps no profile: nothing read.'
    const read = withBoard(stored, profile.base)
    profile.load(read)
    setSynced({ text: serializeProfile(read) })
    setHeld(undefined)
    return `Read the profile from the board: ${read.name}.`
  }), [run, link, catalog, profile])

  // A board that connects says which profile it holds (sys_board.md): the same as the project's (most connections) is told by length
  // and CRC; another one is read whole and kept (`held`) to show what differs (`mismatch`), never taken by itself: the project says
  // which profile its board runs, the user writes it (Write) or takes the board's (`useBoardProfile`, the library's entry that is it,
  // else a new one of the user's). A board that keeps none gets the project's and restarts (only a boot creates its devices), and so
  // does one whose new firmware does not run the profile an older one stored; once, until a board comes up with its profile running. The board profile mode's instance does it: its project is the profile.
  const [held, setHeld] = useState<BoardProfile | undefined>()
  const profileLatest = useRef({ project: profile.project, snapshot, board: profile.board, chip, boot, explain })
  profileLatest.current = { project: profile.project, snapshot, board: profile.board, chip, boot, explain }
  const profileProvisioned = useRef(false)
  // While packages are replaced the board starts without its profile: it is put back by that work, not as on a board that keeps none.
  const replacing = useRef(false)
  useEffect(() => {
    if (!connected || scope !== 'board' || replacing.current) return
    void (async () => {
      try {
        const before = profileLatest.current
        if (await boardHoldsJson(link, catalog, before.project)) {
          setHeld(undefined)
          setSynced(before.snapshot)
          // A new firmware, or a board whose packages went: without them its own devices are not there.
          const runs = await boardRunsProfile(link, catalog)
          const lacking = await packageWork(link, { names: packagesOf(before.project.devices.map((d) => d.type)), chip: before.chip, keep: 'all' })
          if (runs && !lacking) {
            profileProvisioned.current = false
            return
          }
          if (profileProvisioned.current) return
          setNote({ tone: 'info', text: runs
            ? 'The board lacks packages its profile needs: they are installed, then it restarts.'
            : 'The board has a new firmware: its profile is written again, then it restarts. Write the project again after that.' })
          await lacking?.run()
          profileProvisioned.current = true
          if (!runs) await writeBoardProfile(link, catalog, before.board, before.project, before.boot)
          await services.call('SYS', 'RESTART')
          return
        }
        const stored = await readBoardProfile(link, catalog)
        const now = profileLatest.current
        if (stored) {
          const loaded = withBoard(stored, profile.base)
          const text = serializeProfile(loaded)
          setSynced({ text })
          if (text === serializeProfile(now.project)) return setHeld(undefined)
          return setHeld(loaded)
        }
        const otherChip = await chipProblem(link, catalog, now.board, now.project)
        if (otherChip) return setNote({ tone: 'error', text: otherChip })
        if (profileProvisioned.current) return setNote({ tone: 'error', text: 'The board does not hold the profile written to it.' })
        setNote({ tone: 'info', text: 'The board keeps no profile: writing this one, it restarts to create its devices.' })
        await (await packageWork(link, { names: packagesOf(now.project.devices.map((d) => d.type)), chip: now.chip, keep: 'all' }))?.run()
        // Only now: a board that took nothing (its firmware is too old for packages) is given it again after its update.
        profileProvisioned.current = true
        await writeBoardProfile(link, catalog, now.board, now.project, now.boot)
        await services.call('SYS', 'RESTART')
        setSynced(now.snapshot)
      } catch (failure) {
        setNote({ tone: 'error', text: profileLatest.current.explain(failure) })
      }
    })()
    // Only when the link comes up: what else it uses is read from `profileLatest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected])
  useEffect(() => { if (!connected) setHeld(undefined) }, [connected])
  /** Installs packages that devices of the board are made of (the board profile's instance): the board restarts for it. */
  const installInUse = useCallback(async (packages: readonly string[], onProgress?: (share: number) => void) => {
    const { board: own, project: part, chip: on, boot: starts } = profileLatest.current
    const itsOwn = packagesOf(part.devices.map((d) => d.type)).some((name) => packages.includes(name))
    if (itsOwn && !(await boardHoldsJson(link, catalog, part))) throw new Error("The board's own devices use the package, and the board holds another profile than the project: write the profile on the Project page first.")
    replacing.current = true
    try {
      await replacePackages(link, catalog, {
        work: () => packageWork(link, { names: packages, chip: on }),
        ...(itsOwn ? { profile: { erase: () => eraseBoardProfile(link, catalog), write: () => writeBoardProfile(link, catalog, own, part, starts) } } : {}),
        ...(onProgress ? { onProgress } : {}),
      })
    } catch (failure) {
      // Whatever is left to put back, the next connection does.
      profileProvisioned.current = false
      throw failure
    } finally {
      replacing.current = false
    }
  }, [link, catalog])
  /** The board's profile and what differs from the project's, while they differ. */
  const mismatch = useMemo(() => {
    if (!held) return undefined
    const changes = profileDiff(profile.project, held, (type) => catalog.devices.get(type)?.label ?? type)
    return changes.length > 0 ? { board: held, changes } : undefined
  }, [held, profile.project, catalog])
  /** Makes the board's profile the project's (the library's entry that is it, else a new one of the user's). */
  const takeBoardProfile = useCallback(() => {
    if (!held) return
    profile.load(held)
    setHeld(undefined)
    setNote({ tone: 'info', text: `The project runs the board's profile now: ${held.name}.` })
  }, [held, profile])

  // A link that comes up or drops forgets the pins' states and what was wrong with the board.
  useEffect(() => {
    setPinKinds(new Map())
    setNote((n) => (n?.tone === 'error' ? undefined : n))
  }, [connected])
  const shownNote: DevicesNote | undefined = note
    ?? (mismatch && { tone: 'error', text: `The board holds another profile (${mismatch.board.name}): the Project page shows what differs.` })

  return {
    scope, project: project.project, view, locked: scope === 'board' && Boolean(profile.current.locked), catalog, board, services, lifecycle, connected, devices, selection, select, selectPin, clearPin, pinSelection, selectedDevice,
    live, ops, probe, isPresent, isInstalled, missingFor, install, uninstall, nameOf, pinName, explain, causeOf, packagesInUse, installInUse, interpreter, setPinAlias, pinKinds, setPinKind, resetPinKinds,
    updateDevice, addDevice, removeDevice, setDefaults, addAction, updateAction, removeAction,
    write: () => void write(), read: () => void read(), pending, problems, writtenProgram, writes, busy, note: shownNote, mismatch, takeBoardProfile,
  }
}

export type DevicesState = ReturnType<typeof useDevices>
