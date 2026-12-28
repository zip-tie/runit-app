import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, RefObject } from 'react'
import { FileDown, SearchX } from 'lucide-react'
import type { CatalogEntry } from '@backend'
import type { BlockType } from '@engine'
import { Badge, Button, PageShell, PaletteSearch, ScreenNote, ToggleChip } from '@ui/components'
import { categoryLabel } from '../devices/categories'
import type { DeviceInfo } from '../devices/devices'
import type { DocsState } from '../docs/useDocs'
import { PACKAGE_FILE, takePackageFile } from './addPackage'
import { BoardPackagesPage } from './BoardPackagesPage'
import { ElementPage } from './ElementPage'
import { ElementPicture } from './ElementPicture'
import { connectionOf, CONNECTIONS } from './elements'
import type { LibraryElement } from './elements'
import { marked } from './search'
import type { BoardPackagesState } from './useBoardPackages'
import { StateBadge } from './StateBadge'
import { stateOf } from './useLibrary'
import type { ElementState, LibraryState } from './useLibrary'
import './Library.css'

/*
 * The Library view: a search over every element the app has a driver for, a tile each, and the page of the one chosen. Everything is
 * there from the keyboard: Ctrl+K from anywhere, the arrows through the tiles, Enter opens, Escape empties the search.
 */

export interface LibraryScreenProps {
  readonly state: LibraryState
  /** What the docs say of a device is on its page here. */
  readonly docs: DocsState
  readonly board: BoardPackagesState
  readonly connected: boolean
  readonly blocks: readonly BlockType[]
  readonly search: RefObject<HTMLInputElement | null>
  /** Puts a device of the type into the project and opens it. */
  readonly onAdd: (type: CatalogEntry) => void
  readonly onOpenDevice: (device: DeviceInfo) => void
  readonly onError: (text: string) => void
}

const Marked = ({ text, words }: { text: string; words: readonly string[] }) => (
  <>{words.length === 0 ? text : marked(text, words).map((piece, i) => (piece.hit ? <mark key={i}>{piece.text}</mark> : piece.text))}</>
)

function ElementTile({ element, words, state, used, active, onOpen }: { element: LibraryElement; words: readonly string[]; state: ElementState; used: number; active: boolean; onOpen: () => void }) {
  return (
    <Button id={`element-${element.id}`} className={`library-tile ${active ? 'is-active' : ''}`.trim()} data-element={element.id} title={element.type.description} onClick={onOpen}>
      <ElementPicture type={element.type} />
      <span className="library-tile-name"><Marked text={element.name} words={words} /></span>
      <span className="library-tile-note"><Marked text={element.summary} words={words} /></span>
      <span className="library-tile-badges">
        <Badge>{connectionOf(element)}</Badge>
        {used > 0 && <Badge tone="accent" title="In this project">{used > 1 ? `in project ×${used}` : 'in project'}</Badge>}
        <StateBadge state={state} />
      </span>
    </Button>
  )
}

/** The tile an arrow key leads to from the one at `from`, by where they are on the screen. */
const neighbour = (tiles: readonly HTMLElement[], from: number, key: string): number => {
  if (from < 0) return 0
  if (key === 'ArrowLeft') return Math.max(0, from - 1)
  if (key === 'ArrowRight') return Math.min(tiles.length - 1, from + 1)
  const at = tiles[from]!.getBoundingClientRect()
  const down = key === 'ArrowDown'
  let best = from
  let least = Infinity
  tiles.forEach((tile, i) => {
    const to = tile.getBoundingClientRect()
    const rows = down ? to.top - at.bottom : at.top - to.bottom
    // The nearest row that way, in it the nearest column.
    const far = rows * 1000 + Math.abs(to.left - at.left)
    if (rows >= 0 && far < least) { best = i; least = far }
  })
  // No row that way: the next one in the order they stand.
  return best === from ? Math.min(tiles.length - 1, Math.max(0, from + (down ? 1 : -1))) : best
}

