import { useState } from 'react'
import { CircuitBoard, FilePlus2, FileUser, FolderOpen, LibraryBig } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Badge, Button, DeviceTile, PaletteSectionHeader, TreeSlab } from '@ui/components'
import { categoryLabel } from '../devices/categories'
import { addPackageFile } from './addPackage'
import type { BoardPackagesState } from './useBoardPackages'
import type { LibraryState, Shelf } from './useLibrary'
import { stateOf } from './useLibrary'
import './Library.css'

/** An icon that says what a category holds: that of its kind of device. */
const CATEGORY_TAGS: Readonly<Record<string, readonly string[]>> = { io: ['gpio'], motor: ['motor'], power: ['power'], display: ['display'], sensor: ['sensor', 'temperature'], light: ['light'] }

/** The Library view's left panel: whose elements, the packages on the board, the categories. */
export function LibraryExplorer({ state, board, connected, onError }: { state: LibraryState; board: BoardPackagesState; connected: boolean; onError: (text: string) => void }) {
  const [open, setOpen] = useState(true)
  const row = (shelf: Shelf, Icon: LucideIcon, label: string, title: string) => (
    <TreeSlab icon={<DeviceTile size="small" icon={Icon} />} label={label} title={title} selected={state.page.kind !== 'board' && state.shelf === shelf}
      badges={<Badge tone="count" size="compact">{state.count(shelf)}</Badge>} onClick={() => state.show(shelf)} />
  )
  const updates = state.elements.filter((e) => ['update', 'refused'].includes(stateOf(e, board.on))).length
  return (
    <div className="library-explorer">
      {row('all', LibraryBig, 'All elements', 'Everything this app has a driver for')}
      {row('project', FolderOpen, 'In this project', 'The elements this board of the project uses')}
      {row('own', FileUser, 'My files', 'Packages you added from files')}
      <TreeSlab icon={<DeviceTile size="small" icon={CircuitBoard} />} label="On the board" title="The packages on the connected board, and the places left" selected={state.page.kind === 'board'}
        badges={<>
          {updates > 0 && <Badge tone="info" size="compact" title="Packages to install again">{updates} new</Badge>}
          <Badge tone="count" size="compact" title="Places used">{connected && board.on ? `${board.places.used}/${board.places.total}` : '–'}</Badge>
        </>}
        onClick={() => state.open({ kind: 'board' })} />
      <PaletteSectionHeader label="Categories" count={state.categories.length} open={open} onToggle={() => setOpen(!open)} />
      {open && [...state.categories].sort((a, b) => categoryLabel(a.id).localeCompare(categoryLabel(b.id))).map(({ id, count }) => (
        <TreeSlab key={id} icon={<DeviceTile size="small" tags={CATEGORY_TAGS[id] ?? []} />} label={categoryLabel(id)} selected={state.page.kind !== 'board' && state.shelf === `category:${id}`}
          badges={<Badge tone="count" size="compact">{count}</Badge>} onClick={() => state.show(`category:${id}`)} />
      ))}
      <Button className="library-add" variant="dashed" block title="Adds a package (.runitpkg) that you or someone else made" onClick={() => void addPackageFile(state, onError)}>
        <FilePlus2 aria-hidden="true" />Add from file…
      </Button>
    </div>
  )
}
