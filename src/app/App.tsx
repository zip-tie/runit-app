import { ArrowDown, ArrowLeftRight, ArrowUp, Bluetooth, BluetoothConnected, BluetoothOff, CheckCheck, CircleHelp, ClipboardPaste, Code2, Copy, Cpu, FolderOpen, HardDriveUpload, PanelLeft, Pause, PanelRight, Bug, Eye, FlaskConical, Pencil, Play, Redo2, RotateCw, ScrollText, SlidersHorizontal, SquareDashedMousePointer, Trash2, Undo2, Wifi, WifiOff, Workflow, Folder, RefreshCw, MonitorSmartphone, Cast, MonitorPlay } from 'lucide-react'
import { bundledServiceCatalog, mqttMac, RunitLink } from '@backend'
import type { LinkState } from '@backend'
import { ErrorToastProvider, HelpOverlay, MenuOption, OptionMenu, PanelHeader, ScreenNote, SegmentedSwitch, ToggleChip, useErrorToast } from '@ui/components'
import { resolveIcon } from '@ui/framework'
import workspaceSpec from './ui-specs/workspace.json'
import { usePersistedChoice, usePersistedFlag } from '@ui/hooks/useStorage'
import { DetailsPanel, ExplorerPanel, MainScreen, PanelToggle, ResizeHandle, WorkspaceShell } from '@ui/layout/WorkspaceLayout'
import { usePanels } from '@ui/layout/usePanels'
import { ConnectionPanel } from './connection/ConnectionPanel'
import type { LinkedRow } from './connection/ConnectionPanel'
import { useLink } from './connection/useLink'
import type { MqttSettings } from './connection/useLink'
import { canPause, useVm } from './useVm'
import { DebugPanel } from './run/DebugPanel'
import { useRunSettings } from './run/useRunSettings'
import { LiveContext } from './run/live'
import { ProjectScreen } from './project/ProjectScreen'
import { DEFAULT_PROJECT_MQTT, linksOf, withBoardEntry } from './project/projectFile'
import type { BoardLink, BoardPart } from './project/projectFile'
import { useBoardView, useProject } from './project/useProject'
import type { ProjectState } from './project/useProject'
import { isTextInputTarget, nextRedo, nextUndo, onlySteps } from './project/undoOrder'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { DevicesExplorer } from './devices/DevicesExplorer'
import { DevicesScreen } from './devices/DevicesScreen'
import { DeviceLifecycleButtons, DeviceTestPanel, PinPanel } from './devices/DeviceTestPanel'
import { useDevices } from './devices/useDevices'
import type { DeviceSelection } from './devices/useDevices'
import { deviceList, isBuiltinType, remoteDeviceOf } from './devices/devices'
import { storedBoard, useBoardProfile } from './devices/useBoardProfile'
import type { PartState } from './devices/useBoardProfile'
import { useProfileLibrary, useProfilesStored } from './devices/profileStore'
import { ProfileMismatch } from './devices/ProfileMismatch'
import { WriteProblems } from './devices/WriteProblems'
import { BoardProfileScreen } from './devices/BoardProfileScreen'
import { powerSettingsOf } from './settings/settings'
import { setProviderName, useBoardSettings } from './settings/useBoardSettings'
import { AppSettingsScreen } from './appSettings/AppSettingsScreen'
import { useAppPrefs } from './appSettings/AppPrefs'
import { READ_REPLACES, SettingsScreen, SettingsSection } from './settings/SettingsScreen'
import { FIRST_WAY_PROVIDER, MAX_WAY_PROVIDER } from './settings/gatt'
import { MqttChannelsSection } from './settings/MqttChannelsCard'
import { APP_TAB, BOARDS_TAB, CONNECTIONS_TAB, DISPLAY_TAB, I2C_TAB, interfaceTab, POWER_TAB, SPI_TAB, UART_TAB, WIFI_MQTT_TAB, PROJECT_TAB, ProjectTabs, projectSections, sectionsOn, sectionTab } from './project/ProjectTabs'
import { WifiMqttScreen } from './wifi/WifiMqttScreen'
import { DisplayScreen } from './display/DisplayScreen'
import { useRemotes } from './remote/useRemotes'
import type { RemotesState } from './remote/useRemotes'
import { AWAY_PLATFORM, farEnd, linkedBoardRow } from './remote/remote'
import { reachOf, routeOf, routesKey } from './remote/reach'
import type { Reach } from './remote/reach'
import { useRouting } from './routing/useRouting'
import { buildProviderRegistry } from './routing/providerRegistry'
import { ConnectionsScreen } from './routing/ConnectionsScreen'
import type { WiredConnections } from './routing/ConnectionsScreen'
import { uartProviderNames } from './routing/routing'
import { BoardsScreen } from './boards/BoardsScreen'
import { boardDevicesOf, boardNameOf, elsewhere, isKnownRemoteDevice, withBoardAliases, withLinkEnd } from './boards/boards'
import { InterfacesScreen } from './interfaces/InterfacesScreen'
import { freeCount } from './interfaces/interfaces'
import type { ControllerKind } from './interfaces/interfaces'
import { useBoards } from './boards/useBoards'
import type { LinkedBoard } from './boards/meet'
import { useConnectedBoard } from './boards/useConnectedBoard'
import type { ConnectedBoard } from './boards/useConnectedBoard'
import { renumberKeys, workspaceKeys } from './boards/workspaceKeys'
import type { WorkspaceKeys } from './boards/workspaceKeys'
import { clearConsole, CONSOLE_SHOWS, CONSOLE_TABS, consoleShown, ConsoleExplorer, ConsoleScreen } from './console/ConsoleScreen'
import type { ConsoleShow } from './console/ConsoleScreen'
import { ConsoleContext, useConsole } from './console/useConsole'
import type { ConsoleJumps } from './console/useConsole'
import { draftForVariable, findVariable, toPath } from '@engine'
import { useCode } from './code/useCode'
import { pathOf } from './code/variables'
import { VariableDetails, VariablesEditor } from './code/VariableScreen'
import { VariablesExplorer } from './code/VariablesExplorer'
import { projectDiagnostics, useBlocks } from './code/useBlocks'
import { BlockPalette } from './code/BlockPalette'
import { BlockDetails } from './code/BlockDetails'
import { BlocksList } from './code/BlocksList'
import { CanvasSurface } from './code/canvas/CanvasSurface'
import { PowerLive } from './power/PowerLive'
import { SafeStateButton, SafeStateNotice } from './SafeState'
import { PowerDisplayScreen } from './power/PowerDisplayScreen'
import { OtherProject } from './boards/OtherProject'
import { BoardIdQuestion } from './boards/BoardIdQuestion'
import { defaultReadings, readablePower } from './power/powerDisplay'
import type { CodeState } from './code/useCode'
import { useScreens } from './screens/useScreens'
import { SimulatedHardware } from './sim/SimulatedHardware'
import { rotationLabel, screensOf } from './screens/screens'
import { ScreensExplorer } from './screens/ScreensExplorer'
import { WidgetPalette } from './screens/WidgetPalette'
import { ScreenCanvas } from './screens/ScreenCanvas'
import { ScreenDataExplorer } from './screens/ScreenDataExplorer'
import { ScreenDetails } from './screens/ScreenDetails'
import { programScreens } from './screens/screenBindings'
import type { OtherProgram, ScreenSource } from './screens/screenBindings'
import { BoardTwins, withBoards } from './screens/boardTwins'
import type { TwinRequest } from './useVm'
import { NEEDS_BOARD } from './connection/needsBoard'

/** The screens, as tabs along the top of the left panel (the Console's on the right), loaded from `ui-specs/workspace.json`. */
type ViewName = 'Project' | 'Devices' | 'Code' | 'Screens' | 'Console'
const VIEWS = workspaceSpec.views.map((v) => ({
  name: v.name as ViewName,
  icon: resolveIcon(v.icon),
  title: v.title,
}))

/**
 * Code has two screens, switched by the first button of the action bar: the details (lists and forms) and the canvas (a drawing
 * of the blocks). Devices has the details only.
 */
const SCREEN_MODES = ['details', 'canvas'] as const
type ScreenMode = (typeof SCREEN_MODES)[number]

/** What the left panel of the Code view lists: the variables, or the block palette. */
const CODE_PALETTES = [['variables', 'Variables'], ['blocks', 'Blocks']] as const
type CodePalette = (typeof CODE_PALETTES)[number][0]
const SCREEN_PALETTES = [['widgets', 'Widgets'], ['screens', 'Screens'], ['vm', 'Variables']] as const
type ScreenPalette = (typeof SCREEN_PALETTES)[number][0]

/** The left panel's tabs. The Console is not among them: its tab is on the right of the frame (`ViewButton`), with its red dot. */
const LEFT_VIEWS = VIEWS.filter((v) => v.name !== 'Console')

/** One screen's tab. `unread`: the console's unread errors, a red dot that blinks in the icon's corner. */
function ViewButton({ name, selected, unread = 0, onSelect }: { name: ViewName; selected: boolean; unread?: number; onSelect: () => void }) {
  const { icon: Icon, title } = VIEWS.find((v) => v.name === name)!
  return (
    <button className={`view-tab ${selected ? 'selected' : ''}`.trim()} role="tab" aria-selected={selected} title={unread ? `${title}: ${unread} errors not read` : title} aria-label={title} onClick={onSelect}>
      <Icon aria-hidden="true" />
      {unread ? <span className="view-mark" aria-hidden="true" /> : null}
    </button>
  )
}

/** The left panel's tabs; in the board profile mode there is no program and no screens, so no Code and no Screens. */
/** The views the left panel's tabs offer: the board profile mode has no program, so no Code or Screens. */
const leftViews = (profile: boolean) => LEFT_VIEWS.filter(({ name }) => !profile || (name !== 'Code' && name !== 'Screens'))

function ViewTabs({ view, onView, profile }: { view: ViewName; onView: (view: ViewName) => void; profile: boolean }) {
  return (
    <div className="view-menu" role="tablist" aria-label="Current view">
      {leftViews(profile).map(({ name }) => <ViewButton key={name} name={name} selected={view === name} onSelect={() => onView(name)} />)}
    </div>
  )
}