function Shelf({ state, board, search }: Pick<LibraryScreenProps, 'state' | 'board' | 'search'>) {
  const { found, query, words, shelf, connection } = state
  const grid = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<string>()
  // What is looked for changed: the best one is what Enter opens.
  useEffect(() => { setActive(query.trim() ? found[0]?.id : undefined) }, [query, connection, shelf]) // eslint-disable-line react-hooks/exhaustive-deps
  const open = (id: string) => state.open({ kind: 'element', id })

  const onKey = (event: KeyboardEvent) => {
    const tiles = [...(grid.current?.querySelectorAll<HTMLElement>('[data-element]') ?? [])]
    if (event.key === 'Enter' && active !== undefined) { event.preventDefault(); return open(active) }
    // Left and right stay the text's while there is one.
    const moves = event.key === 'ArrowDown' || event.key === 'ArrowUp' || (!query && active !== undefined && (event.key === 'ArrowLeft' || event.key === 'ArrowRight'))
    if (!moves || tiles.length === 0) return
    event.preventDefault()
    const to = tiles[neighbour(tiles, tiles.findIndex((t) => t.dataset.element === active), event.key)]!
    setActive(to.dataset.element)
    to.scrollIntoView({ block: 'nearest' })
  }

  const connections = CONNECTIONS.filter((c) => state.elements.some((e) => connectionOf(e) === c))
  const tile = (e: LibraryElement) => <ElementTile key={e.id} element={e} words={words} state={stateOf(e, board.on)} used={state.devicesOf(e.id).length} active={active === e.id} onOpen={() => open(e.id)} />
  // With nothing looked for the elements stand by their category; what was found is one list, the best first.
  const groups = query.trim() || shelf.startsWith('category:') ? undefined : [...new Set(found.map((e) => e.category))].sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b)))
  return (
    <>
      <div className="library-head">
        <PaletteSearch size="lg" autoFocus inputRef={search} value={query} onChange={state.look} onKey={onKey} label="Search the library" placeholder="What do you want to connect?" hint="Ctrl K" />
        <div className="library-chips" role="group" aria-label="How it is connected">
          {connections.map((c) => <ToggleChip key={c} selected={connection === c} onClick={() => state.setConnection(connection === c ? undefined : c)}>{c}</ToggleChip>)}
          <span className="library-count" role="status">{found.length} {found.length === 1 ? 'element' : 'elements'}</span>
        </div>
      </div>
      <div ref={grid}>
        {found.length === 0
          ? <Nothing state={state} />
          : groups
          ? groups.map((g) => (
            <section key={g} className="library-group">
              <h3>{categoryLabel(g)}</h3>
              <div className="library-tiles">{found.filter((e) => e.category === g).map(tile)}</div>
            </section>
          ))
          : <div className="library-tiles">{found.map(tile)}</div>}
      </div>
    </>
  )
}

function Nothing({ state }: { state: LibraryState }) {
  const { shelf, connection, query } = state
  const narrowed = shelf !== 'all' || connection !== undefined
  return (
    <div className="library-nothing">
      <SearchX aria-hidden="true" />
      <ScreenNote>{query.trim() ? `Nothing here for “${query.trim()}”.` : shelf === 'project' ? 'This board of the project uses none yet.' : shelf === 'own' ? 'You added none yet: drop a .runitpkg file here.' : 'Nothing here.'}</ScreenNote>
      <Button disabled={!narrowed} onClick={() => { state.setConnection(undefined); state.show('all') }}>Look in all elements</Button>
    </div>
  )
}

export function LibraryScreen(props: LibraryScreenProps) {
  const { state, board, connected, onError } = props
  const [dropping, setDropping] = useState(false)
  const element = state.page.kind === 'element' ? state.elements.find((e) => e.id === (state.page as { id: string }).id) : undefined
  return (
    <div className={`library ${dropping ? 'is-dropping' : ''}`.trim()}
      onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDropping(true) } }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false) }}
      onDrop={(event) => {
        const file = event.dataTransfer.files[0]
        setDropping(false)
        if (!file) return
        event.preventDefault()
        if (file.name.endsWith(PACKAGE_FILE)) void takePackageFile(file, state, onError)
        else onError(`${file.name} is no package: it is a ${PACKAGE_FILE} file.`)
      }}>
      <PageShell key={state.page.kind === 'element' ? state.page.id : state.page.kind}>
        {state.page.kind === 'board'
          ? <BoardPackagesPage state={state} board={board} connected={connected} />
          : element
          ? <ElementPage {...props} element={element} />
          : <Shelf state={state} board={board} search={props.search} />}
      </PageShell>
      {dropping && <div className="library-drop"><FileDown aria-hidden="true" />Drop the package here</div>}
    </div>
  )
}
