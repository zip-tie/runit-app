import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, Bluetooth, Cpu, Plus, Radar, Trash2, Unplug } from 'lucide-react'
import { bleScanRead, bleScanStart, Services, Sessions } from '@backend'
import type { RunitLink, ScannedBleBoard, ServiceCatalog } from '@backend'
import { ActionRow, Button, Card, ChoiceField, FieldError, FormGrid, FormRow, PageShell, ScreenNote, TextField, errorText, useErrorToast } from '@ui/components'
import { JsonLayoutRenderer } from '@ui/framework'
import type { LayoutNode } from '@ui/framework'
import workspaceSpec from '../ui-specs/workspace.json'
import type { BoardProject } from '../project/useProject'
import { boardView, linkBetween, linksOf, serializeProfile, withBoardEntry } from '../project/projectFile'
import type { BoardLink, ProjectBoard } from '../project/projectFile'
import type { RemotesState } from '../remote/useRemotes'
import { linkKey, linkName, linkStatus } from '../remote/remote'
import type { Reach } from '../remote/reach'
import { deviceList } from '../devices/devices'
import { bundledProfiles, entryOf } from '../devices/profileLibrary'
import { useProfileLibrary } from '../devices/profileStore'
import { storedBoard } from '../devices/useBoardProfile'
import type { DeviceSelection } from '../devices/useDevices'
import { isInterfaceType } from '../interfaces/interfaces'
import { addBoard, BOARD_NAME_MAX, boardDevicesOf, boardNameError, boardNameOf, boardProblems, forgetBoard, freeBoardId, withLinkEnd } from './boards'
import type { LinkedBoard } from './meet'
import type { ConnectedBoard } from './useConnectedBoard'

/*
 * The Project view's Boards page, the same in the view of every board: one card for each board of the project (its
 * name, its id, its links, the profile it holds beside the one its part runs, its devices, Open its view) and Add a
 * board (Offline: a board made with it away, its view, profile and devices are there at once; Scan: the connected board
 * looks for one to link over BLE). A UART link is made in Interfaces, in the view of the board that makes it.
 */

const SCAN_POLL_MS = 500

/**
 * A board's name: kept in the project as typed, and written to the board (`link`, while the app reaches it) once the
 * field is left.
 */
function BoardName({ project, board, link }: { project: BoardProject; board: ProjectBoard; link?: RunitLink }) {
  const { showError } = useErrorToast()
  const { whole } = project
  const before = useRef(board.name)
  const error = boardNameError(whole.project, board.name, board.id)
  const write = () => {
    const id = link?.session?.boardId
    if (!link || !id || error || board.name === before.current) return
    void new Sessions(link).setIdentity(id, board.name.trim()).catch((e) => showError(errorText(e)))
  }
  return (
    <FormRow label="Name" note={`The name the board announces over Bluetooth and MQTT (up to ${BOARD_NAME_MAX} characters). It is kept in the project and on the board, which gets it at once when the app reaches it, else the next time it does. No two boards of a project share one.`}>
      <TextField aria-label="Board name" maxLength={BOARD_NAME_MAX} value={board.name}
        onChange={(event) => whole.edit((p) => withBoardEntry(p, board.id, (b) => ({ ...b, name: event.target.value })), `board-name:${board.id}`)}
        onFocus={() => { before.current = board.name }}
        onBlur={write} />
      {error && <FieldError>{error}</FieldError>}
    </FormRow>
  )
}

