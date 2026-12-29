import { ArrowLeftRight, CircleHelp, Search, PanelLeft, PanelRight, Redo2, SlidersHorizontal, Trash2, Undo2, Workflow, RefreshCw } from 'lucide-react'
import { bundledServiceCatalog, getRuntimeBundle, mqttMac, RunitLink } from '@backend'
import type { CatalogEntry, LinkState } from '@backend'
import { ErrorToastProvider, HelpOverlay, ScreenNote, SegmentedSwitch, useErrorToast } from '@ui/components'
import type { Viewport } from '@ui/canvas/geometry'
import { usePersistedChoice, usePersistedFlag } from '@ui/hooks/useStorage'
import { DetailsPanel, ExplorerPanel, MainScreen, PanelToggle, ResizeHandle, WorkspaceShell } from '@ui/layout/WorkspaceLayout'
import { usePanels } from '@ui/layout/usePanels'
import { ConnectionPanel } from './connection/ConnectionPanel'
import type { LinkedRow } from './connection/ConnectionPanel'
import { useLink } from './connection/useLink'
import { FirmwareScreen } from './firmware/FirmwareScreen'
import { useFirmware } from './firmware/useFirmware'
import { desktop } from './desktop'
import { PagesFrame } from './pages/PagesFrame'
import { pages } from './pages/pages'
import { WindowControls } from './WindowControls'
import { DocsExplorer } from './docs/DocsExplorer'
import { DocsScreen } from './docs/DocsScreen'
import { useDocs } from './docs/useDocs'
import { LibraryExplorer } from './library/LibraryExplorer'
import { LibraryScreen } from './library/LibraryScreen'
import type { LibraryScreenProps } from './library/LibraryScreen'
import { useLibraryState } from './library/libraryStore'
import { withPackagesUsed } from './library/projectPackages'
import { useBoardPackages } from './library/useBoardPackages'
import { useLibrary } from './library/useLibrary'
import type { MqttSettings } from './connection/useLink'
import { useVm } from './useVm'
import { DebugPanel } from './run/DebugPanel'
import { useRunSettings } from './run/useRunSettings'
import { LiveContext } from './run/live'
import { ProjectScreen } from './project/ProjectScreen'
import { DEFAULT_PROJECT_MQTT, withBoardEntry } from './project/projectFile'
import type { BoardLink } from './project/projectFile'
import { useBoardView, useProject } from './project/useProject'
import type { ProjectState } from './project/useProject'
import { isTyping, nextRedo, nextUndo, onlySteps } from './project/undoOrder'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { DevicesExplorer } from './devices/DevicesExplorer'
import { DevicesScreen } from './devices/DevicesScreen'
import { DeviceLifecycleButtons, DeviceTestPanel, PinPanel } from './devices/DeviceTestPanel'
import { useDevices } from './devices/useDevices'
import type { DeviceSelection } from './devices/useDevices'
import type { DeviceInfo } from './devices/devices'
import { deviceList, isBuiltinType, pinAbout, remoteDeviceOf } from './devices/devices'
import { storedBoard, useBoardProfile } from './devices/useBoardProfile'
import type { PartState } from './devices/useBoardProfile'
import { useProfileLibrary, useProfilesStored } from './devices/profileStore'
import { ProfileMismatch } from './devices/ProfileMismatch'
import { WriteProblems } from './devices/WriteProblems'
import { BoardProfileScreen } from './devices/BoardProfileScreen'
import { powerSettingsOf } from './settings/settings'
import { setProviderName, useBoardSettings } from './settings/useBoardSettings'
import { AppSettingsScreen } from './appSettings/AppSettingsScreen'
import { Prefs, useAppPrefs } from './appSettings/AppPrefs'
import { READ_REPLACES, SettingsScreen, SettingsSection } from './settings/SettingsScreen'
import { FIRST_WAY_PROVIDER, MAX_WAY_PROVIDER } from './settings/gatt'
import { MqttChannelsSection } from './settings/MqttChannelsCard'
import { mqttChannelsKey } from './settings/mqttChannels'
import { APP_TAB, BLUETOOTH_TAB, BOARDS_TAB, DISPLAY_TAB, FIRMWARE_TAB, I2C_TAB, interfaceTab, POWER_TAB, SPI_TAB, UART_TAB, WIFI_MQTT_TAB, PROJECT_TAB, ProjectTabs, projectSections, projectTabs, sectionsOn } from './project/ProjectTabs'
import { WifiMqttScreen } from './wifi/WifiMqttScreen'
import { DisplayScreen } from './display/DisplayScreen'
import { useLinkedBoards } from './linkedBoards/useLinkedBoards'
import type { LinkedBoardsState } from './linkedBoards/useLinkedBoards'
import { AWAY_PLATFORM, linkedBoardRow } from './linkedBoards/linkedBoards'
import { reachOf, routeOf, routesKey } from './linkedBoards/reach'
import type { Reach } from './linkedBoards/reach'
import { useRouting } from './routing/useRouting'
import { buildProviderRegistry } from './routing/providerRegistry'
import { BluetoothScreen } from './routing/BluetoothScreen'
import { ConnectionCard, OtherProviders } from './routing/ConnectionCards'
import { ownProvider, PROV_TYPE } from './routing/routing'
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
import { CountersSection } from './console/CountersSection'
import { ConsoleContext, useConsole } from './console/useConsole'
import { consoleJumps } from './console/jumps'
import { draftForVariable, toPath } from '@engine'
import type { Project } from '@engine'
import { useCode } from './code/useCode'
import { UsedIds } from './code/usedIds'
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
import { boardTabs, changeView, chooseView, closeBoard, closeView, noTabs, openedWith, renumberTabs, shownView, viewTabs, withBoardTab, withViewTab } from './boards/boardTabs'
import type { OpenedTabs, ViewTab } from './boards/boardTabs'
import { BoardIdQuestion } from './boards/BoardIdQuestion'
import { defaultReadings, readablePower } from './power/powerDisplay'
import type { CodeState } from './code/useCode'
import { useScreens } from './screens/useScreens'
import { useSimDisplay } from './sim/DisplayPicture'
import { DeviceWiringCard } from './wiring/DeviceWiringCard'
import { useDesk } from './wiring/useDesk'
import type { Desk } from './wiring/useDesk'
import { useWiring } from './wiring/useWiring'
import { WiringCanvas } from './wiring/WiringCanvas'
import { SimulatedHardware } from './sim/SimulatedHardware'
import { noPictureText } from './sim/simView'
import { RemoteDetails } from './remote/RemoteDetails'
import { RemoteGrid } from './remote/RemoteGrid'
import { RemotePalette } from './remote/RemotePalette'
import { useRemoteDrive, useRemotePanel, useRemoteWriter, useWidgetLibrary } from './remote/useRemote'
import { useFullscreen } from './remote/useFullscreen'
import { useRestBoard, useRestRequest } from './remote/useRestBoard'
import { FindPanel } from './find/FindPanel'
import type { FindKept } from './find/FindPanel'
import type { FindSources, Lists } from './find/places'
import { ScreensExplorer } from './screens/ScreensExplorer'
import { WidgetPalette } from './screens/WidgetPalette'
import { BoardPicture } from './screens/BoardPicture'
import { ScreenCanvas } from './screens/ScreenCanvas'
import { ScreenDataExplorer } from './screens/ScreenDataExplorer'
import { ScreenDetails } from './screens/ScreenDetails'
import { missingScreensNote, programScreens } from './screens/screenBindings'
import type { OtherProgram, ScreenSource } from './screens/screenBindings'
import { BoardTwins, withBoards } from './screens/boardTwins'
import type { TwinRequest } from './useVm'
import { NEEDS_BOARD } from './connection/needsBoard'
import { BoardSwitch } from './shell/BoardSwitch'
import type { BoardChoice } from './shell/BoardSwitch'
import { linkView } from './shell/linkView'
import { RunButtons } from './shell/RunButtons'
import { SummaryCard } from './shell/SummaryCard'
import { ToolbarButton } from './shell/ToolbarButton'
import { actionsOf, chordOf, isBare, keepKeys, keysAreTaken, nextOf, useAppKeys, withKeys } from './shell/keys'
import { leftViews, RIGHT_VIEWS, VIEW_NAMES, ViewButton, ViewTabs } from './shell/ViewTabs'
import type { ViewName } from './shell/ViewTabs'
import { CodeTools, ConsoleTools, DocsTools, RemoteBar, RemoteTools, ScreensTools, WiringTools } from './shell/ViewTools'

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

/**
 * The app: its connection to one board, the boards linked with that one (linkedBoards/), and a persistent workspace for each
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

/** The link a board's view works over, and its state. */
interface Conn {
  readonly link: RunitLink
  readonly state: LinkState
}