/**
 * One of the two sub-cards of the card at the top of the Project view's left panel: the project itself
 * (a click opens its page, the list of projects) and its board profile (a click enters the board profile mode, on the profile's
 * page: the profile as a file). `selected`: its page is the one shown. `board`: in the view of another board of the project, its
 * name, a second line under the project's.
 */
function SummaryCard({ kind, name, board, selected, onOpen }: { kind: 'project' | 'profile'; name: string; board?: string; selected: boolean; onOpen: () => void }) {
  const profile = kind === 'profile'
  const Icon = profile ? Cpu : Folder
  return (
    <div className={`project-summary is-${kind} ${selected ? 'is-selected' : ''}`.trim()} role="button" tabIndex={0} aria-pressed={selected}
      aria-label={`${profile ? 'Board profile' : 'Project'}: ${name}${board ? `, ${board}` : ''}`} title={`${name}${board ? ` – ${board}` : ''}
${profile ? 'The board profile: what the board is (its devices, interfaces, display, power and connections)' : 'The project and the list of projects'}`}
      onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}>
      <PanelHeader icon={<Icon aria-hidden="true" />} title={board ? <span className="project-summary-two"><span>{name}</span><small>{board}</small></span> : name} />
    </div>
  )
}

/** How the connection button looks in each state of the link (colours: styles/status.css). */
const LINK_VIEW: Record<LinkState, { tone: string; Icon: typeof Bluetooth; title: string }> = {
  connected: { tone: 'status-ok', Icon: BluetoothConnected, title: 'Bluetooth: connected' },
  reconnecting: { tone: 'status-lost', Icon: BluetoothOff, title: 'Bluetooth: connection lost, reconnecting…' },
  connecting: { tone: 'status-warn', Icon: Bluetooth, title: 'Bluetooth: connecting…' },
  idle: { tone: 'status-warn', Icon: Bluetooth, title: 'Bluetooth: not connected' },
  closed: { tone: 'status-warn', Icon: BluetoothOff, title: 'Bluetooth: closed' },
}

const SIM_LINK_VIEW: Record<LinkState, { tone: string; Icon: typeof FlaskConical; title: string }> = {
  connected: { tone: 'status-ok', Icon: FlaskConical, title: 'Simulated board: connected' },
  reconnecting: { tone: 'status-lost', Icon: FlaskConical, title: 'Simulated board: connection lost, reconnecting…' },
  connecting: { tone: 'status-warn', Icon: FlaskConical, title: 'Simulated board: starting…' },
  idle: { tone: 'status-warn', Icon: FlaskConical, title: 'Simulated board: off' },
  closed: { tone: 'status-warn', Icon: FlaskConical, title: 'Simulated board: closed' },
}

const MQTT_LINK_VIEW: Record<LinkState, { tone: string; Icon: typeof Wifi; title: string }> = {
  connected: { tone: 'status-ok', Icon: Wifi, title: 'MQTT: session connected' },
  reconnecting: { tone: 'status-lost', Icon: WifiOff, title: 'MQTT: connection lost, reconnecting…' },
  connecting: { tone: 'status-warn', Icon: Wifi, title: 'MQTT: connecting…' },
  idle: { tone: 'status-warn', Icon: WifiOff, title: 'MQTT: not connected' },
  closed: { tone: 'status-warn', Icon: WifiOff, title: 'MQTT: closed' },
}

/**
 * The app: its connection to one board, the boards linked with that one (remote/), and a persistent workspace for each
 * board of the project. Every board's view is the same thing; which of them the app is connected to is told by the
 * board (boards/). Keeping all the workspaces mounted (the others hidden) preserves Watch Live subscriptions, VM state,
 * console logs, device selection and scroll/tabs across view switches.
 */
export function App() {
  return (
    <ErrorToastProvider>
      <AppContent />
    </ErrorToastProvider>
  )
}

/** A board the app can show: its id, its name, whether its link is up. */
interface BoardChoice {
  readonly id: number
  readonly name: string
  readonly ready: boolean
}

/** The link a board's view works over, and its state. */
interface Conn {
  readonly link: RunitLink
  readonly state: LinkState
}

const NO_VALUES: ReturnType<BoardTwins['shown']> = new Map()

function AppContent() {
  const { showError } = useErrorToast()
  const [auto, setAuto] = usePersistedFlag('runit.autoReconnect', true)
  // One project holds every board: a board's view edits its part of it (useProject.ts `useBoardView`).
  const project = useProject(showError)
  const { edit, editReported, current } = project
  const { boards, links, mqtt } = project.project
  const [picked, setPicked] = useState<number | undefined>()
  const shownBoard = boards.find((b) => b.id === picked) ?? boards[0]!
  const shown = shownBoard.id
  // The MQTT broker and its login are the project's, and the shown board's address names the topics of the session
  // Connect opens (connection/useLink.ts).
  const main = useLink(auto, useMemo<MqttSettings>(() => ({
    broker: mqtt ?? DEFAULT_PROJECT_MQTT,
    address: shownBoard.ble?.addr,
    name: shownBoard.name,
    setBroker: (patch) => edit((p) => ({ ...p, mqtt: { ...(p.mqtt ?? DEFAULT_PROJECT_MQTT), ...patch } }), 'mqtt'),
    setAddress: (address) => {
      const addr = mqttMac(address)?.toUpperCase().replace(/(..)(?=.)/g, '$1:')
      if (addr) edit((p) => withBoardEntry(p, shown, (b) => (b.ble?.addr === addr ? b : { ...b, ble: { addr, addrType: 0 } })), 'address')
    },
  }), [mqtt, shownBoard.ble?.addr, shownBoard.name, shown, edit]))
  const catalog = bundledServiceCatalog()
  const connected = useConnectedBoard(main, project, catalog, shown, setPicked)
  // Until it is known which board of the project the connected one is, nothing is linked through it nor remembered of
  // it.
  const mainState: LinkState = main.state === 'connected' && connected.board === undefined ? 'connecting' : main.state
  const editLinks = useCallback((change: (links: readonly BoardLink[]) => readonly BoardLink[]) => edit((p) => ({ ...p, links: change(p.links) }), 'links'), [edit])
  const onMet = useCallback((key: string, own: number) => editReported((p) => withLinkEnd(p, key, own)), [editReported])
  const remotes = useRemotes(main.link, mainState, connected.last, project.project, editLinks, onMet)
  // One workspace per board (boards/workspaceKeys.ts).
  const keys = useRef<WorkspaceKeys | undefined>(undefined)
  keys.current = workspaceKeys(keys.current, current, boards.map((b) => b.id), shown)
  const { renumber: renumberInProject } = project
  const { renumbered } = connected
  const renumber = useCallback((from: number, to: number) => {
    if (keys.current) keys.current = renumberKeys(keys.current, from, to)
    renumberInProject(from, to)
    renumbered(from, to)
    setPicked((p) => (p === from ? to : p))
  }, [renumberInProject, renumbered])
  const [boardsRefresh, setBoardsRefresh] = useState(0)
  const refreshBoards = useCallback(() => setBoardsRefresh((n) => n + 1), [])
  const { read: linked, ask: idQuestion } = useBoards(project, main.link, connected, remotes, catalog, renumber, boardsRefresh)
  const { board: own, last } = connected
  const show = useCallback((id: number) => {
    setPicked(id)
    if (id === own) refreshBoards()
  }, [own, refreshBoards])
  // What the view of a board opens on when another view leads there: a device of it, or the choice of one to add.
  const [opened, setOpened] = useState<{ readonly board: number; readonly selection: DeviceSelection } | undefined>()
  const openOn = useCallback((board: number, selection: DeviceSelection) => { setOpened({ board, selection }); show(board) }, [show])
  const onOpened = useCallback(() => setOpened(undefined), [])
  // The view of the connected board works over the app's own connection, one of a board linked with it over that link.
  // The others work on their part of the project alone, over a link that never opens: a Write needs the board.
  const away = useMemo(() => new RunitLink(AWAY_PLATFORM, { defs: main.link.defs }), [main.link])
  const place = last ?? shown
  const connOf = (id: number): Conn => {
    if (id === place) return { link: main.link, state: mainState }
    const remote = remotes.boards.find((r) => r.board === id)
    return remote ? { link: remote.link, state: remote.state } : { link: away, state: 'idle' }
  }
  const reach = reachOf(own, main.link, remotes.boards)
  const choices: BoardChoice[] = boards.length < 2 ? [] : boards.map((b) => ({ id: b.id, name: b.name, ready: connOf(b.id).state === 'connected' }))
  // The values of other boards' programs on a board's twin (boardTwins.ts).
  const twins = useMemo(() => new BoardTwins(), [])
  // The boards linked with the connected one, listed under it in the connection panel (one it is known which it is with
  // its id: a click shows it).
  const linkedRows = remotes.boards.map((r) => ({ key: r.key, state: r.state, ...(r.board !== undefined ? { board: r.board } : {}), ...linkedBoardRow(r.made, boardNameOf(project.project, r.board)) }))
  const [connectionOpen, setConnectionOpen] = useState(false)
  const common = {
    whole: project, connected, remotes, linked, reach, away, twins, choices, linkedRows, main, auto, onAuto: setAuto, connectionOpen, onConnectionOpen: setConnectionOpen,
    onShow: show, onOpenOn: openOn, onOpened, onLinkedWritten: refreshBoards,
  }
  return (
    <>
      {boards.map((b) => (
        <Workspace key={keys.current!.keys.get(b.id)} id={b.id} conn={connOf(b.id)} active={b.id === shown} {...(opened?.board === b.id ? { opened: opened.selection } : {})} {...common} />
      ))}
      {idQuestion && <BoardIdQuestion question={idQuestion} />}
      {connected.question && (
        <OtherProject name={connected.question.name} known={connected.question.known} open={project.project.name} onOpen={() => void connected.openTagged()}
          onKeep={connected.keepOpen} onDisconnect={() => void main.disconnect()} />
      )}
    </>
  )
}

