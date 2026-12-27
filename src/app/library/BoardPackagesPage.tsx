import { CircuitBoard, Download, ShieldAlert, Trash2 } from 'lucide-react'
import { Badge, Button, Card, CardStack, DeviceTile, ProgressBar, ScreenNote } from '@ui/components'
import { NEEDS_BOARD } from '../connection/needsBoard'
import { kilobytes, removeTitle } from './ElementPage'
import { useLibraryState } from './libraryStore'
import { StateBadge } from './StateBadge'
import type { BoardPackage, BoardPackagesState } from './useBoardPackages'
import { stateOf } from './useLibrary'
import type { LibraryState } from './useLibrary'

/* The packages on the connected board: which, whether there is a newer one, and how many places are left. */

export function BoardPackagesPage({ state, board, connected }: { state: LibraryState; board: BoardPackagesState; connected: boolean }) {
  const { problems } = useLibraryState()
  const packages = [...(board.on?.values() ?? [])]
  const elementOf = (p: BoardPackage) => state.elements.find((e) => e.pack?.name === p.name)
  const old = packages.filter((p) => { const e = elementOf(p); return e && ['update', 'refused'].includes(stateOf(e, board.on)) })
  const busy = board.work !== undefined
  const { used, total } = board.places
  return (
    <CardStack>
      <Card title="Packages on the board" icon={<CircuitBoard aria-hidden="true" />}
        help="A package is the driver of an element that the firmware does not have. Write puts those the project needs on the board by itself; they stay there through a restart and a firmware update."
        actions={<Button disabled={!connected || busy || old.length === 0} title={connected ? undefined : NEEDS_BOARD} onClick={() => void board.install(old.map((p) => p.name))}><Download aria-hidden="true" />Update all</Button>}>
        <ProgressBar label={board.work ? `${board.work.name}…` : connected && board.on ? `${used} of ${total} places used` : ''} fraction={board.work ? board.work.share : total > 0 ? used / total : 0} />
        {!connected && <ScreenNote>{NEEDS_BOARD}</ScreenNote>}
        {connected && board.problem && <ScreenNote>{board.problem}</ScreenNote>}
        {connected && board.on && packages.length === 0 && <ScreenNote>None yet. Add an element to the project and press Write.</ScreenNote>}
        <div className="library-places">
          {packages.map((p) => {
            const element = elementOf(p)
            return (
              <div key={p.name} className="library-place">
                <DeviceTile tags={element?.type.tags ?? []} />
                {element
                  ? <Button className="library-place-name" onClick={() => state.open({ kind: 'element', id: element.id })}>{element.name}</Button>
                  : <span className="library-place-name" title="This app does not have the package: add its file to use its devices">{p.name}</span>}
                <span className="library-place-about">{p.version} · {kilobytes(p.bytes)}</span>
                <span className="library-place-state">{element ? <StateBadge state={stateOf(element, board.on)} /> : <Badge tone="warning" title="Its file is not in this app">unknown here</Badge>}</span>
                <Button size="icon-sm" disabled={!connected || busy || board.inUse.has(p.name)} aria-label={`Remove ${p.name} from the board`} title={removeTitle(connected, board.inUse.has(p.name))} onClick={() => void board.remove(p.name)}><Trash2 aria-hidden="true" /></Button>
              </div>
            )
          })}
        </div>
      </Card>
      {problems.length > 0 && <Card title="Files left out">{problems.map((text) => <ScreenNote key={text}>{text}</ScreenNote>)}</Card>}
      <Card title="Not protected yet" icon={<ShieldAlert aria-hidden="true" />}>
        <ScreenNote>A package is a program on the board. Take files only from people you trust, and know that anyone near the board can put one on it over Bluetooth.</ScreenNote>
      </Card>
    </CardStack>
  )
}