/** What the view of a board opens on: a device, the choice of one to add; `onDesk`: on the canvas of all the boards, with none selected too. */
interface OpenedOn {
  readonly selection?: DeviceSelection
  readonly onDesk?: true
}

const NO_VALUES: ReturnType<BoardTwins['shown']> = new Map()

function AppContent() {
  const { showError } = useErrorToast()
  // A package that comes or goes brings another catalog: every view is made with the new one.
  useLibraryState()
  const [auto, setAuto] = usePersistedFlag('runit.autoReconnect', true)
  // One project holds every board: a board's view edits its part of it (useProject.ts `useBoardView`).
  const project = useProject(showError)
  const { edit, editReported, current } = project
  const { boards, mqtt } = project.project
  const [picked, setPicked] = useState<number | undefined>()
  const [openedTabs, setOpenedTabs] = useState<OpenedTabs>(() => noTabs(current))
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
  const remotes = useLinkedBoards(main.link, mainState, connected.last, project.project, editLinks, onMet)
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
    setOpenedTabs((o) => renumberTabs(o, from, to))
  }, [renumberInProject, renumbered])
  const [boardsRefresh, setBoardsRefresh] = useState(0)
  const refreshBoards = useCallback(() => setBoardsRefresh((n) => n + 1), [])
  const { read: linked, ask: idQuestion } = useBoards(project, main.link, connected, remotes, catalog, renumber, boardsRefresh)
  const { board: own, last } = connected
  /** Shows the board, on the tab `change` leaves chosen. */
  const showTab = useCallback((id: number, change: (tabs: OpenedTabs) => OpenedTabs) => {
    setPicked(id)
    setOpenedTabs(change)
    pages.show(undefined) // a page of the web is not over it
    if (id === own) refreshBoards()
  }, [own, refreshBoards])
  const show = useCallback((id: number) => showTab(id, (o) => withBoardTab(o, current, id)), [showTab, current])
  // What the view of a board opens on when another view leads there: a device of it, or the choice of one to add.
  const [opened, setOpened] = useState<OpenedOn & { readonly board: number } | undefined>()
  const openOn = useCallback((board: number, selection: DeviceSelection) => { setOpened({ board, selection }); show(board) }, [show])
  const onOpened = useCallback(() => setOpened(undefined), [])
  // The device canvas: one board or all of them (wiring/desk.ts), and the view over all, which goes on from board to board.
  const [devicesMode, setDevicesMode] = usePersistedChoice<ScreenMode>('runit.devices.mode', SCREEN_MODES, 'details')
  const [deskOn, setDeskOn] = usePersistedFlag('runit.devices.desk', false)
  const deskView = useRef<Viewport | undefined>(undefined)
  const openOnDesk = useCallback((board: number, device?: number) => { setOpened({ board, onDesk: true, ...(device !== undefined ? { selection: { kind: 'device', id: device } } : {}) }); show(board) }, [show])
  const deskState = { on: deskOn, view: deskView, open: openOnDesk, toggle: () => { deskView.current = undefined; setDeskOn(!deskOn) } }
  // The view of the connected board works over the app's own connection, one of a board linked with it over that link.
  // The others work on their part of the project alone, over a link that never opens: a Write needs the board.
  const away = useMemo(() => new RunitLink(AWAY_PLATFORM, { defs: main.link.defs }), [main.link])
  const place = last ?? shown
  const tabs = boardTabs(openedTabs, current, boards.map((b) => b.id), last ?? boards[0]!.id, shown)
  const connOf = (id: number): Conn => {
    if (id === place) return { link: main.link, state: mainState }
    const remote = remotes.boards.find((r) => r.board === id)
    return remote ? { link: remote.link, state: remote.state } : { link: away, state: 'idle' }
  }
  const reach = reachOf(own, main.link, remotes.boards)
  const choices: BoardChoice[] = boards.length < 2 ? [] : boards.map((b) => ({ id: b.id, name: b.name, ready: connOf(b.id).state === 'connected' }))
  const viewTab = shownView(openedTabs, current, shown)
  const onViewTab = useCallback((id: number, change: Partial<Pick<ViewTab, 'view' | 'profile'>>) => setOpenedTabs((o) => changeView(o, id, change)), [])
  // The values of other boards' programs on a board's twin (boardTwins.ts).
  const twins = useMemo(() => new BoardTwins(), [])
  // The boards linked with the connected one, listed under it in the connection panel (one it is known which it is with
  // its id: a click shows it).
  const linkedRows = remotes.boards.map((r) => ({ key: r.key, state: r.state, ...(r.board !== undefined ? { board: r.board } : {}), ...linkedBoardRow(r.made, boardNameOf(project.project, r.board)) }))
  const [connectionOpen, setConnectionOpen] = useState(false)
  // The errors not read of each board, for its tab: every board's console listens, also while its view is hidden.
  const [unread, setUnread] = useState<ReadonlyMap<number, number>>(new Map())
  const onUnread = useCallback((id: number, count: number) => setUnread((all) => ((all.get(id) ?? 0) === count ? all : new Map(all).set(id, count))), [])
  const onChooseView = (tab: ViewTab) => showTab(tab.board, (o) => chooseView(o, tab.id))
  const common = {
    whole: project, connected, remotes, linked, reach, away, twins, choices, linkedRows, main, auto, onAuto: setAuto, connectionOpen, onConnectionOpen: setConnectionOpen,
    onShow: show, onOpenOn: openOn, onOpened, onLinkedWritten: refreshBoards, onViewTab, onUnread, onChooseView,
    devicesMode, onDevicesMode: setDevicesMode, deskState,
    // The tabs are in the window's bar, which a browser has not.
    ...(desktop?.window ? { onOpenView: (tab: Omit<ViewTab, 'id'>) => showTab(tab.board, (o) => withViewTab(o, current, tab)) } : {}),
  }
  return (
    <>
      <WindowControls board={shown} view={viewTab?.id} onBoard={show} onView={onChooseView} onCloseView={(id) => setOpenedTabs((o) => closeView(o, id))}
        boards={tabs.map((id) => ({ id, name: boards.length > 1 ? boards.find((b) => b.id === id)!.name : 'runIT', behind: own !== undefined && id !== own, unread: unread.get(id) ?? 0, views: viewTabs(openedTabs, current, id) }))}
        onCloseBoard={(id) => { setOpenedTabs((o) => closeBoard(o, id)); if (id === shown) setPicked(tabs[0]) }} />
      {boards.map((b) => (
        <Workspace key={keys.current!.keys.get(b.id)} id={b.id} conn={connOf(b.id)} active={b.id === shown} openViews={viewTabs(openedTabs, current, b.id)} {...(b.id === shown && viewTab ? { viewTab } : {})} {...(opened?.board === b.id ? { opened } : {})} {...common} />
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
function Workspace({ id, whole, connected, remotes, linked, reach, away, twins, conn, choices, active, opened, main, linkedRows, connectionOpen, onConnectionOpen: setConnectionOpen, auto, onAuto, onShow, onOpenOn, onOpened, onLinkedWritten, viewTab, onViewTab, openViews, onChooseView, onOpenView, onUnread, devicesMode, onDevicesMode: setDevicesMode, deskState }: {
  /** Which board of the project it is. */
  id: number
  whole: ProjectState
  /** The board the app is connected to, its links to other boards, and those boards as last read. */
  connected: ConnectedBoard
  remotes: LinkedBoardsState
  linked: ReadonlyMap<string, LinkedBoard>
  /** The boards the app reaches now (linkedBoards/reach.ts), and the link that never opens, for one it does not. */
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
  opened?: OpenedOn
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
  /** The tab of one view that is on (boards/boardTabs.ts); none: the board's own, whose view is remembered. */
  viewTab?: ViewTab
  onViewTab: (id: number, change: Partial<Pick<ViewTab, 'view' | 'profile'>>) => void
  /** The board's views open in tabs of their own. */
  openViews: readonly ViewTab[]
  onChooseView: (tab: ViewTab) => void
  /** Opens a view in a tab of its own; none in a browser. */
  onOpenView?: (tab: Omit<ViewTab, 'id'>) => void
  /** How many of the board's errors are not read. */
  onUnread: (board: number, count: number) => void
  /** Whether Devices shows its lists or its canvas, whatever board is shown. */
  devicesMode: ScreenMode
  onDevicesMode: (mode: ScreenMode) => void
  /** The canvas of all the boards. */
  deskState: { readonly on: boolean; readonly toggle: () => void; readonly view: Desk['view']; readonly open: Desk['open'] }
}) {
  const { showError } = useErrorToast()
  const project = useBoardView(whole, id)
  const { link, state } = conn
  /** The app is connected to this board itself. */
  const direct = connected.board === id
  /** Another board is connected: this one is told apart from it. */
  const behind = connected.board !== undefined && !direct
  /** It runs a power manager: read from the connected board; a linked one is taken to. */
  const powerRuns = !direct || connected.read?.power === true
  const prefs = useAppPrefs()
  const appKeys = useAppKeys()
  const { theme } = prefs
  const runSettings = useRunSettings()
  const [usedIds] = useState(() => new UsedIds())
  useEffect(() => usedIds.add(project.project.program), [usedIds, project.project.program])
  const code = useCode(project, usedIds)
  // The left panel's view (`leftView`, its tabs) and the centre's (`view`): what a link opens in another view (a Project page: an
  // interface, the display, a settings tab; a device, a pin, a block, a variable) shows in the centre alone (`centre`), the left panel
  // stays as it was; any click in it, or a view chosen, brings the centre back to the left panel's view.
  const [ownView, setOwnView] = usePersistedChoice<ViewName>('runit.shell.view', VIEW_NAMES, 'Project')
  const tabId = viewTab?.id
  const leftView = viewTab?.view ?? ownView
  const setLeftView = (next: ViewName) => { if (tabId === undefined) setOwnView(next); else onViewTab(tabId, { view: next }) }
  const [centreOf, setCentreOf] = useState<{ readonly tab: number | undefined; readonly view: ViewName } | undefined>()
  const centre = centreOf?.tab === tabId ? centreOf?.view : undefined
  const setCentre = useCallback((next: ViewName | undefined) => setCentreOf(next === undefined ? undefined : { tab: tabId, view: next }), [tabId])
  const view: ViewName = centre ?? leftView
  const setView = (next: ViewName) => { setCentre(undefined); setLeftView(next) }
  /** `next` in the centre, the left panel kept in its view. */
  const showCentre = useCallback((next: ViewName) => setCentre(next === leftView ? undefined : next), [leftView, setCentre])
  const [codeMode, setCodeMode] = usePersistedChoice<ScreenMode>('runit.code.mode', SCREEN_MODES, 'details')
  // The bug button's panel (debug) takes the right panel the way the connection does; one covers the other.
  const [debugOpen, setDebugOpen] = useState(false)
  // So does the search over the app (find/).
  const [findOpen, setFindOpen] = useState(false)
  const findKept = useRef<FindKept>({ query: '', read: new Map(), indexes: new Map() })
  /** Its keys while it is open: the letters go to it again. */
  const [findAsked, setFindAsked] = useState(0)
  /** The block the search leads to in the palette. */
  const [shownBlock, setShownBlock] = useState<{ readonly block: string }>()
  const covered = connectionOpen || debugOpen || findOpen
  /** Shows the details again in the right panel. */
  const uncover = () => { setConnectionOpen(false); setDebugOpen(false); setFindOpen(false) }
  // Help mode for this session: notes over the fields and buttons of the screen (HelpOverlay).
  const [help, setHelp] = useState(false)
  const boardProfile = useBoardProfile(project, showError)
  const { simulateChip } = main
  useEffect(() => simulateChip(boardProfile.board.platform), [simulateChip, boardProfile.board.platform])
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
  const ownDevices = useMemo(() => deviceList(project.project, bundledServiceCatalog(), boardProfile.board), [project.project, boardProfile.board])
  const boardSettings = useBoardSettings(link, state === 'connected', project, powerSettingsOf(project.project, boardProfile.board.power), ownDevices, showError, powerRuns)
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
  // A device of another board is asked for on that board (linkedBoards/reach.ts). The link that never opens is no board's.
  if (link !== away) link.deviceRoute = (device) => routeOf(project.project.devices, link, reach, device)
  const routes = routesKey(project.project.devices, reach)
  /** What Run put on the board (`vm.sent`, below): the errors are read before the VM's state is made. */
  const [loadedProgram, setLoadedProgram] = useState<Project | undefined>()
  const devices = useDevices({ link, linkState: state, project, view: project.project, profile: boardProfile, remoteContext, routes, ...(direct ? { onWriting: remotes.setWriting } : {}), onError: showError, tag: projectTag, connection, loadedProgram })
  const chip = devices.board.platform ?? 'esp32s3'
  const firmware = useFirmware(link, state, chip)
  const elements = useLibrary(devices.catalog, devices.devices, devices.board.platform)
  const elementSearch = useRef<HTMLInputElement>(null)
  const pinWord = useCallback((device: number, pin: number) => pinAbout(devices.devices, device, pin), [devices.devices])
  // The simulated board's hardware beside the device or the pin it belongs to.
  const simulated = (device: number, pin?: number) => (direct && main.hardware
    ? { above: <SimulatedHardware hardware={main.hardware} nameOf={devices.nameOf} pinAbout={pinWord} device={device} {...(pin !== undefined ? { pin } : {})} /> }
    : {})
  const validateProgram = useCallback(
    () => projectDiagnostics(code.engine.catalog, project.project, devices, devices.live),
    [code.engine.catalog, project.project, devices.catalog, devices.devices, devices.live],
  )
  const screens = useScreens(project, devices, showError, view === 'Screens', link, devices.writtenProgram)
  // The simulated board's own picture of its display, on the canvas instead of the design while `realPicture` is on (at first).
  const simBoard = direct && state === 'connected' ? main.hardware : undefined
  const simDisplay = useSimDisplay(simBoard, screens.display?.id)
  const [realPicture, setRealPicture] = usePersistedFlag('runit.screens.real', true)
  /** The simulated board whose picture the Screens view shows; undefined: the design (its display draws nothing before Write or Live puts it there). */
  const pictured = realPicture && simDisplay ? simBoard : undefined
  const widgets = useWidgetLibrary()
  const remotePanel = useRemotePanel(project, widgets, active && view === 'Remote', devices.writtenProgram)
  // The picture is read only and a panel that is driven is not edited: nothing in the left panel can be put on them.
  const panels = usePanels((leftView === 'Screens' && pictured !== undefined) || (leftView === 'Remote' && remotePanel.driving))
  // The screens the program sets: this board's, and its values on the other boards' screens.
  const boundScreens = useMemo(() => programScreens(project.project), [project.project.id, project.project.screens, boardsOf])
  // What another board's twin asks of this program joins this board's own twin (undefined: neither).
  const asked = useSyncExternalStore(twins.onAsk, () => twins.asked(id))
  const restRequest = useRestRequest(project.project.program, direct)
  const twinRequest = useMemo<TwinRequest | undefined>(() => {
    // One view is open at a time: the display's twin or the remote's panel asks.
    const own = screens.twinRequest ?? remotePanel.request
    const more = [asked, restRequest].filter((r) => r !== undefined)
    if (more.length === 0) return own
    // The board follows a limited number of values, the first of these: what the user sees goes before what is asked from outside.
    const trails = new Map(own?.trails)
    for (const { trails: theirs } of more) for (const [key, most] of theirs) trails.set(key, Math.max(most, trails.get(key) ?? 0))
    const written = own?.written ?? devices.writtenProgram
    return { sources: [...(own?.sources ?? []), ...more.flatMap((r) => r.sources)], trails, ...(written ? { written } : {}) }
  }, [screens.twinRequest, remotePanel.request, asked, restRequest, devices.writtenProgram])
  /** The MQTT channels Run puts on the board with the program. */
  const channelsKey = mqttChannelsKey(code.engine.catalog, project.project.program.blocks, project.project.settings.mqttChannels ?? [])
  const vm = useVm(link, state, project.project.program, runSettings.holdMs, showError, validateProgram, boundScreens, twinRequest, foreign ? undefined : devices.writtenProgram, (board) => reach.get(board)?.link, { key: channelsKey, put: boardSettings.putMqttChannels })
  const screensNote = missingScreensNote(vm.unbound)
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
  const { run: runProgram, replaced, sent } = vm
  useEffect(() => setLoadedProgram(sent), [sent])
  useEffect(() => replaced(), [replaced, devices.writes])
  const remoteWriter = useRemoteWriter(vm.write, vm.running ? vm.program : undefined)
  const remote = useRemoteDrive(remotePanel, { ...vm, start: (fresh) => runProgram('run', undefined, undefined, undefined, fresh) }, remoteWriter, project.project.program, vm.live, state === 'connected', main.link)
  const remoteScreen = useFullscreen()
  useRestBoard({
    project: projectName, board: boardNameOf(whole.project, id) ?? '', connected: state === 'connected', running: vm.running, safe: vm.safe !== undefined, busy: vm.busy, program: vm.program, values: vm.live.screen,
    writer: remoteWriter, wanted: project.project.program, start: (fresh) => runProgram('run', undefined, undefined, undefined, fresh), stop: vm.safeStop,
  }, direct)
  // The programs whose values this board's screens may show: those of the boards it is linked with, or may be.
  const { links } = project.project
  const others = useMemo<OtherProgram[]>(() => boardsOf.filter((b) => !elsewhere(links, id, b.id)).map((b) => ({ board: b.id, program: b.part.program, name: b.name })), [boardsOf, links, id])
  // The other boards' devices are in this board's part by themselves, as aliases (a section each in Devices): those of
  // each board's profile and part of the project, made with the board away or not, and those last read from it
  // (boards.ts `withBoardAliases`).
  const boardsKnown = JSON.stringify([id, links.map((l) => [l.from, l.to]), boardsOf.map((b) => [b.id, b.name, boardDevicesOf(b, remoteContext.find((r) => r.boardId === b.id)?.devices)])])
  const { editReported } = project
  const deviceTypes = project.project.devices.map((d) => d.type).join()
  useEffect(() => editReported((part) => withPackagesUsed(part, getRuntimeBundle().packages)), [deviceTypes, devices.catalog, editReported])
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
    if (opened.onDesk) {
      setProfileMode(false)
      setView('Devices')
      devices.select(opened.selection)
    } else if (opened.selection) openDevice(opened.selection)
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
  // The library's packages on this board: asked again after everything that was sent to it.
  const boardPackages = useBoardPackages({ link, state, chip, explain: devices.explain, onError: showError, causeOf: devices.causeOf, inUse: devices.packagesInUse, installInUse: boardEditor.installInUse, changed: devices.busy === undefined })
  // A provider is called by the user's name, a framed UART's by its device's.
  const providerNames = useMemo(() => ({ ...project.project.providerNames, ...uartProviderNames(devices.devices) }), [devices.devices, project.project.providerNames])
  const routing = useRouting(link, state === 'connected', providerNames, showError)
  const providers = useMemo(() => buildProviderRegistry({ live: routing.snapshot.providers, project: project.project, devices: devices.devices }), [routing.snapshot.providers, project.project, devices.devices])
  useEffect(() => usedIds.add(devices.writtenProgram), [usedIds, devices.writtenProgram])
  const blocks = useBlocks(project, code.engine, devices, usedIds, () => providers.freeFrom(FIRST_WAY_PROVIDER, MAX_WAY_PROVIDER), providers.name)
  const wiring = useWiring(project, devices, boardProfile.project.hardware)
  const [codePalette, setCodePalette] = usePersistedChoice<CodePalette>('runit.code.palette', CODE_PALETTES.map(([key]) => key), 'variables')
  const [screenPalette, setScreenPalette] = usePersistedChoice<ScreenPalette>('runit.screens.palette', SCREEN_PALETTES.map(([key]) => key), 'widgets')
  const [pickedScreenSource, setPickedScreenSource] = useState<ScreenSource | undefined>()
  // A variable picked in the centre (its entry) is what the right panel shows; one picked in the tree feeds the selected block's pins.
  const pickVariable: CodeState = { ...code, select: (id) => { blocks.select(undefined); code.select(id) } }
  // The variable picked in the tree, as a path: on the canvas a tap on a block offers its pins for it.
  const pickedDraft = code.selected ? draftForVariable(code.tree, code.selected.variable.id) : undefined
  const pickedPath = pickedDraft && toPath(pickedDraft)
  /** The providers of the project's own Bluetooth and MQTT channels: edited on their tab's cards. */
  const ownChannels = useMemo(() => new Set([...(project.project.settings.gatt ?? []).flatMap((s) => s.characteristics), ...(project.project.settings.mqttChannels ?? [])].map((c) => c.provider)), [project.project.settings.gatt, project.project.settings.mqttChannels])
  const settingTabs = projectSections(boardSettings.sections, link.defs.keys.project)
  // The Project view opens on its landing page (the project); a board tab is a page reached from it, not remembered.
  const [projectTab, setProjectTab] = useState<string>(PROJECT_TAB)
  // The board profile mode (the board profile's card enters it, the project's leaves it; the frame in its colour): what the board is, apart from the project. Devices
  // is the profile's devices (only the board's own, no actions), Project its page (the profile as a file) and the board's tabs
  // (Display, Interfaces); no Code, no program, no project settings (Bluetooth, Power). Read and Write act on the profile.
  const [ownProfile, setOwnProfile] = useState(false)
  const profileMode = viewTab?.profile ?? ownProfile
  const setProfileMode = (on: boolean) => { if (tabId === undefined) setOwnProfile(on); else onViewTab(tabId, { profile: on }) }
  const interfaceFree = { uart: freeCount(devices.catalog, devices.devices, project.project, 'uart', devices.board.platform), i2c: freeCount(devices.catalog, devices.devices, project.project, 'i2c', devices.board.platform), spi: freeCount(devices.catalog, devices.devices, project.project, 'spi', devices.board.platform) }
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
  // (its boards, links, names) and the board profile. The board profile mode shows the profile, and of the project only which
  // profile it is.
  const undoStores = profileMode
    ? [boardProfile, onlySteps(project, whole.histories.parts.get(id), (before, after) => before.profile !== after.profile)]
    : [project, whole, boardProfile]
  const toUndo = nextUndo(undoStores)
  const toRedo = nextRedo(undoStores)
  const runUndo = () => toUndo?.undo()
  const runRedo = () => toRedo?.redo()
  // The keys of the app (shell/keys.ts). Ctrl+Z / Ctrl+Y (and Ctrl+Shift+Z) undo and redo in the active workspace; native text fields keep their own undo.
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      const chord = chordOf(event)
      const actions = chord ? actionsOf(chord) : []
      if (chord && actions.length > 0) {
        if (event.repeat || (isBare(chord) && keysAreTaken(event))) return
        const alike = [...leftViews(profileMode).map((v) => v.name), ...RIGHT_VIEWS].filter((name) => actions.includes(name))
        const next = nextOf(leftView, alike)
        if (actions.includes('find')) openFind(true)
        else if (actions.includes('mode') && hasModes) switchMode()
        else if (next !== undefined) { goToView(next); keepKeys() }
        else return
        event.preventDefault()
        return
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      if (isTyping(event)) return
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
  /** The library's page of a device type, or its shelf. */
  const openLibrary = (type?: string) => {
    elements.open(type === undefined ? { kind: 'shelf' } : { kind: 'element', id: type })
    showCentre('Library')
  }
  const docs = useDocs((type) => {
    if (!elements.elements.some((e) => e.id === type)) return false
    openLibrary(type)
    return true
  }, () => {
    if (leftView === 'Docs') return showCentre('Docs')
    // From another view they get a tab of their own, and that view stays as it is; with no tabs they take its place.
    if (!openInTab) return setView('Docs')
    setCentreOf(undefined)
    openInTab('Docs')
  })
  /** An element of the library into the project; the display is the project's screen, set on its own page. */
  const addElement = (type: CatalogEntry) => {
    setProfileMode(false)
    if (type.contracts.includes('DISPLAY')) return openTab(DISPLAY_TAB)
    devices.addDevice(type)
    showCentre('Devices')
  }
  const showView = (next: ViewName) => {
    if (next === 'Project' && view !== 'Project') setProjectTab(PROJECT_TAB)
    setView(next)
  }
  /** A view by its key: in the tab it is open in, else in this one. */
  const goToView = (next: ViewName) => {
    pages.show(undefined)
    if (next === leftView) return setCentre(undefined)
    const there = openedWith(openViews, { view: ownView, profile: ownProfile }, { view: next, profile: profileMode })
    if (there === 'board') onShow(id)
    else if (there) onChooseView(there)
    else showView(next)
  }
  // The settings the open Project tab shows: a section's own tab, or those shown on Bluetooth or Power, each under its name.
  const tabSettings = sectionsOn(settingTabs, projectTab)
  // The top bar's Read of the shown page alone (Bluetooth: who is on it and what it carries; a settings tab: its values).
  const [wifiReads, setWifiReads] = useState(0)
  const pageSection = view === 'Project' && projectTab.startsWith('settings:') ? tabSettings[0] : undefined
  const pageRead = view === 'Project' && (projectTab === BLUETOOTH_TAB || projectTab === UART_TAB) && !profileMode
    ? { disabled: !routing.connected || !!routing.busy, run: () => void routing.refresh() }
    : view === 'Project' && projectTab === WIFI_MQTT_TAB
    ? { disabled: state !== 'connected', run: () => { void routing.refresh(); void boardSettings.refreshMqttChannels(); setWifiReads((n) => n + 1) } }
    : pageSection
    ? { disabled: !boardSettings.connected || boardSettings.busy !== undefined, run: () => boardSettings.read(pageSection) }
    : undefined
  // What the Live power display reads: the project's, else the board's default.
  const onBoard = useMemo(() => new Set([...devices.live].filter(([, d]) => d.state === 'present').map(([id]) => id)), [devices.live])
  const powerReadings = useMemo(() => readablePower(project.project.powerDisplay ?? defaultReadings(devices.board, project.project.powerManager === true), powerRuns && project.project.powerManager === true), [project.project.powerDisplay, project.project.powerManager, devices.board, powerRuns])
  // The board's logs and errors (Console view); the errors are also shown on what they are about (devices, pins, settings tabs).
  const board = useConsole(link, state, devices.interpreter, `runit.errors.seen.${id}`)
  const unread = board.unread()
  useEffect(() => {
    onUnread(id, unread)
    return () => onUnread(id, 0)
  }, [onUnread, id, unread])
  const [consoleShow, setConsoleShow] = usePersistedChoice<ConsoleShow>('runit.console.show', CONSOLE_SHOWS, 'all')
  const [consoleSubject, setConsoleSubject] = useState<string | undefined>()
  const jumps = consoleJumps({
    found: (ref) => board.interpreter.target(ref), tree: code.tree, blocks: blocks.program.blocks, blockName: blocks.nameOf, devices: devices.devices, pinName: devices.pinName,
    boardName: (board) => boardNameOf(project.project, board), remoteDevice: (board, device) => remoteDeviceOf(board, device, remoteContext, boardsOf, devices.devices),
    remoteDevices: (board) => remoteContext.find((c) => c.boardId === board)?.devices, projectKey: link.defs.keys.project, sections: settingTabs,
    openVariable: (id) => { setProfileMode(false); showCentre('Code'); pickVariable.select(id) },
    openBlock: (id) => { setProfileMode(false); showCentre('Code'); blocks.select(id) },
    openDevice, openRemoteDevice, openPin: (device, pin) => { showCentre('Devices'); devices.selectPin(device, pin) }, openTab,
  })
  const pinContext = { devices: devices.devices, board: devices.board }
  const nameOf = (id: number) => devices.devices.find((d) => d.id === id)?.name ?? 'Board'
  const settingsCardsOn = (tab: string) => sectionsOn(settingTabs, tab).map((s) => <SettingsSection key={s.service.id} {...(tab === POWER_TAB ? {} : { title: tab === BLUETOOTH_TAB ? 'Your own Bluetooth channels' : s.title })} section={s} state={boardSettings} context={pinContext} nameOf={nameOf} registry={providers} routing={routing} />)
  // The Devices view's test panel: the selected device's operations, in the details panel while the connection is not open there.
  const testDevice = view === 'Devices' ? ed.selectedDevice : undefined
  /** Whether the selected device may go: not the board's own, nor one known elsewhere, nor one of a locked profile. */
  const removable = ed.selectedDevice && !ed.selectedDevice.system && !isBuiltinType(ed.selectedDevice.type) && !knownElsewhere && !ed.locked ? ed.selectedDevice : undefined
  const removeSelected = removable && (() => ed.removeDevice(removable.id))
  const selectedPart = ed.selectedDevice && wiring.parts.find((p) => p.device?.id === ed.selectedDevice!.id)
  const testId = testDevice?.id
  // The Code view's details panel: the selected block, else the selected variable.
  const codeBlock = view === 'Code' ? blocks.selected?.id : undefined
  const codeVariable = view === 'Code' && codeBlock === undefined ? code.selected?.variable.id : undefined
  // The Screens view's: the selected screen or widget.
  const screenObject = view === 'Screens' ? screens.selectedId : undefined
  // The Remote view's: the selected widget, while the panel is edited.
  const remoteWidget = view === 'Remote' && !remotePanel.driving ? remotePanel.selected : undefined
  const remoteDef = remoteWidget && widgets.widgets.get(remoteWidget.type)
  const detailsKey = (testId !== undefined ? `device:${testId}` : undefined) ?? (codeBlock !== undefined ? `block:${codeBlock}` : codeVariable !== undefined ? `variable:${codeVariable}` : screenObject !== undefined ? `screen:${screenObject}` : remoteDef ? `remote:${remoteWidget.id}` : undefined)
  // The details panel is open while it has something to show: a device or a variable chosen opens its panel (in place of the
  // connection panel), nothing left to show closes it.
  const showsNothing = !covered && detailsKey === undefined
  // On the Code canvas a selection opens nothing, so the canvas and the left panel never move under the pointer: the panel
  // follows the selection while it is open, and a double-click on a block or the toolbar's pencil opens it, or
  // hides it when it already shows that block (`toggleDetails`).
  const onCodeCanvas = view === 'Code' && codeMode === 'canvas'
  // The device canvas is of the project; an action and the list of devices to add have no place on it.
  const onDevicesCanvas = view === 'Devices' && !profileMode && devicesMode === 'canvas' && (devices.selection === undefined || devices.selection.kind === 'device')
  const desk = useDesk({ on: active && onDevicesCanvas && deskState.on && boardsOf.length > 0, id, whole, wiring, others: remoteContext, view: deskState.view, open: deskState.open })
  // The Screens view is a canvas too: the stage keeps its zoom while widgets are picked.
  const onCanvas = onCodeCanvas || onDevicesCanvas || view === 'Screens' || view === 'Remote'
  const toggleDetails = (block?: string) => {
    const showing = panels.rightOpen && !covered && detailsKey !== undefined && (block === undefined || codeBlock === block)
    uncover()
    panels.setRightOpen(!showing)
  }
  const details = { any: detailsKey !== undefined, shown: panels.rightOpen && !covered && detailsKey !== undefined, toggle: () => toggleDetails() }
  // A double-click on a screen's object opens its details: the press before it has selected it already, so a toggle would hide them.
  const openDetails = () => {
    uncover()
    panels.setRightOpen(true)
  }
  useEffect(() => {
    if (detailsKey === undefined || onCanvas) return
    uncover()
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
    uncover()
    panels.setRightOpen(true)
  }

  // The connection button is the app's, whichever board is shown.
  const { tone, Icon: LinkIcon, title: linkTitle } = linkView(main)
  // The details panel is open only while it has something to show (so far the connection panel); closing that collapses it.
  const closeDetails = () => {
    uncover()
    panels.setRightOpen(false)
  }
  // A click outside the open right panel closes it, except in Devices and the board profile (the chosen device's test stays beside it); a menu,
  // a dialog, a grip or the help is not outside. Listening on `click` (not `pointerdown`) ensures right-aligned buttons like Console's Clear / Remove
  // are never shifted out from under the pointer before `pointerup`.
  useEffect(() => {
    if (!active || !panels.rightOpen || view === 'Devices' || view === 'Screens' || view === 'Remote') return
    const press = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('.right-panel, .panel-resize-handle, .help-toggle, .help-overlay, .dd-menu, [role="dialog"], [role="menu"], [role="listbox"]')) return
      closeDetails()
    }
    document.addEventListener('click', press, true)
    return () => document.removeEventListener('click', press, true)
  })
  const openConnection = () => {
    // Open over the test panel: closing it goes back to the test panel.
    if (connectionOpen && panels.rightOpen) return detailsKey !== undefined ? setConnectionOpen(false) : closeDetails()
    uncover()
    setConnectionOpen(true)
    panels.setRightOpen(true)
    frame.widenRight()
  }
  // The bug button: its panel opens in the right panel (a second press closes it, back to what was there).
  const openDebug = () => {
    if (debugOpen && panels.rightOpen) return detailsKey !== undefined ? setDebugOpen(false) : closeDetails()
    uncover()
    setDebugOpen(true)
    panels.setRightOpen(true)
    frame.widenRight()
  }
  /** The search over the app: with its button it opens and closes, with its keys it opens, or takes the letters again. */
  const openFind = (stays = false) => {
    if (findOpen && panels.rightOpen) return stays ? setFindAsked((n) => n + 1) : detailsKey !== undefined ? setFindOpen(false) : closeDetails()
    uncover()
    setFindOpen(true)
    panels.setRightOpen(true)
    frame.widenRight()
  }
  const shownName = project.project.name
  const connectedName = boardNameOf(whole.project, connected.board)
  const boardsButton = choices.length > 0 && <BoardSwitch choices={choices} shown={id} name={shownName} {...(connected.board !== undefined ? { connected: connected.board } : {})} state={state} onShow={onShow} />

  // The right toolbar. Open header: the safe stop, the program's buttons and Write (RunButtons), the console, the Remote and the connection.
  // Collapsed: the corner of the header is always the connection; the column under it is the rest, and the safe stop at its foot.
  // The safe stop is always there: a device moves without a program too, driven from its panel.
  const runButtons = <RunButtons vm={vm} ed={ed} view={view} profileMode={profileMode} connected={state === 'connected'} debugShown={debugOpen && panels.rightOpen} onDebug={openDebug} />
  // The right header's buttons in a row: the collapse toggle, the safe stop, runButtons, the console, the Remote, the boards, the link.
  const shownRunButtons = profileMode ? (view === 'Devices' || view === 'Project' ? 2 : 1) : view === 'Code' ? 4 : 2
  const frame = panels.fit({
    leftButtons: leftViews(profileMode).length + 1,
    rightButtons: 5 + shownRunButtons + (profileMode ? 0 : 1) + (choices.length > 0 ? 1 : 0),
    pills: (behind ? 1 : 0) + (profileMode ? 1 : 0),
  })
  // The button that switches a view between its lists and its drawing: Code's and Devices' own.
  const [mode, setMode] = view === 'Code' ? [codeMode, setCodeMode] : [devicesMode, setDevicesMode]
  const hasModes = view === 'Code' || (view === 'Devices' && !profileMode)
  const switchMode = () => setMode(mode === 'canvas' ? 'details' : 'canvas')
  const wiringCard = (device: DeviceInfo) => (
    <DeviceWiringCard state={wiring} device={device} blocks={blocks.program.blocks.filter((b) => b.device === device.id).map((b) => ({ id: b.id, name: blocks.nameOf(b.id) ?? 'Block' }))}
      onOpenBlock={(block) => { showCentre('Code'); blocks.select(block) }} {...(onDevicesCanvas ? { onOpenSettings: () => setDevicesMode('details') } : {})} />
  )
  const openInTab = onOpenView && ((name: ViewName) => onOpenView({ board: id, view: name, profile: profileMode && leftViews(true).some((v) => v.name === name) }))
  /** Opens the left panel; where the window has no room for both, the right one closes for it. */
  const openLeft = () => {
    if (!frame.leftFits) closeDetails()
    panels.setLeftOpen(true)
  }
  const safeStopButton = (
    <ToolbarButton className="status-lost safe-stop" label="Safe stop" title={vm.canSafeStop ? 'Safe stop: the board stops the program and switches off everything' : NEEDS_BOARD} disabled={!vm.canSafeStop} onClick={() => void vm.safeStop()}>
      <span className="safe-stop-label" aria-hidden="true">STOP</span>
    </ToolbarButton>
  )
  const linkButton = (
    <ToolbarButton className={`link-toggle ${tone}`} selected={connectionOpen && panels.rightOpen} label="Connection" help="The connection to the board: connect, scan for one, or switch to another." title={linkTitle} pressed={connectionOpen && panels.rightOpen} onClick={openConnection}>
      <LinkIcon aria-hidden="true" />
    </ToolbarButton>
  )
  // The board holds another profile than the project's: what differs, and Write or take the board's (the Project landing page and
  // the board profile page).
  const mismatchNotice = boardEditor.mismatch && (
    <ProfileMismatch projectName={boardProfile.project.name} boardName={boardEditor.mismatch.board.name} changes={boardEditor.mismatch.changes}
      connected={state === 'connected' && boardEditor.busy === undefined} onWrite={boardEditor.write} onTake={boardEditor.takeBoardProfile} />
  )
  // Every mistake that keeps a Write off the board, before it is pressed (the same two pages).
  const problemsCard = ed.problems.length > 0 && <WriteProblems problems={ed.problems} />
  const findButton = (
    <ToolbarButton selected={findOpen && panels.rightOpen} label="Search the app" help="Finds anything in the app: a block, a setting, a device, a page of the docs. It shows where each is, and a click goes there." title={withKeys('Search the app', appKeys.find)} pressed={findOpen && panels.rightOpen} onClick={() => openFind()}>
      <Search aria-hidden="true" />
    </ToolbarButton>
  )
  // The Console's tab, on the right beside Run: its red dot blinks while an error is not read.
  const consoleButton = (
    <ViewButton name="Console" selected={leftView === 'Console'} unread={unread} onSelect={() => { setView('Console'); openLeft() }} onOpenTab={openInTab && (() => openInTab('Console'))} />
  )
  // Beside it the Remote's: what runs the board is on the right. The board profile mode has no program to drive.
  const remoteButton = !profileMode && (
    <ViewButton name="Remote" selected={leftView === 'Remote'} onSelect={() => { setView('Remote'); openLeft() }} onOpenTab={openInTab && (() => openInTab('Remote'))} />
  )

  const libraryProps: LibraryScreenProps = {
    state: elements, docs, board: boardPackages, connected: state === 'connected', blocks: code.engine.catalog.blocks, search: elementSearch,
    onAdd: addElement, onOpenDevice: (device) => openDevice({ kind: 'device', id: device.id }), onError: showError,
  }
  const debugPanel = (
    <DebugPanel settings={runSettings} canStart={vm.canWatch} stale={vm.stale} running={vm.running} stepping={vm.stepping} watching={vm.live.mode === 'debug'} {...(vm.progress ? { progress: vm.progress } : {})}
                {...(state !== 'connected' ? { why: 'Connect the board to debug the program.' } : {})}
                onStart={() => void vm.run('debug', runSettings.slow, runSettings.stepping, runSettings.stepMs)} onStepping={(how) => void vm.control(how === 'continuous' ? 'normal' : how === 'loop' ? 'scan' : 'block')}
                onNext={() => void vm.control(vm.stepping === 'step' ? 'next' : 'once')} onRewind={() => void vm.control('restart')} onSlow={(f) => void vm.slowTo(f, runSettings.stepMs)} onStepMs={(ms) => void vm.slowTo(runSettings.slow, ms)} />
  )
  const connectionPanel = <ConnectionPanel main={main} {...(connected.board !== undefined && connectedName ? { own: { board: connected.board, name: connectedName } } : {})} linked={linkedRows} shown={id} onShow={onShow} auto={auto} onAuto={onAuto} nameOf={direct ? devices.nameOf : () => undefined} pinAbout={direct ? pinWord : () => undefined} />

  /** What the left panel lists in a view, `tab`: of a Project page. The search draws the same in its pictures (find/). */
  const shownLists: Lists = { code: codePalette, screens: screenPalette }
  const leftOf = (of: ViewName, tab: string, lists = shownLists) => (
    of === 'Project'
    ? (
      <>
        <div className="project-cards">
          <SummaryCard kind="project" name={projectName} {...(choices.length > 0 ? { board: shownName } : {})} selected={!profileMode && tab === PROJECT_TAB} onOpen={() => openSummary(false)} />
          <SummaryCard kind="profile" name={boardProfile.project.name} selected={profileMode && tab === PROJECT_TAB} onOpen={() => openSummary(true)} />
        </div>
        <ProjectTabs sections={settingTabs} state={boardSettings} free={interfaceFree} tab={tab} onTab={setProjectTab} profile={profileMode} />
      </>
    )
    : of === 'Code'
    ? (
      <div className="code-left">
        <div className="code-palette-switch"><SegmentedSwitch label="The left panel lists" value={lists.code} options={CODE_PALETTES} onChange={setCodePalette} /></div>
        <div className="code-left-list">{lists.code === 'blocks' ? <BlockPalette blocks={blocks} unfolded={lists.unfolded === true} shows={lists.unfolded ? undefined : shownBlock} /> : <VariablesExplorer code={code} />}</div>
      </div>
    )
    : of === 'Screens'
    ? (
      <div className="code-left">
        <div className="code-palette-switch"><SegmentedSwitch label="The left panel lists" value={lists.screens} options={SCREEN_PALETTES} onChange={setScreenPalette} /></div>
        <div className="code-left-list">
          {lists.screens === 'vm'
            ? <ScreenDataExplorer code={code} program={project.project.program} others={others} catalog={code.engine.catalog} picked={pickedScreenSource} onPick={setPickedScreenSource} />
            : lists.screens === 'widgets' ? <WidgetPalette state={screens} /> : <ScreensExplorer state={screens} />}
        </div>
      </div>
    )
    : of === 'Remote'
    ? <RemotePalette state={remotePanel} />
    : of === 'Library'
    ? <LibraryExplorer state={elements} board={boardPackages} connected={state === 'connected'} onError={showError} />
    : of === 'Docs'
    ? <DocsExplorer state={docs} />
    : of === 'Devices' && profileMode
    ? <DevicesExplorer key="board-profile" state={boardEditor} {...deviceRows} />
    : of === 'Devices'
    ? <DevicesExplorer state={devices} onOpenRemoteDevice={openRemoteDevice} {...deviceRows} />
    : (
      <div className="code-left">
        <div className="code-palette-switch"><SegmentedSwitch label="What the console shows" value={consoleShow} options={CONSOLE_TABS} onChange={setConsoleShow} /></div>
        <div className="code-left-list">
          <ConsoleExplorer state={board} jumps={jumps} subject={consoleSubject} onSubject={setConsoleSubject}>
            <CountersSection services={devices.services} connected={state === 'connected'} active={active} />
          </ConsoleExplorer>
        </div>
      </div>
    )
  )
  /** The main screen of a view. */
  const screenOf = (of: ViewName, tab: string, lists = shownLists) => {
    const [section] = sectionsOn(settingTabs, tab)
    return (
    of === 'Console'
      ? <ConsoleScreen state={board} jumps={jumps} show={consoleShow} subject={consoleSubject} onSubject={setConsoleSubject} />
      : of === 'Library'
      ? <LibraryScreen {...libraryProps} />
      : of === 'Docs'
      ? <DocsScreen state={docs} />
      : of === 'Devices' && profileMode
      ? <div className="devices-focus" onClick={showDeviceTest}><DevicesScreen state={boardEditor} onOpenLibrary={openLibrary} /></div>
      : of === 'Devices' && onDevicesCanvas
      ? <WiringCanvas state={wiring} devices={devices} desk={desk} {...(simBoard ? { hardware: simBoard } : {})} {...(removeSelected ? { onRemove: removeSelected } : {})} onOpenDetails={openDetails} />
      : of === 'Devices'
      ? <div className="devices-focus" onClick={showDeviceTest}><DevicesScreen state={devices} onOpenLibrary={openLibrary} onOpenRemoteDevice={openRemoteDevice} onOpenBoards={() => { openTab(BOARDS_TAB) }} /></div>
      : of === 'Code' && codeMode === 'details'
      ? (lists.code === 'blocks' ? <BlocksList blocks={blocks} /> : <VariablesEditor code={pickVariable} />)
      : of === 'Remote'
      ? <RemoteGrid state={remotePanel} drive={remote} screen={remoteScreen} bar={<RemoteBar state={remotePanel} drive={remote} screen={remoteScreen} safe={vm.safe !== undefined} stop={safeStopButton} />} onOpenDetails={openDetails} />
      : of === 'Screens' && pictured && simDisplay && screens.display
      ? <BoardPicture hardware={pictured} control={simDisplay} name={screens.display.name} />
      : of === 'Screens'
      ? <ScreenCanvas state={screens} program={project.project.program} others={others} catalog={code.engine.catalog} onOpenDisplay={() => openTab(DISPLAY_TAB)} onOpenDetails={openDetails} />
      : of === 'Code'
      ? <CanvasSurface blocks={blocks} picked={pickedPath} onPickedUsed={() => code.select(undefined)} onToggleDetails={toggleDetails} />
      : of === 'Project' && tab === APP_TAB
        ? <AppSettingsScreen />
      : of === 'Project' && (tab === UART_TAB || tab === I2C_TAB || tab === SPI_TAB)
        ? <InterfacesScreen key={tab} kind={tab === UART_TAB ? 'uart' : tab === I2C_TAB ? 'i2c' : 'spi'} project={project} profile={boardEditor} devices={devices} link={link} connected={state === 'connected'}
            {...(profileMode ? { inProfile: boardProfile } : {})}
            onOpenDevice={(id) => {
              const target = devices.devices.find((d) => d.id === id)
              if (target?.type?.contracts.includes('DISPLAY')) { openTab(DISPLAY_TAB); return }
              openDevice({ kind: 'device', id })
            }}
            routing={routing} registry={providers} onProviderName={(id, name) => setProviderName(project, id, name)}
            remotes={remotes} />
      : of === 'Project' && tab === POWER_TAB
        ? <PowerDisplayScreen
            running={powerRuns}
            onRunning={(running) => { if (direct) connected.onPowerRuns(running) }}
            project={project}
            services={devices.services}
            board={devices.board}
            devices={devices.devices}
            connected={state === 'connected'}
            settings={settingsCardsOn(tab)}
            settingsBusy={boardSettings.busy !== undefined}
            onReadSettings={section ? () => boardSettings.read(section) : undefined}
            onRefreshSettings={() => boardSettings.refresh()}
            explain={devices.explain}
          />
      : of === 'Project' && tab === DISPLAY_TAB
        ? <DisplayScreen devices={profileMode ? boardEditor : devices} owner={profileMode ? profilePart : project} profileMode={profileMode} locked={profileMode && boardProfile.current.locked} {...(simBoard ? { hardware: simBoard } : {})} />
      : of === 'Project' && tab.startsWith('settings:') && section
        ? <SettingsScreen section={section} state={boardSettings} context={pinContext} nameOf={nameOf} registry={providers} />
      : of === 'Project' && tab === FIRMWARE_TAB
        ? <FirmwareScreen state={firmware} connected={state === 'connected'} />
      : tab === BLUETOOTH_TAB
          ? <BluetoothScreen registry={providers} routing={routing} inProject={ownChannels} onName={(id, name) => setProviderName(project, id, name)} channels={settingsCardsOn(tab)} />
          : tab === WIFI_MQTT_TAB
          ? <WifiMqttScreen link={link} catalog={devices.services.catalog} connected={state === 'connected'} main={main} direct={direct}
              wifi={project.project.wifi} onWifi={(wifi) => project.edit((p) => ({ ...p, wifi }), 'wifi')} refresh={wifiReads}
              connection={<>
                <ConnectionCard connection="mqtt" routing={routing} registry={providers} />
                <OtherProviders providers={routing.snapshot.providers.filter((p) => p.type === PROV_TYPE.mqtt && !ownProvider(p.id) && !ownChannels.has(p.id))} routing={routing} registry={providers} onName={(id, name) => setProviderName(project, id, name)} />
              </>}
              channels={<MqttChannelsSection state={boardSettings} registry={providers} routing={routing} />} />
          : tab === BOARDS_TAB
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
          : <ProjectScreen project={project} onOpenBoard={onShow} notice={<>{storageProblem && <ScreenNote>{storageProblem}</ScreenNote>}{mismatchNotice}{problemsCard}</>} />
    )
  }

  // What the search looks through: only while it is open. The place it leads to is shown whole, its list on the left.
  const goTo = (next: ViewName, list = false) => {
    pages.show(undefined)
    setProfileMode(false)
    setView(next)
    // In a narrow window the list takes the place of the search only where it is the list that is looked for.
    if (list || frame.leftFits) openLeft()
  }
  const findSources: FindSources | undefined = findOpen ? {
    strip: (of) => <ViewTabs view={of} onView={() => undefined} profile={profileMode} />, left: leftOf, centre: screenOf,
    tabs: projectTabs(settingTabs), home: PROJECT_TAB, blocks, code, devices, wiring, screens, remote: remotePanel, docs, connection: connectionPanel, debug: debugPanel, library: libraryProps,
    round: (node) => (
      <ErrorToastProvider><Prefs.Provider value={prefs}><ConsoleContext.Provider value={{ console: board, jumps }}><LiveContext.Provider value={live}>{node}</LiveContext.Provider></ConsoleContext.Provider></Prefs.Provider></ErrorToastProvider>
    ),
    go: {
      view: goTo,
      tab: (tab) => { goTo('Project'); setProjectTab(tab) },
      palette: (block) => { goTo('Code', true); setCodePalette('blocks'); if (block !== undefined) setShownBlock({ block }) },
      variables: (variable) => { goTo('Code', true); setCodePalette('variables'); if (variable !== undefined) pickVariable.select(variable) },
      block: (block) => { goTo('Code'); setCodePalette('blocks'); blocks.select(block) },
      canvas: () => { goTo('Devices'); setDevicesMode('canvas') },
      device: (device) => { goTo('Devices'); devices.select({ kind: 'device', id: device }) },
      action: (action) => { goTo('Devices'); devices.select({ kind: 'action', id: action }) },
      element: (type) => { goTo('Library'); elements.open(type === undefined ? { kind: 'shelf' } : { kind: 'element', id: type }) },
      screens: (list) => { goTo('Screens', true); setScreenPalette(list) },
      connection: openConnection,
      debug: openDebug,
    },
  } : undefined
  // The search asks for them when it opens and when it goes somewhere: what happens on the board meanwhile does not draw it anew.
  const findNow = useRef(findSources)
  findNow.current = findSources
  const findPanel = findOpen && <FindPanel sources={findNow} kept={findKept} asked={findAsked} />

  return (
    <ConsoleContext.Provider value={{ console: board, jumps }}>
    <LiveContext.Provider value={live}>
    <WorkspaceShell hidden={!active} className={`theme-${theme} ${panels.resizing ? 'is-resizing' : ''} ${behind ? 'is-remote' : ''} ${profileMode ? 'is-profile' : ''}`}>
      <ExplorerPanel open={frame.leftShown} width={frame.left}>
        <div className="side-panel-header left-strip">
          {frame.leftShown && <ViewTabs view={leftView} onView={showView} onOpenTab={openInTab} profile={profileMode} />}
          <PanelToggle label={frame.leftShown ? 'Collapse left panel' : 'Expand left panel'} onToggle={() => (frame.leftShown ? panels.setLeftOpen(false) : openLeft())}
            onDrag={(x) => { if (!frame.leftShown) openLeft(); frame.dragLeft(x) }} onStart={() => panels.setResizing(true)} onEnd={() => panels.setResizing(false)}>
            <PanelLeft aria-hidden="true" />
          </PanelToggle>
        </div>
        {frame.leftShown
          ? (
            // What is chosen here shows in the centre, also when a page of the web is over it.
            <div className="side-panel-body" onPointerDownCapture={() => setCentre(undefined)} onClick={() => pages.show(undefined)}>
              {leftOf(leftView, projectTab)}
            </div>
          )
          : <div className="side-panel-icons"><ViewTabs view={leftView} onView={(next) => { showView(next); if (next === leftView || next !== 'Screens' || !pictured) openLeft() }} onOpenTab={openInTab} profile={profileMode} /></div>}
      </ExplorerPanel>

      {frame.leftShown && (
        <ResizeHandle side="left" label="Resize left panel" width={frame.left} onStart={() => panels.setResizing(true)} onEnd={() => panels.setResizing(false)} onResize={frame.dragLeft} />
      )}

      <div className="center-column">
        <PagesFrame active={active} place={`${view} ${projectTab} ${JSON.stringify(elements.page)}`}>
        <MainScreen
          label="Main screen"
          toolbar={
            <>
              {hasModes && (
                // One button, a full touch target: it shows the screen it switches to.
                <ToolbarButton className="bar-mode-toggle" label={mode === 'canvas' ? 'Show the details' : 'Show the canvas'} help="Switches between the lists and settings of this screen and its drawing." title={withKeys(mode === 'canvas' ? 'Details: lists and settings' : 'Canvas: the drawing', appKeys.mode)} onClick={switchMode}>
                  {mode === 'canvas' ? <SlidersHorizontal aria-hidden="true" /> : <Workflow aria-hidden="true" />}
                </ToolbarButton>
              )}
              <ToolbarButton label="Undo" help="Undoes the last change (Ctrl+Z)." title="Undo (Ctrl+Z)" disabled={!toUndo} onClick={runUndo}><Undo2 aria-hidden="true" /></ToolbarButton>
              <ToolbarButton label="Redo" help="Redoes the change that was undone (Ctrl+Y)." title="Redo (Ctrl+Y)" disabled={!toRedo} onClick={runRedo}><Redo2 aria-hidden="true" /></ToolbarButton>
              {pageRead && (
                <ToolbarButton label="Read this page" help="Reads what this page shows from the board again." title={pageRead.disabled && state !== 'connected' ? NEEDS_BOARD : pageSection ? READ_REPLACES : 'Read this page from the board'} disabled={pageRead.disabled} onClick={pageRead.run}>
                  <RefreshCw aria-hidden="true" />
                </ToolbarButton>
              )}
              {(view === 'Devices' || view === 'Project') && (
                <>
                  {view === 'Devices' && (
                    <ToolbarButton className="toolbar-danger" label="Remove the device from the project" help="Removes the selected device from the project. It leaves the board at the next write." title={ed.locked ? 'The profile is locked: unlock it to remove a device' : knownElsewhere ? 'This device is on another board: remove it there or forget that board' : profileMode ? 'Remove the selected device from the board profile (it leaves the board at the next write)' : 'Remove the selected device from the project (it leaves the board at the next write)'}
                      disabled={!removeSelected} onClick={() => removeSelected?.()}>
                      <Trash2 aria-hidden="true" />
                    </ToolbarButton>
                  )}
                  {view === 'Devices' && <DeviceLifecycleButtons device={ed.selectedDevice} state={ed} />}
                </>
              )}
              {onDevicesCanvas && <WiringTools wiring={wiring} desk={{ on: deskState.on, toggle: deskState.toggle, any: boardsOf.length > 0 }} connected={state === 'connected'} details={details} selected={selectedPart} />}
              {view === 'Code' && <CodeTools blocks={blocks} canvas={codeMode === 'canvas'} details={details} />}
              {(view === 'Docs' || leftView === 'Docs') && <DocsTools docs={docs} />}
              {view === 'Console' && <ConsoleTools state={board} shown={consoleShown(board, jumps, consoleShow, consoleSubject)} onClear={() => clearConsole(board, jumps, consoleShow, consoleSubject)} />}
              {view === 'Screens' && <ScreensTools screens={screens} connected={state === 'connected'} details={details} {...(simBoard && screens.display ? { real: { on: pictured !== undefined, toggle: () => setRealPicture(!realPicture), ...(simDisplay ? {} : { none: noPictureText(devices.isPresent(screens.display.id)) }) } } : {})} />}
              {view === 'Remote' && <RemoteTools state={remotePanel} drive={remote} screen={remoteScreen} details={details} />}
              {behind && (
                <ToolbarButton className="remote-mark" label={`Showing board ${shownName}: go to ${connectedName}, the connected board`} help="This view is not of the board the app is connected to: everything here is this board's, reached through the connected one while the two are linked. A click goes to the connected board."
                  title={`Everything here is ${shownName}. The app is connected to ${connectedName}: click to show it`} onClick={() => onShow(connected.board!)}>
                  <ArrowLeftRight aria-hidden="true" /><span>Board</span><b>{shownName}</b>
                </ToolbarButton>
              )}
              {profileMode && <span className="profile-mark" title="What the board is, apart from the project: Write writes the profile">Board profile</span>}
              <span className="toolbar-spacer" />
              {ed.busy && <span className="bar-note" role="status">{ed.busy.step}… {ed.busy.done}/{ed.busy.total}</span>}
              {storageProblem && <span className="bar-note is-error" role="status" title={storageProblem}>{storageProblem}</span>}
              {!ed.busy && barNote && <span className={`bar-note ${barNote.tone === 'error' ? 'is-error' : ''}`.trim()} role="status" title={barNote.text}>{barNote.text}</span>}
              {vm.progress && <span className="bar-note" role="status">{vm.progress}</span>}
              {!vm.progress && screensNote && <span className="bar-note" role="status" title={screensNote.title}>{screensNote.text}</span>}
              {view === 'Screens' && screens.twinProblem && <span className="bar-note is-error" role="status" title={screens.twinProblem}>{screens.twinProblem}</span>}
              {view === 'Remote' && remote.problem && <span className="bar-note is-error" role="status" title={remote.problem}>{remote.problem}</span>}
              {view === 'Remote' && !remote.problem && remote.pad && <span className="bar-note" role="status" title={remote.pad}>{remote.pad}</span>}
              {view === 'Screens' && screens.liveBusy && <span className="bar-note" role="status">Sending to the board…</span>}
              <ToolbarButton className="help-toggle" selected={help} label="Help" pressed={help} title={help ? 'Hide the help' : 'Help: outlines on the fields and buttons of this screen, a click shows what each does'} onClick={() => setHelp(!help)}>
                <CircleHelp aria-hidden="true" />
              </ToolbarButton>
            </>
          }
        >
          {screenOf(view, projectTab)}
        </MainScreen>
        </PagesFrame>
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
                {findButton}
                <div className="header-icons">{safeStopButton}{runButtons}{consoleButton}{remoteButton}{boardsButton}{linkButton}</div>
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
                : <DeviceTestPanel key={`${profileMode ? 'board' : 'app'}:${testDevice.id}`} device={testDevice} state={ed} above={<>{!profileMode && wiringCard(testDevice)}{simulated(testDevice.id).above}</>} />)}
              {!covered && codeBlock !== undefined && <BlockDetails key={codeBlock} blocks={blocks} code={code} onDocs={(type) => { const place = docs.docs?.blocks[type]; return place && (() => docs.open(place)) }} />}
              {!covered && codeVariable !== undefined && <VariableDetails code={code} />}
              {!covered && screenObject !== undefined && <ScreenDetails state={screens} program={project.project.program} others={others} catalog={code.engine.catalog} picked={pickedScreenSource} />}
              {!covered && remoteDef && <RemoteDetails key={remoteWidget.id} state={remotePanel} widget={remoteWidget} def={remoteDef} program={project.project.program} catalog={code.engine.catalog} />}
              {findOpen && findPanel}
              {debugOpen && !connectionOpen && debugPanel}
              {connectionOpen && connectionPanel}
            </div>
          )
          : <div className="side-panel-icons">{findButton}{boardsButton}{runButtons}{consoleButton}{remoteButton}<PowerLive onBoard={onBoard} layout="column" services={devices.services} devices={devices.devices} readings={powerReadings} connected={state === 'connected'} /><div className="safe-stop-dock">{vm.safe && <SafeStateButton safe={vm.safe} onOpen={() => { setDebugOpen(false); setConnectionOpen(true); panels.setRightOpen(true) }} />}{safeStopButton}</div></div>}
      </DetailsPanel>
      <HelpOverlay on={help} />
    </WorkspaceShell>
    </LiveContext.Provider>
    </ConsoleContext.Provider>
  )
}