export function BoardsScreen({ project, connected, remotes, linked, reach, connection, catalog, onOpenBoard, onOpenOn }: {
  project: BoardProject
  /** Which board of the project the app is connected to. */
  connected: ConnectedBoard
  /** The connected board's links to the other boards. */
  remotes: RemotesState
  /** The linked boards as last read, by link. */
  linked: ReadonlyMap<string, LinkedBoard>
  /** The boards the app reaches now. */
  reach: Reach
  /** The app's own connection. */
  connection: { readonly link: RunitLink }
  catalog: ServiceCatalog
  /** Shows that board's view. */
  onOpenBoard: (board: number) => void
  /** Shows that board's view on one of its devices, or on the choice of one to add. */
  onOpenOn: (board: number, selection: DeviceSelection) => void
}) {
  const { showError } = useErrorToast()
  const { whole } = project
  const file = whole.project
  const { boards, links } = file
  const own = connected.board
  const { link } = connection
  const services = useMemo(() => new Services(link, catalog), [link, catalog])
  const [scanning, setScanning] = useState(false)
  const [scanned, setScanned] = useState<readonly ScannedBleBoard[] | undefined>()
  const canScan = own !== undefined

  // Reads what the connected board has found while it scans, until it says it is done.
  useEffect(() => {
    if (!scanning) return
    if (!canScan) { setScanning(false); return }
    let alive = true
    const poll = async () => {
      try {
        const res = await bleScanRead(services)
        if (!alive) return
        setScanned(res.devices)
        if (!res.scanning) setScanning(false)
      } catch {
        if (alive) setScanning(false)
      }
    }
    const timer = setInterval(() => void poll(), SCAN_POLL_MS)
    void poll()
    return () => { alive = false; clearInterval(timer) }
  }, [scanning, canScan, services])

  const startScan = async () => {
    setScanning(true)
    setScanned([])
    try {
      await bleScanStart(services, 3000)
    } catch (e) {
      setScanning(false)
      showError(errorText(e))
    }
  }

  const library = useProfileLibrary()
  const bundled = useMemo(() => bundledProfiles(catalog), [catalog])
  const devices = useMemo(() => new Map(boards.map((b) => {
    const planned = deviceList(boardView(file, b.id), catalog, storedBoard(b.part.profile, catalog))
    return [b.id, boardDevicesOf(b, planned).filter((d) => { const type = catalog.devices.get(d.type); return type && !isInterfaceType(type) })] as const
    // A profile of the library changed: `storedBoard` reads it from there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [file, boards, catalog, library])
  const problems = boardProblems(project.project, catalog)
  /** The link the connected board's one BLE central is on. */
  const central = links.find((l) => l.from === own && l.kind === 'ble')

  /** Why the connected board is not linked with `b` over BLE now; undefined when it can be. */
  const noBleLink = (b: ProjectBoard): string | undefined => {
    if (own === undefined) return 'Connect the app to another board of the project first'
    if (b.id === own) return 'The app is connected to this board'
    const between = linkBetween(links, own, b.id)
    if (between) return `Linked with ${boardNameOf(file, own)} over ${linkName(between)}: two boards take one link`
    return b.ble ? undefined : 'Its Bluetooth address is not known yet: scan for it below'
  }

  const linkRow = (b: ProjectBoard, l: BoardLink) => {
    const key = linkKey(l)
    const makes = l.from === b.id
    const maker = boardNameOf(file, l.from) ?? `Board ${l.from}`
    const remote = remotes.boards.find((r) => r.key === key)
    const others = boards.filter((o) => o.id !== b.id && (o.id === l.to || !linkBetween(links, b.id, o.id)))
    return (
      <FormRow key={key} className="is-wide" label={`${linkName(l)} link`} hint={linkStatus(remote, own !== undefined, maker)}
        note={makes
          ? 'A link this board makes, and the board on its other end: found by itself when the link opens, or chosen here.'
          : `A link ${maker} makes.${l.kind === 'ble' ? ' A board another one holds over Bluetooth takes no app over Bluetooth: reach it through that board, or over MQTT.' : ''}`}>
        <ActionRow inline>
          {makes
            ? <ChoiceField aria-label="Linked board" value={l.to} disabled={remote?.state === 'connected'} emptyLabel="Not detected yet" placeholder="Not detected yet"
                choices={others.map((o) => ({ value: o.id, label: o.name }))} onChange={(to) => whole.edit((p) => withLinkEnd(p, key, to))} />
            : <span>{maker}</span>}
          <Button size="sm" title={l.from === own ? `${maker} lets the link go now` : `Taken out of the project: ${maker} lets it go when it is written`} onClick={() => void remotes.disconnect(key)}>
            <Unplug aria-hidden="true" />Disconnect
          </Button>
        </ActionRow>
      </FormRow>
    )
  }

  /** The profile the board's part runs, and beside it the one a linked board holds. */
  const profileRow = (b: ProjectBoard) => {
    const runs = entryOf(library, bundled, b.part.profile).project
    const remote = remotes.boards.find((r) => r.board === b.id)
    const read = remote && linked.get(remote.key)
    const differs = !!read?.profile && serializeProfile(read.profile) !== serializeProfile(runs)
    const holds = !read ? '' : read.unread ? ' · the board\'s could not be read' : !read.profile ? ' · the board holds none' : differs ? ` · the board holds ${read.profile.name}` : ' · on the board'
    return (
      <FormRow label="Profile" note="The hardware of the board. When the board holds another one, its view shows what differs.">
        <span>{runs.name}{holds}</span>
      </FormRow>
    )
  }

  const boardCard = (b: ProjectBoard) => {
    const shown = b.id === project.project.id
    const itsLinks = linksOf(links, b.id)
    const noBle = noBleLink(b)
    const noForget = boards.length === 1 ? 'A project has at least one board' : b.id === own ? 'Disconnect the app from it first' : itsLinks.length > 0 ? 'Disconnect its links first' : undefined
    return (
      <Card key={b.id} title={b.name} icon={<Cpu aria-hidden="true" />}
        subhead={b.id === own ? 'Connected to the app' : reach.has(b.id) ? `Reached through ${boardNameOf(file, own)}` : 'Not reached: its part of the project is written when it is'}
        actions={(
          <ActionRow inline>
            <Button size="sm" disabled={shown} title={shown ? 'Its view is open' : `Show ${b.name}'s view`} onClick={() => onOpenBoard(b.id)}><ArrowLeftRight aria-hidden="true" />Open</Button>
            <Button size="sm" disabled={noBle !== undefined}
              title={noBle ?? `Link ${boardNameOf(file, own)} with it over Bluetooth${central ? ': it takes the place of the Bluetooth link there is' : ''}`}
              onClick={() => { setScanning(false); remotes.connect(own!, { kind: 'ble', link: b.ble! }) }}>
              <Bluetooth aria-hidden="true" />Link
            </Button>
            <Button size="sm" variant="danger" disabled={noForget !== undefined} title={noForget ?? 'Remove this board and its part from the project'} onClick={() => whole.edit((p) => forgetBoard(p, b.id))}>
              <Trash2 aria-hidden="true" />Forget
            </Button>
          </ActionRow>
        )}
      >
        <FormGrid>
          <BoardName project={project} board={b} link={reach.get(b.id)?.link} />
          <FormRow label="Board ID" note="Its number in the project, given by the app: the board keeps it.">
            <span>{b.id}</span>
          </FormRow>
          <FormRow label="BLE address" note="Remembered in the project, so the board is linked again without a scan.">
            <span>{b.ble?.addr ?? 'Not known yet'}</span>
          </FormRow>
          {profileRow(b)}
          {itsLinks.map((l) => linkRow(b, l))}
          <FormRow className="is-wide" label="Devices" note="What this board has. A program of another board linked with it uses them under this board's name.">
            <ActionRow inline>
              {devices.get(b.id)!.map((d) => <Button key={d.id} size="sm" onClick={() => onOpenOn(b.id, { kind: 'device', id: d.id })}>{d.name}</Button>)}
              <Button size="sm" onClick={() => onOpenOn(b.id, { kind: 'add' })}><Plus aria-hidden="true" />Add device</Button>
            </ActionRow>
          </FormRow>
        </FormGrid>
      </Card>
    )
  }

  const foundRow = (dev: ScannedBleBoard) => {
    const known = boards.find((b) => b.ble?.addr.toUpperCase() === dev.addr.toUpperCase())
    const no = known && noBleLink(known)
    return (
      <FormRow key={`${dev.addrType}:${dev.addr}`} label={known?.name ?? dev.name} hint={`${dev.addr} · ${dev.rssi} dBm`}>
        <Button size="sm" variant="primary" disabled={no !== undefined} title={no} onClick={() => { setScanning(false); remotes.connect(own!, { kind: 'ble', link: { addr: dev.addr, addrType: dev.addrType, name: dev.name } }) }}>
          <Bluetooth aria-hidden="true" />Link
        </Button>
      </FormRow>
    )
  }

  return (
    <PageShell>
      <JsonLayoutRenderer
        nodes={workspaceSpec.screens.boards as unknown as readonly LayoutNode[]}
        flags={{ hasProblems: problems.length > 0 }}
        slots={{
          problems: () => <>{problems.map((p) => <FieldError key={p}>{p}</FieldError>)}</>,
          boards: () => <>{boards.map(boardCard)}</>,
          'add-board-actions': () => (
            <ActionRow inline>
              <Button size="sm" title="Add a board that is away: its view, profile and devices are made now and written once the app reaches it" onClick={() => {
                const id = freeBoardId(file)
                whole.edit((p) => addBoard(p, id))
                onOpenBoard(id)
              }}><Plus aria-hidden="true" />Offline</Button>
              <Button size="sm" variant="primary" disabled={!canScan || scanning || !!central}
                title={!canScan ? 'Connect the app to a board first' : central ? `${boardNameOf(file, own)} has one Bluetooth link: disconnect it first` : 'Look for boards nearby'}
                onClick={() => void startScan()}>
                <Radar aria-hidden="true" />{scanning ? 'Scanning…' : 'Scan'}
              </Button>
            </ActionRow>
          ),
          'add-board': () => (
            <>
              {!canScan && <ScreenNote>A scan needs the app connected to a board. A UART link is set up in Interfaces.</ScreenNote>}
              {canScan && !central && scanned?.length === 0 && !scanning && (
                <ScreenNote>No runIT boards found nearby. Make sure the board is powered on and not connected to another client.</ScreenNote>
              )}
              {canScan && !central && scanned?.map(foundRow)}
            </>
          ),
        }}
      />
    </PageShell>
  )
}