/** The screens over one board of the project, by its own link. */
function Workspace({ id, whole, connected, remotes, linked, reach, away, twins, conn, choices, active, opened, main, linkedRows, connectionOpen, onConnectionOpen: setConnectionOpen, auto, onAuto, onShow, onOpenOn, onOpened, onLinkedWritten }: {
  /** Which board of the project it is. */
  id: number
  whole: ProjectState
  /** The board the app is connected to, its links to other boards, and those boards as last read. */
  connected: ConnectedBoard
  remotes: RemotesState
  linked: ReadonlyMap<string, LinkedBoard>
  /** The boards the app reaches now (remote/reach.ts), and the link that never opens, for one it does not. */
  reach: Reach
  away: RunitLink
  /**
   * The values of other boards' programs on a board's twin: the view of one board asks, the view of the other shows
   * them.
   */
  twins: BoardTwins
  conn: Conn
  /** The boards the header's button shows (none: the project has one). */
  choices: readonly BoardChoice[]
  active: boolean
  /** Opened from another board's view: what Devices shows, at once. */
  opened?: DeviceSelection
  onOpened: () => void
  main: ReturnType<typeof useLink>
  /** The boards linked with the connected one, as the connection panel lists them. */
  linkedRows: readonly LinkedRow[]
  /** The connection panel is the app's: it stays open while a connection brings another board's view up. */
  connectionOpen: boolean
  onConnectionOpen: (open: boolean) => void
  auto: boolean
  onAuto: (on: boolean) => void
  onShow: (board: number) => void
  /** Shows the view of `board`, its Devices on `selection`. */
  onOpenOn: (board: number, selection: DeviceSelection) => void
  /** A board linked with the connected one was written: what it holds is read again. */
  onLinkedWritten: () => void
}) {
  const { showError } = useErrorToast()
  const project = useBoardView(whole, id)
  const { link, state } = conn
  /** The app is connected to this board itself. */
  const direct = connected.board === id
  // The simulated board's hardware beside the device or the pin it belongs to.
  const simulated = (device: number, pin?: number) => (direct && main.hardware
    ? { above: <SimulatedHardware hardware={main.hardware} nameOf={devices.nameOf} device={device} {...(pin !== undefined ? { pin } : {})} /> }
    : {})
  /** Another board is connected: this one is told apart from it. */
  const behind = connected.board !== undefined && !direct
  /** It runs a power manager: read from the connected board; a linked one is taken to. */
  const powerRuns = !direct || connected.read?.power === true
  const { reason, board: myBoard, searching, bluetoothOff, available, scan, choose, cancelScan, connect, disconnect } = main
  const { theme } = useAppPrefs()
  const panels = usePanels()
  const runSettings = useRunSettings()
  const code = useCode(project)
  // The left panel's view (`leftView`, its tabs) and the centre's (`view`): what a link opens in another view (a Project page: an
  // interface, the display, a settings tab; a device, a pin, a block, a variable) shows in the centre alone (`centre`), the left panel
  // stays as it was; any click in it, or a view chosen, brings the centre back to the left panel's view.
  const [leftView, setLeftView] = usePersistedChoice<ViewName>('runit.shell.view', ['Project', 'Devices', 'Code', 'Screens', 'Console'], 'Project')
  const [centre, setCentre] = useState<ViewName | undefined>()
  const view: ViewName = centre ?? leftView
  const setView = useCallback((next: ViewName) => { setCentre(undefined); setLeftView(next) }, [setLeftView])
  /** `next` in the centre, the left panel kept in its view. */
  const showCentre = useCallback((next: ViewName) => setCentre(next === leftView ? undefined : next), [leftView])
  const [codeMode, setCodeMode] = usePersistedChoice<ScreenMode>('runit.code.mode', SCREEN_MODES, 'details')
  // The bug button's panel (debug) takes the right panel the way the connection does; one covers the other.
  const [debugOpen, setDebugOpen] = useState(false)
  const covered = connectionOpen || debugOpen
  // Help mode for this session: numbered notes over the fields and buttons of the screen (HelpOverlay).
  const [help, setHelp] = useState(false)
  const boardProfile = useBoardProfile(project, showError)
  // The aliases of other boards' devices get their board's profile and pin setup, so Code filters pins accurately.
  const library = useProfileLibrary()
  const profilesStored = useProfilesStored()
  /** What the user must know of what the app keeps: a project it could not open, changes it could not store. */
  const storageProblem = whole.problem ?? (profilesStored ? undefined : 'The board profiles are not stored: the storage of this app is full or cannot be written. Delete projects you no longer need.')
  const boardsOf = project.project.boards
  const remoteContext = useMemo(() => {
    const catalog = bundledServiceCatalog()
    return boardsOf.map((b) => {
      const board = storedBoard(b.part.profile, catalog)
      return { boardId: b.id, board, devices: deviceList(b.part, catalog, board) }
    })
    // A profile is an entry of the library.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardsOf, library])
  // The board's settings, read as soon as the link is up (the Project view's settings tabs show them).
  const boardSettings = useBoardSettings(link, state === 'connected', project, powerSettingsOf(project.project, boardProfile.board.power), showError, powerRuns)
  // Written with the project: the board names the project it runs, and which board of it it is (it opens when that
  // board connects).
  const projectName = whole.project.name
  const projectTag = useMemo(() => ({ project: whole.current, name: projectName, board: id }), [whole.current, projectName, id])
  const { onWritten } = connected
  const { refresh: refreshSettings } = boardSettings
  const foreign = direct && connected.foreign
  const connection = useMemo(() => ({
    foreign,
    onWritten: () => {
      if (direct) onWritten(projectTag, project.project.powerManager === true)
      else onLinkedWritten()
      void refreshSettings()
    },
  }), [foreign, direct, onWritten, onLinkedWritten, refreshSettings, projectTag, project.project.powerManager])
  // A device of another board is asked for on that board (remote/reach.ts). The link that never opens is no board's.
  if (link !== away) link.deviceRoute = (device) => routeOf(project.project.devices, link, reach, device)
  const routes = routesKey(project.project.devices, reach)
  const devices = useDevices({ link, linkState: state, project, view: project.project, profile: boardProfile, remoteContext, routes, ...(direct ? { onWriting: remotes.setWriting } : {}), onError: showError, tag: projectTag, connection })
  const validateProgram = useCallback(
    () => projectDiagnostics(code.engine.catalog, project.project, devices.devices, devices.live),
    [code.engine.catalog, project.project, devices.devices, devices.live],
  )
  const screens = useScreens(project, devices, showError, view === 'Screens', link, devices.writtenProgram)
  // The screens the program sets: this board's, and its values on the other boards' screens.
  const boundScreens = useMemo(() => programScreens(project.project), [project.project.id, project.project.screens, boardsOf])
  // What another board's twin asks of this program joins this board's own twin (undefined: neither).
  const asked = useSyncExternalStore(twins.onAsk, () => twins.asked(id))
  const twinRequest = useMemo<TwinRequest | undefined>(() => {
    const own = screens.twinRequest
    if (!asked) return own
    const trails = new Map(own?.trails)
    for (const [key, most] of asked.trails) trails.set(key, Math.max(most, trails.get(key) ?? 0))
    const written = own?.written ?? devices.writtenProgram
    return { sources: [...(own?.sources ?? []), ...asked.sources], trails, ...(written ? { written } : {}) }
  }, [screens.twinRequest, asked, devices.writtenProgram])
  const vm = useVm(link, state, project.project.program, runSettings.holdMs, showError, validateProgram, boundScreens, twinRequest, foreign ? undefined : devices.writtenProgram)
  useEffect(() => { twins.show(id, asked ? vm.live.screen : undefined) }, [twins, id, asked, vm.live.screen])
  useEffect(() => () => twins.show(id, undefined), [twins, id])
  const { boardAsks } = screens
  useEffect(() => {
    if (!active) return
    twins.ask(id, boardAsks)
    return () => twins.ask(id, undefined)
  }, [active, twins, id, boardAsks])
  const othersShow = useSyncExternalStore(twins.onShown, () => (boardAsks ? twins.shown() : NO_VALUES))
  const live = useMemo(() => (boardAsks ? { ...vm.live, screen: withBoards(vm.live.screen, othersShow) } : vm.live), [boardAsks, othersShow, vm.live])
  // The programs whose values this board's screens may show: those of the boards it is linked with, or may be.
  const { links } = project.project
  const others = useMemo<OtherProgram[]>(() => boardsOf.filter((b) => !elsewhere(links, id, b.id)).map((b) => ({ board: b.id, program: b.part.program, name: b.name })), [boardsOf, links, id])
  // The other boards' devices are in this board's part by themselves, as aliases (a section each in Devices): those of
  // each board's profile and part of the project, made with the board away or not, and those last read from it
  // (boards.ts `withBoardAliases`).
  const boardsKnown = JSON.stringify([id, links.map((l) => [l.from, l.to]), boardsOf.map((b) => [b.id, b.name, boardDevicesOf(b, remoteContext.find((r) => r.boardId === b.id)?.devices)])])
  const { editReported } = project
  const place = useRef({ view: project.project, context: remoteContext })
  place.current = { view: project.project, context: remoteContext }
  useEffect(() => {
    editReported((part) => withBoardAliases(part, place.current.view, devices.services.catalog, devices.board, place.current.context))
  }, [boardsKnown, editReported, devices.services.catalog, devices.board])
  /** The Devices view on `selection`, a Project tab: in the centre, the left panel kept in its view (`showCentre`). */
  const openDevice = useCallback((selection: DeviceSelection) => { showCentre('Devices'); devices.select(selection) }, [showCentre, devices.select])
  const openTab = (tab: string) => { showCentre('Project'); setProjectTab(tab) }
  useEffect(() => {
    if (!opened) return
    openDevice(opened)
    onOpened()
  }, [opened, openDevice, onOpened])
  // Opens a device of another board in that board's view (linked or not); false when the project has no such board.
  const openRemoteDevice = (boardId: number, remoteDeviceId: number): boolean => {
    if (!boardsOf.some((b) => b.id === boardId)) return false
    onOpenOn(boardId, { kind: 'device', id: remoteDeviceId })
    return true
  }
  // The board profile mode's Devices: the same Devices state over the board's profile alone.
  const profilePart: PartState = { project: boardProfile.project, edit: boardProfile.editPart }
  const boardEditor = useDevices({ link, linkState: state, project: profilePart, profile: boardProfile, scope: 'board', onError: showError })
  // A provider is called by the user's name, else (a framed UART's) by its device's.
  const providerNames = useMemo(() => ({ ...uartProviderNames(devices.devices), ...project.project.providerNames }), [devices.devices, project.project.providerNames])
  const routing = useRouting(link, state === 'connected', providerNames, showError)
  const providers = useMemo(() => buildProviderRegistry({ live: routing.snapshot.providers, project: project.project, devices: devices.devices }), [routing.snapshot.providers, project.project, devices.devices])
  const blocks = useBlocks(project, code.engine, devices, () => providers.freeFrom(FIRST_WAY_PROVIDER, MAX_WAY_PROVIDER))
  const [codePalette, setCodePalette] = usePersistedChoice<CodePalette>('runit.code.palette', CODE_PALETTES.map(([key]) => key), 'variables')
  const [screenPalette, setScreenPalette] = usePersistedChoice<ScreenPalette>('runit.screens.palette', SCREEN_PALETTES.map(([key]) => key), 'widgets')
  const [pickedScreenSource, setPickedScreenSource] = useState<ScreenSource | undefined>()
  // A variable picked in the centre (its entry) is what the right panel shows; one picked in the tree feeds the selected block's pins.
  const pickVariable: CodeState = { ...code, select: (id) => { blocks.select(undefined); code.select(id) } }
  // The variable picked in the tree, as a path: on the canvas a tap on a block offers its pins for it.
  const pickedDraft = code.selected ? draftForVariable(code.tree, code.selected.variable.id) : undefined
  const pickedPath = pickedDraft && toPath(pickedDraft)
  // The providers and sessions of each board linked with this one too, over that board's own link (Connections). A
  // provider's name there is an edit of that board's part, with that board's undo.
  const wired: WiredConnections[] = linksOf(links, id).flatMap((l) => {
    const board = boardsOf.find((b) => b.id === farEnd(l, id))
    if (!board) return []
    const at = reach.get(board.id)
    const editBoard = { edit: (change: (part: BoardPart) => BoardPart, key?: string) => whole.parts.edit(board.id, change, key) }
    return [{
      id: board.id, name: board.name, link: at?.link ?? away, connected: at !== undefined, project: board.part,
      devices: remoteContext.find((c) => c.boardId === board.id)?.devices ?? [], onName: (provider: number, name: string) => setProviderName(editBoard, provider, name),
    }]
  })
  const settingTabs = projectSections(boardSettings.sections, link.defs.keys.project)
  // The Project view opens on its landing page (the project); a board tab is a page reached from it, not remembered.
  const [projectTab, setProjectTab] = useState<string>(PROJECT_TAB)
  // The board profile mode (the board profile's card enters it, the project's leaves it; the frame in its colour): what the board is, apart from the project. Devices
  // is the profile's devices (only the board's own, no actions), Project its page (the profile as a file) and the board's tabs
  // (Display, Interfaces); no Code, no program, no project settings (Connections, Power). Read and Write act on the profile.
  const [profileMode, setProfileMode] = useState(false)
  const interfaceFree = { uart: freeCount(devices.catalog, devices.devices, project.project, 'uart', devices.board.platform), i2c: freeCount(devices.catalog, devices.devices, project.project, 'i2c', devices.board.platform), spi: freeCount(devices.catalog, devices.devices, project.project, 'spi', devices.board.platform) }
  const profileEdit = profileMode
  const ed = profileMode ? boardEditor : devices
  /** The selected device is an alias that would come back by itself. */
  const knownElsewhere = !profileMode && devices.selectedDevice !== undefined && isKnownRemoteDevice(project.project, devices.selectedDevice)
  // The result line: the shown editor's, else the profile editor's (Use the board's is offered outside the profile mode too).
  const barNote = ed.note ?? boardEditor.note
  /** The cards' click: the board profile mode on or off, on the page of what was clicked. */
  const openSummary = (profile: boolean) => {
    boardEditor.select(undefined)
    setProfileMode(profile)
    setProjectTab(PROJECT_TAB)
  }
  // One Undo / Redo, in the order the steps were made, over what the screens show: this board's part, the whole project
  // (its boards, links, names), the board profile and the unwritten board settings. The board profile mode shows the
  // profile, and of the project only which profile it is.
  const undoStores = profileMode
    ? [boardProfile, onlySteps(project, whole.histories.parts.get(id), (before, after) => before.profile !== after.profile)]
    : [project, whole, boardProfile, boardSettings.unwritten]
  const toUndo = nextUndo(undoStores)
  const toRedo = nextRedo(undoStores)
  const runUndo = () => toUndo?.undo()
  const runRedo = () => toRedo?.redo()
  // Ctrl+Z / Ctrl+Y (and Ctrl+Shift+Z) undo and redo in the active workspace; native text fields keep their own undo.
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      if (isTextInputTarget(event.target)) return
      const key = event.key.toLowerCase()
      if (key === 'z' && !event.shiftKey) { event.preventDefault(); runUndo() }
      else if (key === 'y' || (key === 'z' && event.shiftKey)) { event.preventDefault(); runRedo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  // A controller listed in Devices or Board profile is set on its Interfaces tab, a display on its own.
  // The row it was opened from stays marked while its page is in the centre.
  const [openedRow, setOpenedRow] = useState<{ readonly id: number; readonly tab: string } | undefined>()
  const openRow = (id: number, tab: string) => { devices.select(undefined); boardEditor.select(undefined); setOpenedRow({ id, tab }); openTab(tab) }
  const deviceRows = {
    ...(openedRow && view === 'Project' && projectTab === openedRow.tab ? { openedId: openedRow.id } : {}),
    onOpenInterface: (kind: ControllerKind, id: number) => openRow(id, interfaceTab(kind)),
    onOpenDisplay: (id: number) => openRow(id, DISPLAY_TAB),
  }
  const showView = (next: ViewName) => {
    if (next === 'Project' && view !== 'Project') setProjectTab(PROJECT_TAB)
    setView(next)
  }
  // The settings the open Project tab shows: a section's own tab, or those shown on Connections or Power, each under its name.
  const tabSettings = sectionsOn(settingTabs, projectTab)
  // The top bar's Read of the shown page alone (Connections: the live routing; a settings tab: its values).
  const [routingReads, setRoutingReads] = useState(0)
  const [wifiReads, setWifiReads] = useState(0)
  const pageSection = view === 'Project' && projectTab.startsWith('settings:') ? tabSettings[0] : undefined
  const pageRead = view === 'Project' && projectTab === CONNECTIONS_TAB
    ? { disabled: !routing.connected || !!routing.busy, run: () => { void routing.refresh(); void boardSettings.refreshMqttChannels(); setRoutingReads((n) => n + 1) } }
    : view === 'Project' && projectTab === WIFI_MQTT_TAB
    ? { disabled: state !== 'connected', run: () => setWifiReads((n) => n + 1) }
    : pageSection
    ? { disabled: !boardSettings.connected || boardSettings.busy !== undefined, run: () => boardSettings.read(pageSection) }
    : undefined
  // What the Live power display reads: the project's, else the board's default.
  const onBoard = useMemo(() => new Set([...devices.live].filter(([, d]) => d.state === 'present').map(([id]) => id)), [devices.live])
  const powerReadings = useMemo(() => readablePower(project.project.powerDisplay ?? defaultReadings(devices.board, project.project.powerManager === true), powerRuns && project.project.powerManager === true), [project.project.powerDisplay, project.project.powerManager, devices.board, powerRuns])
  // The board's logs and errors (Console view); the errors are also shown on what they are about (devices, pins, settings tabs).
  const board = useConsole(link, state, devices.interpreter, `runit.errors.seen.${id}`)
  const [consoleShow, setConsoleShow] = usePersistedChoice<ConsoleShow>('runit.console.show', CONSOLE_SHOWS, 'all')
  const [consoleSubject, setConsoleSubject] = useState<string | undefined>()
  const jumps: ConsoleJumps = {
    target: (ref) => {
      // An object of the program on the board that is a variable of the project: the Code view, with it selected.
      const found = board.interpreter.target(ref) as { kind?: string; variable?: string } | undefined
      if (found?.kind === 'variable' && found.variable !== undefined && findVariable(code.tree, found.variable)) {
        const id = found.variable
        return { kind: 'other', name: pathOf(code.tree, id) ?? id, open: () => { setProfileMode(false); showCentre('Code'); pickVariable.select(id) } }
      }
      // A block of the program: the Code view, with it selected.
      const block = found as { kind?: string; block?: string } | undefined
      if (block?.kind === 'block' && block.block !== undefined && blocks.program.blocks.some((b) => b.id === block.block)) {
        const id = block.block
        return { kind: 'other', name: blocks.nameOf(id), open: () => { setProfileMode(false); showCentre('Code'); blocks.select(id) } }
      }
      const remoteTarget = (boardId: number, devId: number) => {
        const boardLabel = boardNameOf(project.project, boardId) ?? `Board ${boardId}`
        const found = remoteDeviceOf(boardId, devId, remoteContext, boardsOf, devices.devices)
        const remoteDev = remoteContext.find((c) => c.boardId === boardId)?.devices.find((d) => d.id === devId)
        const alias = found?.alias
        const devLabel = found?.name ?? `Device ${devId}`
        const name = devLabel.startsWith(boardLabel) ? devLabel : `${boardLabel}: ${devLabel}`
        const open = () => {
          if (openRemoteDevice(boardId, devId)) return
          if (alias) { openDevice({ kind: 'device', id: alias.id }) }
        }
        return { name, remoteDev, alias, open }
      }
      const device = (id: number) => devices.devices.find((d) => d.id === id)
      if (ref.kind === 'device') {
        if (ref.scope?.kind === 'board') {
          const { name, open } = remoteTarget(ref.scope.id, ref.id)
          return { kind: 'device', name, open }
        }
        const d = device(ref.id)
        return d && { kind: 'device', name: d.name, open: () => { openDevice({ kind: 'device', id: d.id }) } }
      }
      if ((ref.kind === 'pin' || ref.kind === 'channel') && ref.scope?.kind === 'device') {
        if (ref.scope.scope?.kind === 'board') {
          const { name, remoteDev, alias, open } = remoteTarget(ref.scope.scope.id, ref.scope.id)
          const pinAlias = remoteDev?.pinAliases.get(ref.id) ?? alias?.pinAliases.get(ref.id)
          return ref.kind === 'pin'
            ? { kind: 'device', name, detail: pinAlias ? `#${ref.id} ${pinAlias}` : `#${ref.id}`, open }
            : { kind: 'device', name, detail: `Channel ${ref.id}`, open }
        }
        const d = device(ref.scope.id)
        if (!d) return undefined
        return ref.kind === 'pin'
          ? { kind: 'device', name: d.name, detail: devices.pinName(d.id, ref.id), open: () => { showCentre('Devices'); devices.selectPin(d.id, ref.id) } }
          : { kind: 'device', name: d.name, detail: `Channel ${ref.id}`, open: () => { openDevice({ kind: 'device', id: d.id }) } }
      }
      if (ref.kind === 'router_key') {
        if (ref.id === link.defs.keys.project) return { kind: 'settings', name: 'Project', open: () => { openTab(PROJECT_TAB) } }
        const s = settingTabs.find((t) => t.service.key === ref.id)
        return s && { kind: 'settings', name: s.title, open: () => { openTab(sectionTab(s)) } }
      }
      return undefined
    },
  }
  const pinContext = { devices: devices.devices, board: devices.board }
  const nameOf = (id: number) => devices.devices.find((d) => d.id === id)?.name ?? 'Board'
  const settingsCards = tabSettings.map((s) => <SettingsSection key={s.service.id} title={projectTab !== POWER_TAB} section={s} state={boardSettings} context={pinContext} nameOf={nameOf} registry={providers} />)
  // The Devices view's test panel: the selected device's operations, in the details panel while the connection is not open there.
  const testDevice = view === 'Devices' ? ed.selectedDevice : undefined
  const testId = testDevice?.id
  // The Code view's details panel: the selected block, else the selected variable.
  const codeBlock = view === 'Code' ? blocks.selected?.id : undefined
  const codeVariable = view === 'Code' && codeBlock === undefined ? code.selected?.variable.id : undefined
  // The Screens view's: the selected screen or widget.
  const screenObject = view === 'Screens' ? screens.selectedId : undefined
  const detailsKey = (testId !== undefined ? `device:${testId}` : undefined) ?? (codeBlock !== undefined ? `block:${codeBlock}` : codeVariable !== undefined ? `variable:${codeVariable}` : screenObject !== undefined ? `screen:${screenObject}` : undefined)
  // The details panel is open while it has something to show: a device or a variable chosen opens its panel (in place of the
  // connection panel), nothing left to show closes it.
  const showsNothing = !covered && detailsKey === undefined
  // On the Code canvas a selection opens nothing, so the canvas and the left panel never move under the pointer: the panel
  // follows the selection while it is open, and a double-click on a block or the toolbar's pencil opens it, or
  // hides it when it already shows that block (`toggleDetails`).
  const onCodeCanvas = view === 'Code' && codeMode === 'canvas'
  // The Screens view is a canvas too: the stage keeps its zoom while widgets are picked.
  const onCanvas = onCodeCanvas || view === 'Screens'
  const toggleDetails = (block?: string) => {
    const showing = panels.rightOpen && !covered && detailsKey !== undefined && (block === undefined || codeBlock === block)
    setConnectionOpen(false); setDebugOpen(false)
    panels.setRightOpen(!showing)
  }
  // A double-click on a screen's object opens its details: the press before it has selected it already, so a toggle would hide them.
  const openDetails = () => {
    setConnectionOpen(false); setDebugOpen(false)
    panels.setRightOpen(true)
  }
  useEffect(() => {
    if (detailsKey === undefined || onCanvas) return
    setConnectionOpen(false); setDebugOpen(false)
    panels.setRightOpen(true)
  }, [detailsKey])
  useEffect(() => {
    if (showsNothing) panels.setRightOpen(false)
  }, [showsNothing])
  // The connection panel stays open while another board's view comes up.
  useEffect(() => {
    if (active && connectionOpen) panels.setRightOpen(true)
  }, [active, connectionOpen])
  // A click in the Devices view's panel of the selected device brings its live test back in the right panel, over the connection
  // or the debug panel (a new selection does it by itself, above).
  const showDeviceTest = () => {
    if (testDevice === undefined || (panels.rightOpen && !covered)) return
    setConnectionOpen(false); setDebugOpen(false)
    panels.setRightOpen(true)
  }

  // The connection button is the app's, whichever board is shown: Bluetooth, MQTT or the simulated board.
  const { tone, Icon: LinkIcon, title: linkTitle } = main.transport === 'mqtt'
    ? MQTT_LINK_VIEW[main.state]
    : main.transport === 'sim' ? SIM_LINK_VIEW[main.state]
    : !available ? { tone: 'status-warn', Icon: BluetoothOff, title: 'This browser has no Web Bluetooth' }
    : bluetoothOff ? { tone: 'status-lost', Icon: BluetoothOff, title: "Bluetooth is off on this computer: turn it on (the board is looked for until then)" }
    : LINK_VIEW[main.state]
  // The details panel is open only while it has something to show (so far the connection panel); closing that collapses it.
  const closeDetails = () => {
    setConnectionOpen(false); setDebugOpen(false)
    panels.setRightOpen(false)
  }
  // A click outside the open right panel closes it, except in Devices and the board profile (the chosen device's test stays beside it); a menu,
  // a dialog or a grip is not outside. Listening on `click` (not `pointerdown`) ensures right-aligned buttons like Console's Clear / Remove
  // are never shifted out from under the pointer before `pointerup`.
  useEffect(() => {
    if (!active || !panels.rightOpen || view === 'Devices' || view === 'Screens') return
    const press = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('.right-panel, .panel-resize-handle, .dd-menu, [role="dialog"], [role="menu"], [role="listbox"]')) return
      closeDetails()
    }
    document.addEventListener('click', press, true)
    return () => document.removeEventListener('click', press, true)
  })
  const openConnection = () => {
    // Open over the test panel: closing it goes back to the test panel.
    if (connectionOpen && panels.rightOpen) return detailsKey !== undefined ? setConnectionOpen(false) : closeDetails()
    setDebugOpen(false)
    setConnectionOpen(true)
    panels.setRightOpen(true)
    frame.widenRight()
  }
  // The bug button: its panel opens in the right panel (a second press closes it, back to what was there).
  const openDebug = () => {
    if (debugOpen && panels.rightOpen) return detailsKey !== undefined ? setDebugOpen(false) : closeDetails()
    setConnectionOpen(false)
    setDebugOpen(true)
    panels.setRightOpen(true)
    frame.widenRight()
  }
  // Which board the app shows: with two boards the button switches between them, with more it lists them. Its colour:
  // the shown board's link (on the connected board, its links with every other one). The list opens under the button,
  // fixed to the window: the collapsed column clips what leaves it.
  const [boardMenu, setBoardMenu] = useState<{ readonly top: number; readonly right: number } | undefined>()
  const otherBoards = choices.filter((c) => c.id !== id)
  const ready = direct ? otherBoards.every((c) => c.ready) : state === 'connected'
  const remoteTone = ready ? 'status-ok' : state === 'reconnecting' ? 'status-lost' : 'status-warn'
  const shownName = project.project.name
  const connectedName = boardNameOf(whole.project, connected.board)
  useEffect(() => {
    if (!boardMenu) return
    const close = () => setBoardMenu(undefined)
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [boardMenu])
  const boardsButton = choices.length > 0 && (
    <span className="board-switch">
      <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
        className={`${remoteTone} ${behind ? 'selected' : ''}`.trim()} aria-label="Boards" aria-haspopup={choices.length > 2 ? 'listbox' : undefined} aria-expanded={choices.length > 2 ? !!boardMenu : undefined}
        data-help="Switches the app between the project's boards: each has its own view of its part of the project."
        title={choices.length > 2 ? `Showing ${shownName}: choose a board` : `Showing ${shownName}: show ${otherBoards[0]!.name}${otherBoards[0]!.ready ? ' (its link is up)' : ''}`}
        onClick={(event) => {
          if (choices.length > 2) {
            event.stopPropagation()
            const at = event.currentTarget.getBoundingClientRect()
            setBoardMenu(boardMenu ? undefined : { top: at.bottom + 4, right: window.innerWidth - at.right })
            return
          }
          onShow(otherBoards[0]!.id)
        }}>
        <ArrowLeftRight aria-hidden="true" />
      </button>
      {boardMenu && (
        <OptionMenu className="board-switch-menu" style={{ top: boardMenu.top, right: boardMenu.right }} aria-label="Board to show" onCancel={() => setBoardMenu(undefined)}>
          {choices.map((c) => (
            <MenuOption key={c.id} selected={c.id === id} title={c.id === connected.board ? 'The connected board' : c.ready ? undefined : 'Its link is not up'} onChoose={() => { setBoardMenu(undefined); onShow(c.id) }}>
              {c.name}
            </MenuOption>
          ))}
        </OptionMenu>
      )}
    </span>
  )
  const [mode, setMode] = [codeMode, setCodeMode]

  // The right toolbar. Open header: the safe stop, Run (Pause while the program runs), the eye, the bug, Write, the console and the
  // connection; outside the Code view of the program's buttons only Run / Pause, always in its place. Collapsed: the corner of the header is always
  // the connection; the column under it is Run / Pause, the eye, the bug, Write and the console, and the safe stop at its foot. The safe
  // stop is always there: a device moves without a program too, driven from its panel. Write sends the project to the board from every view; Read (into the project) stands before it in Devices and Project.
  const runButtons = (
    <>
      {profileMode ? null : vm.running ? (
        <button className="status-lost" aria-label="Pause" data-help="Pauses the program on the board; Run goes on from where it paused." disabled={!vm.canStop}
          title={!canPause(vm.stepping) ? 'The program is stepped: it waits for each step by itself (Debug, Continuous runs it on)' : vm.stale ? 'Pause the program: it changed, Run then loads the new one' : vm.real ? 'Pause the program on the board' : 'Pause (a simulation)'} onClick={() => void vm.stop()}>
          <Pause aria-hidden="true" />
        </button>
      ) : (
        <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
          className={vm.canRun ? 'status-ok' : ''} aria-label="Run" data-help="Loads the program into the board and runs it; while it runs, this is Pause." disabled={!vm.canRun}
          title={state !== 'connected' ? NEEDS_BOARD : vm.busy ? 'Wait for the last command to end' : 'Load the program into the board and run it'} onClick={() => void vm.run('run')}>
          <Play aria-hidden="true" />
        </button>
      )}
      {view === 'Code' && !profileMode && (<>
      <button className={vm.live.mode === 'live' ? 'selected' : ''} aria-label="Live view" aria-pressed={vm.live.mode === 'live'} data-help="Shows which blocks act and what the variables and the outputs hold, as it happens. On a running program it only starts watching it." disabled={!vm.canWatch}
        title={vm.live.mode === 'live' ? 'Watching the program live (press to stop watching; it keeps running)' : state !== 'connected' ? NEEDS_BOARD : vm.busy ? 'Wait for the last command to end' : vm.running && !vm.stale ? 'Watch the running program live' : 'Run the program and watch it live'} onClick={() => void vm.watchLive()}>
        <Eye aria-hidden="true" />
      </button>
      <button className={vm.live.mode === 'debug' || (debugOpen && panels.rightOpen) ? 'selected' : ''} aria-label="Debug" aria-pressed={debugOpen && panels.rightOpen} data-help="Debug: step by step or loop by loop, in slow motion, with every block's output."
        title="Debug: stepping, slow motion and every block's output" onClick={openDebug}>
        <Bug aria-hidden="true" />
      </button>
      </>)}
      {profileMode && (view === 'Devices' || view === 'Project') && (
        <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
        aria-label="Read the board profile" data-help="Reads the profile the board holds into the board profile mode, chosen in the profile list." title={state !== 'connected' ? NEEDS_BOARD : 'Read the profile the board holds (chosen in the profile list)'}
          className="profile-io" disabled={state !== 'connected' || ed.busy !== undefined} onClick={ed.read}>
          <span className="profile-io-icon" aria-hidden="true"><Cpu /><ArrowDown /></span>
        </button>
      )}
      <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
        aria-label={profileMode ? 'Write the board profile' : 'Write to the board'} data-help="Writes the project to the board: the settings it keeps, its devices, their start commands, the program and the actions. In the board profile mode: the board's profile, and the board restarts." title={state !== 'connected' ? NEEDS_BOARD : profileMode ? 'Write the board profile to the board (it restarts to create its devices)' : ed.problems.length > 0 ? `Write is refused until ${ed.problems.length === 1 ? 'a mistake' : `${ed.problems.length} mistakes`} of the project ${ed.problems.length === 1 ? 'is' : 'are'} fixed: the Project page lists ${ed.problems.length === 1 ? 'it' : 'them'}` : ed.pending ? 'Write to the board: there are changes to write (the devices, their start commands, the program and the actions)' : 'Write to the board: the devices, their start commands, the program and the actions (the stored project)'}
        className={profileMode ? 'profile-io' : ed.pending ? 'toolbar-pending' : undefined} disabled={state !== 'connected' || ed.busy !== undefined} onClick={ed.write}>
        {profileMode ? <span className="profile-io-icon" aria-hidden="true"><Cpu /><ArrowUp /></span> : <HardDriveUpload aria-hidden="true" />}
      </button>
    </>
  )
  // The right header's buttons in a row: the collapse toggle, the safe stop, runButtons, the console, the boards, the link.
  const shownRunButtons = profileMode ? (view === 'Devices' || view === 'Project' ? 2 : 1) : view === 'Code' ? 4 : 2
  const frame = panels.fit({
    leftButtons: leftViews(profileMode).length + 1,
    rightButtons: 4 + shownRunButtons + (choices.length > 0 ? 1 : 0),
    pills: (behind ? 1 : 0) + (profileMode ? 1 : 0),
  })
  /** Opens the left panel; where the window has no room for both, the right one closes for it. */
  const openLeft = () => {
    if (!frame.leftFits) closeDetails()
    panels.setLeftOpen(true)
  }
  const safeStopButton = (
    <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
      className="status-lost safe-stop" aria-label="Safe stop" title={vm.canSafeStop ? 'Safe stop: the board stops the program and switches off everything' : NEEDS_BOARD} disabled={!vm.canSafeStop} onClick={() => void vm.safeStop()}>
      <span className="safe-stop-label" aria-hidden="true">STOP</span>
    </button>
  )
  const linkButton = (
    <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
      className={`link-toggle ${tone} ${connectionOpen && panels.rightOpen ? 'selected' : ''}`} aria-label="Connection" data-help="The connection to the board: connect, scan for one, or switch to another." title={linkTitle} aria-pressed={connectionOpen && panels.rightOpen} onClick={openConnection}>
      <LinkIcon aria-hidden="true" />
    </button>
  )
  // The board holds another profile than the project's: what differs, and Write or take the board's (the Project landing page and
  // the board profile page).
  const mismatchNotice = boardEditor.mismatch && (
    <ProfileMismatch projectName={boardProfile.project.name} boardName={boardEditor.mismatch.board.name} changes={boardEditor.mismatch.changes}
      connected={state === 'connected' && boardEditor.busy === undefined} onWrite={boardEditor.write} onTake={boardEditor.takeBoardProfile} />
  )
  // Every mistake that keeps a Write off the board, before it is pressed (the same two pages).
  const problemsCard = ed.problems.length > 0 && <WriteProblems problems={ed.problems} />
  // The Console's tab, on the right beside Run: its red dot blinks while an error is not read.
  const consoleButton = (
    <ViewButton name="Console" selected={leftView === 'Console'} unread={board.unread()} onSelect={() => { setView('Console'); openLeft() }} />
  )

  return (
    <ConsoleContext.Provider value={{ console: board, jumps }}>
    <LiveContext.Provider value={live}>
    <WorkspaceShell hidden={!active} className={`theme-${theme} ${panels.resizing ? 'is-resizing' : ''} ${behind ? 'is-remote' : ''} ${profileMode ? 'is-profile' : ''}`}>
      <ExplorerPanel open={frame.leftShown} width={frame.left}>
        <div className="side-panel-header left-strip">
          {frame.leftShown && <ViewTabs view={leftView} onView={showView} profile={profileMode} />}
          <PanelToggle label={frame.leftShown ? 'Collapse left panel' : 'Expand left panel'} onToggle={() => (frame.leftShown ? panels.setLeftOpen(false) : openLeft())}
            onDrag={(x) => { if (!frame.leftShown) openLeft(); frame.dragLeft(x) }} onStart={() => panels.setResizing(true)} onEnd={() => panels.setResizing(false)}>
            <PanelLeft aria-hidden="true" />
          </PanelToggle>
        </div>
        {frame.leftShown
          ? (
            <div className="side-panel-body" onPointerDownCapture={() => setCentre(undefined)}>
              {leftView === 'Project'
                ? (
                  <>
                    <div className="project-cards">
                      <SummaryCard kind="project" name={projectName} {...(choices.length > 0 ? { board: shownName } : {})} selected={!profileMode && projectTab === PROJECT_TAB} onOpen={() => openSummary(false)} />
                      <SummaryCard kind="profile" name={boardProfile.project.name} selected={profileMode && projectTab === PROJECT_TAB} onOpen={() => openSummary(true)} />
                    </div>
                    <ProjectTabs sections={settingTabs} state={boardSettings} free={interfaceFree} tab={projectTab} onTab={setProjectTab} profile={profileMode} />
                  </>
                )
                : leftView === 'Code'
                ? (
                  <div className="code-left">
                    <div className="code-palette-switch"><SegmentedSwitch label="The left panel lists" value={codePalette} options={CODE_PALETTES} onChange={setCodePalette} /></div>
                    <div className="code-left-list">{codePalette === 'blocks' ? <BlockPalette blocks={blocks} /> : <VariablesExplorer code={code} />}</div>
                  </div>
                )
                : leftView === 'Screens'
                ? (
                  <div className="code-left">
                    <div className="code-palette-switch"><SegmentedSwitch label="The left panel lists" value={screenPalette} options={SCREEN_PALETTES} onChange={setScreenPalette} /></div>
                    <div className="code-left-list">
                      {screenPalette === 'vm'
                        ? <ScreenDataExplorer code={code} program={project.project.program} others={others} catalog={code.engine.catalog} picked={pickedScreenSource} onPick={setPickedScreenSource} />
                        : screenPalette === 'widgets' ? <WidgetPalette state={screens} /> : <ScreensExplorer state={screens} />}
                    </div>
                  </div>
                )
                : leftView === 'Devices' && profileMode
                ? <DevicesExplorer key="board-profile" state={boardEditor} {...deviceRows} />
                : leftView === 'Devices'
                ? <DevicesExplorer state={devices} onOpenRemoteDevice={openRemoteDevice} {...deviceRows} />
                : (
                  <div className="code-left">
                    <div className="code-palette-switch"><SegmentedSwitch label="What the console shows" value={consoleShow} options={CONSOLE_TABS} onChange={setConsoleShow} /></div>
                    <div className="code-left-list"><ConsoleExplorer state={board} jumps={jumps} subject={consoleSubject} onSubject={setConsoleSubject} /></div>
                  </div>
                )}
            </div>
          )
          : <div className="side-panel-icons"><ViewTabs view={leftView} onView={(next) => { showView(next); openLeft() }} profile={profileMode} /></div>}
      </ExplorerPanel>

      {frame.leftShown && (
        <ResizeHandle side="left" label="Resize left panel" width={frame.left} onStart={() => panels.setResizing(true)} onEnd={() => panels.setResizing(false)} onResize={frame.dragLeft} />
      )}

      <div className="center-column">
        <MainScreen
          label="Main screen"
          toolbar={
            <>
              {view === 'Code' && (
                // One button, a full touch target: it shows the screen it switches to.
                <button className="bar-mode-toggle" aria-label={mode === 'canvas' ? 'Show the details' : 'Show the canvas'} data-help="Switches between the lists and settings of this screen and its drawing." title={mode === 'canvas' ? 'Details: lists and settings' : 'Canvas: the drawing'} onClick={() => setMode(mode === 'canvas' ? 'details' : 'canvas')}>
                  {mode === 'canvas' ? <SlidersHorizontal aria-hidden="true" /> : <Workflow aria-hidden="true" />}
                </button>
              )}
              <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
                aria-label="Undo" data-help="Undoes the last change (Ctrl+Z)." title="Undo (Ctrl+Z)" disabled={!toUndo} onClick={runUndo}><Undo2 aria-hidden="true" /></button>
              <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
                aria-label="Redo" data-help="Redoes the change that was undone (Ctrl+Y)." title="Redo (Ctrl+Y)" disabled={!toRedo} onClick={runRedo}><Redo2 aria-hidden="true" /></button>
              {pageRead && (
                <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
                  aria-label="Read this page" data-help="Reads what this page shows from the board again." title={pageRead.disabled && state !== 'connected' ? NEEDS_BOARD : pageSection ? READ_REPLACES : 'Read this page from the board'} disabled={pageRead.disabled} onClick={pageRead.run}>
                  <RefreshCw aria-hidden="true" />
                </button>
              )}
              {(view === 'Devices' || view === 'Project') && (
                <>
                  {view === 'Devices' && (
                    <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
                      className="toolbar-danger" aria-label="Remove the device from the project" data-help="Removes the selected device from the project. It leaves the board at the next write." title={ed.locked ? 'The profile is locked: unlock it to remove a device' : knownElsewhere ? 'This device is on another board: remove it there or forget that board' : profileMode ? 'Remove the selected device from the board profile (it leaves the board at the next write)' : 'Remove the selected device from the project (it leaves the board at the next write)'}
                      disabled={!ed.selectedDevice || ed.selectedDevice.system || isBuiltinType(ed.selectedDevice.type) || knownElsewhere || ed.locked} onClick={() => ed.selectedDevice && ed.removeDevice(ed.selectedDevice.id)}>
                      <Trash2 aria-hidden="true" />
                    </button>
                  )}
                  {view === 'Devices' && <DeviceLifecycleButtons device={ed.selectedDevice} state={ed} />}
                </>
              )}
              {view === 'Code' && mode === 'canvas' && (
                <button aria-label="Select" data-help="The select tool: a drag on the canvas draws a box round blocks, as with Shift, instead of moving the canvas. Click again to move the canvas." title={blocks.selecting ? 'Select: drag a box round blocks (click to move the canvas again)' : 'Select: drag a box round blocks (or hold Shift)'}
                  className={blocks.selecting ? 'selected' : undefined} aria-pressed={blocks.selecting} onClick={() => blocks.setSelecting(!blocks.selecting)}>
                  <SquareDashedMousePointer aria-hidden="true" />
                </button>
              )}
              {view === 'Code' && (
                <button aria-label="Copy the selected blocks" data-help="Copies the selected blocks (Ctrl+C on the canvas does the same)." title="Copy the selected blocks (Ctrl+C)"
                  disabled={blocks.selectedIds.length === 0} onClick={blocks.copy}>
                  <Copy aria-hidden="true" />
                </button>
              )}
              {view === 'Code' && (
                <button aria-label="Paste the copied blocks" data-help="Pastes the copied blocks, a little further down and right each time (Ctrl+V on the canvas does the same)." title="Paste the copied blocks (Ctrl+V)"
                  disabled={!blocks.canPaste} onClick={blocks.paste}>
                  <ClipboardPaste aria-hidden="true" />
                </button>
              )}
              {view === 'Code' && (
                <button aria-label="Edit the selected block" data-help="Opens the details of the selected block (or variable) in the right panel, or hides them; a double-click on a block does the same." title="Edit: show or hide the details of the selection (double-click a block)"
                  className={panels.rightOpen && !covered && detailsKey !== undefined ? 'selected' : undefined} aria-pressed={panels.rightOpen && !covered && detailsKey !== undefined} disabled={detailsKey === undefined} onClick={() => toggleDetails()}>
                  <Pencil aria-hidden="true" />
                </button>
              )}
              {view === 'Code' && (
                <button className="toolbar-danger" aria-label="Remove the selected blocks" data-help="Removes the selected blocks from the program (Delete on the canvas does the same)." title="Remove the selected blocks (Delete)"
                  disabled={blocks.selectedIds.length === 0} onClick={() => blocks.remove(blocks.selectedIds)}>
                  <Trash2 aria-hidden="true" />
                </button>
              )}
              {view === 'Console' && (() => {
                const shown = consoleShown(board, jumps, consoleShow, consoleSubject)
                return (
                  <>
                  <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
                    aria-label="Mark all as read" data-help="Marks every error the console shows as read, so nothing blinks for them; they stay in the list." title="Mark the errors shown as read"
                    disabled={!shown.entries.some((e) => !e.read)} onClick={() => board.markRead({ ids: shown.entries.map((e) => e.id) })}>
                    <CheckCheck aria-hidden="true" />
                  </button>
                  <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
                    className="toolbar-danger" aria-label="Clear the console" data-help="Removes what the console shows: its errors and log lines." title="Clear: remove what is shown"
                    disabled={shown.entries.length === 0 && shown.lines.length === 0} onClick={() => clearConsole(board, jumps, consoleShow, consoleSubject)}>
                    <Trash2 aria-hidden="true" />
                  </button>
                  </>
                )
              })()}
              {view === 'Screens' && (
                <>
                  <button aria-label="Rotate display" data-help="Rotates the display by 90° clockwise for this project (0°, 90°, 180°, 270°). Saved with the project and applied on Write and Live."
                    title={!screens.display ? 'Turn the screen on in Project, Display first' : `Rotate display 90° (now ${rotationLabel(screens.rotation)})`} disabled={!screens.display} onClick={screens.rotate}>
                    <RotateCw aria-hidden="true" />
                  </button>
                  <button className={screens.live ? 'selected' : undefined} aria-label="Live on the board" aria-pressed={screens.live} data-help="Shows the design on the board's display as it is edited: the screen started afresh once, then only what changes. Write stores it to show at start."
                    title={!screens.canLive ? (state !== 'connected' ? NEEDS_BOARD : 'Turn the screen on in Project, Display first') : screens.live ? 'Live on the board (press to stop sending)' : 'Show the design on the board live'} disabled={!screens.canLive && !screens.live} onClick={screens.toggleLive}>
                    <Cast aria-hidden="true" />
                  </button>
                  <button className={screens.twin ? 'selected' : undefined} aria-label="Mirror the board's display" aria-pressed={screens.twin} data-help="Shows what the board's display shows, read only: the screen the board has on it and the program's values in its widgets (asked for only while this view is open). Live, which sends the design to the board, turns it off."
                    title={!screens.canLive && !screens.twin ? (state !== 'connected' ? NEEDS_BOARD : 'Turn the screen on in Project, Display first') : screens.twin ? "Mirroring the board's display (press to edit the design again)" : "Mirror the board's display: its screen and the program's values"} disabled={!screens.canLive && !screens.twin} onClick={screens.toggleTwin}>
                    <MonitorPlay aria-hidden="true" />
                  </button>
                  <button aria-label="Edit the selected object" data-help="Opens the details of the selected screen or widget in the right panel, or hides them; a double-click on it does the same." title="Edit: show or hide the details of the selection (double-click it)"
                    className={panels.rightOpen && !covered && detailsKey !== undefined ? 'selected' : undefined} aria-pressed={panels.rightOpen && !covered && detailsKey !== undefined} disabled={detailsKey === undefined} onClick={() => toggleDetails()}>
                    <Pencil aria-hidden="true" />
                  </button>
                  <button className="toolbar-danger" aria-label="Remove the selected object" data-help="Removes the selected screen or widget with everything inside it (Delete on the canvas does the same)." title="Remove the selection (Delete)"
                    disabled={screens.selected === undefined} onClick={() => screens.selected && screens.remove(screens.selected.id)}>
                    <Trash2 aria-hidden="true" />
                  </button>
                  <span className="screens-tabs" role="tablist" aria-label="Screens" data-help="The project's screens: a click shows one on the canvas.">
                    {screensOf(screens.screens).map((s) => (
                      <ToggleChip key={s.id} role="tab" aria-selected={screens.shown?.id === s.id} selected={screens.shown?.id === s.id} disabled={screens.twinOn} title={screens.twinOn ? 'The board picks the screen while its display is mirrored' : `Show ${s.name}`} onClick={() => screens.select(s.id)}>{s.name}</ToggleChip>
                    ))}
                  </span>
                </>
              )}
              {behind && (
                <button // ui-raw: an icon of the shell's toolbar, which styles its own buttons
                  className="remote-mark" aria-label={`Showing board ${shownName}: go to ${connectedName}, the connected board`} data-help="This view is not of the board the app is connected to: everything here is this board's, reached through the connected one while the two are linked. A click goes to the connected board."
                  title={`Everything here is ${shownName}. The app is connected to ${connectedName}: click to show it`} onClick={() => onShow(connected.board!)}>
                  <ArrowLeftRight aria-hidden="true" /><span>Board</span><b>{shownName}</b>
                </button>
              )}
              {profileMode && <span className="profile-mark" title="What the board is, apart from the project: Write writes the profile">Board profile</span>}
              <span className="toolbar-spacer" />
              {ed.busy && <span className="bar-note" role="status">{ed.busy.step}… {ed.busy.done}/{ed.busy.total}</span>}
              {storageProblem && <span className="bar-note is-error" role="status" title={storageProblem}>{storageProblem}</span>}
              {!ed.busy && barNote && <span className={`bar-note ${barNote.tone === 'error' ? 'is-error' : ''}`.trim()} role="status" title={barNote.text}>{barNote.text}</span>}
              {vm.progress && <span className="bar-note" role="status">{vm.progress}</span>}
              {view === 'Screens' && screens.twinProblem && <span className="bar-note is-error" role="status" title={screens.twinProblem}>{screens.twinProblem}</span>}
              {view === 'Screens' && screens.liveBusy && <span className="bar-note" role="status">Sending to the board…</span>}
              {view === 'Project' && projectTab === CONNECTIONS_TAB && !routing.connected && <span className="bar-note" title="Connect the board to see and change live routing.">Offline: connect to see live routing</span>}
              <button className={`help-toggle ${help ? 'selected' : ''}`.trim()} aria-label="Help" aria-pressed={help} title={help ? 'Hide the help' : 'Help: outlines on the fields and buttons of this screen, a click shows what each does'} onClick={() => setHelp(!help)}>
                <CircleHelp aria-hidden="true" />
              </button>
            </>
          }
        >
          {view === 'Console'
            ? <ConsoleScreen state={board} jumps={jumps} show={consoleShow} subject={consoleSubject} onSubject={setConsoleSubject} />
            : view === 'Devices' && profileMode
            ? <div className="devices-focus" onClick={showDeviceTest}><DevicesScreen state={boardEditor} /></div>
            : view === 'Devices'
            ? <div className="devices-focus" onClick={showDeviceTest}><DevicesScreen state={devices} onOpenRemoteDevice={openRemoteDevice} onOpenBoards={() => { openTab(BOARDS_TAB) }} /></div>
            : view === 'Code' && mode === 'details'
            ? (codePalette === 'blocks' ? <BlocksList blocks={blocks} /> : <VariablesEditor code={pickVariable} />)
            : view === 'Screens'
            ? <ScreenCanvas state={screens} program={project.project.program} others={others} catalog={code.engine.catalog} onOpenDisplay={() => openTab(DISPLAY_TAB)} onOpenDetails={openDetails} />
            : view === 'Code'
            ? <CanvasSurface blocks={blocks} picked={pickedPath} onPickedUsed={() => code.select(undefined)} onToggleDetails={toggleDetails} />
            : view === 'Project' && projectTab === APP_TAB
              ? <AppSettingsScreen />
            : view === 'Project' && (projectTab === UART_TAB || projectTab === I2C_TAB || projectTab === SPI_TAB)
              ? <InterfacesScreen key={projectTab} kind={projectTab === UART_TAB ? 'uart' : projectTab === I2C_TAB ? 'i2c' : 'spi'} project={project} profile={boardEditor} devices={devices} link={link} connected={state === 'connected'}
                  {...(profileMode ? { inProfile: boardProfile } : {})}
                  onOpenDevice={(id) => {
                    const target = devices.devices.find((d) => d.id === id)
                    if (target?.type?.contracts.includes('DISPLAY')) { openTab(DISPLAY_TAB); return }
                    openDevice({ kind: 'device', id })
                  }}
                  remotes={remotes} />
            : view === 'Project' && projectTab === POWER_TAB
              ? <PowerDisplayScreen
                  running={powerRuns}
                  onRunning={(running) => { if (direct) connected.onPowerRuns(running) }}
                  project={project}
                  services={devices.services}
                  board={devices.board}
                  devices={devices.devices}
                  connected={state === 'connected'}
                  settings={settingsCards}
                  settingsBusy={boardSettings.busy !== undefined}
                  onReadSettings={tabSettings[0] ? () => boardSettings.read(tabSettings[0]) : undefined}
                  onRefreshSettings={() => boardSettings.refresh()}
                  explain={devices.explain}
                />
            : view === 'Project' && projectTab === DISPLAY_TAB
              ? <DisplayScreen devices={profileMode ? boardEditor : devices} owner={profileMode ? profilePart : project} profileMode={profileMode} locked={profileMode && boardProfile.current.locked} />
            : view === 'Project' && projectTab.startsWith('settings:') && tabSettings[0]
              ? <SettingsScreen section={tabSettings[0]} state={boardSettings} context={pinContext} nameOf={nameOf} registry={providers} />
            : projectTab === CONNECTIONS_TAB
                ? <ConnectionsScreen registry={providers} routing={routing} onName={(id, name) => setProviderName(project, id, name)}
                    settings={<>{settingsCards}<MqttChannelsSection state={boardSettings} registry={providers} onAfterApply={routing.refresh} /></>}
                    wired={wired} refresh={routingReads} />
                : projectTab === WIFI_MQTT_TAB
                ? <WifiMqttScreen link={link} catalog={devices.services.catalog} connected={state === 'connected'} main={main} direct={direct}
                    wifi={project.project.wifi} onWifi={(wifi) => project.edit((p) => ({ ...p, wifi }), 'wifi')} refresh={wifiReads} />
                : projectTab === BOARDS_TAB
                ? <BoardsScreen
                    project={project}
                    connected={connected}
                    remotes={remotes}
                    linked={linked}
                    reach={reach}
                    connection={main}
                    catalog={devices.catalog}
                    onOpenBoard={onShow}
                    onOpenOn={onOpenOn}
                  />
                : profileMode
                ? <BoardProfileScreen profile={boardProfile} notice={<>{mismatchNotice}{problemsCard}</>} />
                : <ProjectScreen project={project} onOpenBoard={onShow} notice={<>{storageProblem && <ScreenNote>{storageProblem}</ScreenNote>}{mismatchNotice}{problemsCard}</>} />}
        </MainScreen>
      </div>

      {panels.rightOpen && (
        <ResizeHandle side="right" label="Resize right panel" width={frame.right} onStart={() => panels.setResizing(true)} onEnd={() => panels.setResizing(false)} onResize={frame.dragRight} />
      )}

      <DetailsPanel open={panels.rightOpen} className={vm.safe ? 'is-safe-state' : undefined} style={panels.rightOpen ? { width: frame.right } : undefined}>
        <div className="side-panel-header right-header">
          {panels.rightOpen
            ? (
              <>
                <PanelToggle label="Collapse right panel" onToggle={closeDetails} onDrag={frame.dragRight} onStart={() => panels.setResizing(true)} onEnd={() => panels.setResizing(false)}>
                  <PanelRight aria-hidden="true" />
                </PanelToggle>
                <div className="header-icons">{safeStopButton}{runButtons}{consoleButton}{boardsButton}{linkButton}</div>
              </>
            )
            : linkButton}
        </div>
        {panels.rightOpen
          ? (
            <div className="side-panel-body">
              {vm.safe && (
                <SafeStateNotice safe={vm.safe} faultLatched={vm.board?.faultLatched ?? false} faultDevice={vm.board?.faultDevice === undefined ? undefined : devices.nameOf(vm.board.faultDevice)}
                  busy={vm.busy || state !== 'connected'} programReady={vm.real} onLeave={() => void vm.leaveSafe()} onAckFault={() => void vm.ackFault()} />
              )}
              <PowerLive onBoard={onBoard} layout="row" services={devices.services} devices={devices.devices} readings={powerReadings} connected={state === 'connected'} />
              {!covered && testDevice && (ed.pinSelection?.device === testDevice.id
                ? <PinPanel key={`${profileMode ? 'board' : 'app'}:${testDevice.id}/${ed.pinSelection.pin}`} device={testDevice} pin={ed.pinSelection.pin} state={ed} {...simulated(testDevice.id, ed.pinSelection.pin)} />
                : <DeviceTestPanel key={`${profileMode ? 'board' : 'app'}:${testDevice.id}`} device={testDevice} state={ed} {...simulated(testDevice.id)} />)}
              {!covered && codeBlock !== undefined && <BlockDetails key={codeBlock} blocks={blocks} code={code} />}
              {!covered && codeVariable !== undefined && <VariableDetails code={code} />}
              {!covered && screenObject !== undefined && <ScreenDetails state={screens} program={project.project.program} others={others} catalog={code.engine.catalog} picked={pickedScreenSource} />}
              {debugOpen && !connectionOpen && <DebugPanel settings={runSettings} canStart={vm.canWatch} stale={vm.stale} running={vm.running} stepping={vm.stepping} watching={vm.live.mode === 'debug'} {...(vm.progress ? { progress: vm.progress } : {})}
                {...(state !== 'connected' ? { why: 'Connect the board to debug the program.' } : {})}
                onStart={() => void vm.run('debug', runSettings.slow, runSettings.stepping, runSettings.stepMs)} onStepping={(how) => void vm.control(how === 'continuous' ? 'normal' : how === 'loop' ? 'scan' : 'block')}
                onNext={() => void vm.control(vm.stepping === 'step' ? 'next' : 'once')} onRewind={() => void vm.control('restart')} onSlow={(f) => void vm.slowTo(f, runSettings.stepMs)} onStepMs={(ms) => void vm.slowTo(runSettings.slow, ms)} />}
              {connectionOpen && <ConnectionPanel main={main} {...(connected.board !== undefined && connectedName ? { own: { board: connected.board, name: connectedName } } : {})} linked={linkedRows} shown={id} onShow={onShow} auto={auto} onAuto={onAuto} nameOf={direct ? devices.nameOf : () => undefined} />}
            </div>
          )
          : <div className="side-panel-icons">{boardsButton}{runButtons}{consoleButton}<PowerLive onBoard={onBoard} layout="column" services={devices.services} devices={devices.devices} readings={powerReadings} connected={state === 'connected'} /><div className="safe-stop-dock">{vm.safe && <SafeStateButton safe={vm.safe} onOpen={() => { setDebugOpen(false); setConnectionOpen(true); panels.setRightOpen(true) }} />}{safeStopButton}</div></div>}
      </DetailsPanel>
      <HelpOverlay on={help} />
    </WorkspaceShell>
    </LiveContext.Provider>
    </ConsoleContext.Provider>
  )
}
