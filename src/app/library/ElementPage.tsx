import { useEffect, useState } from 'react'
import { ArrowLeft, BookOpen, Download, FileText, FolderGit2, Plus, Trash2 } from 'lucide-react'
import type { BlockType } from '@engine'
import type { PackageFile } from '@backend'
import { ActionRow, Badge, Button, Card, deviceIcon, FormGrid, FormRow, PanelHeader, ProgressBar, RefPill, ScreenNote, SegmentedSwitch } from '@ui/components'
import { NEEDS_BOARD } from '../connection/needsBoard'
import { driverText, pathTo } from '../docs/docs'
import { DocsFrame } from '../docs/DocsFrame'
import { openPage } from '../pages/pages'
import { DriverCode } from './DriverCode'
import { ElementPicture } from './ElementPicture'
import { connectionOf, supplyOf } from './elements'
import type { LibraryElement } from './elements'
import { showsPart } from './guideDocument'
import { GuideView } from './GuideView'
import { library, useLibraryState } from './libraryStore'
import { partWithPins } from './partDrawing'
import { StateBadge } from './StateBadge'
import type { LibraryScreenProps } from './LibraryScreen'
import { stateOf } from './useLibrary'
import type { ElementState } from './useLibrary'

/*
 * The page of an element: how it looks, what to do with it, what it is, and its package's guide or code. It is the page of the docs for
 * it too: what they say of its driver stands before the guide, its settings and commands after it.
 */

export const kilobytes = (bytes: number): string => `${(bytes / 1024).toFixed(1)} KB`

/** The package's file, with its pictures and the size of what goes on a board. */
const usePackageFile = (name: string | undefined, version: string | undefined): PackageFile | undefined => {
  const [file, setFile] = useState<PackageFile>()
  useEffect(() => {
    let active = true
    setFile(undefined)
    if (name) library.file(name).then((read) => { if (active) setFile(read) }, () => undefined)
    return () => { active = false }
  }, [name, version])
  return file
}

/** The C of a driver in the firmware; a package has its own in its file. */
const useDriver = (type: string | undefined): Readonly<Record<string, string>> | undefined => {
  const [sources, setSources] = useState<Readonly<Record<string, string>>>()
  useEffect(() => {
    let active = true
    setSources(undefined)
    if (type) library.driver(type).then((read) => { if (active) setSources(read) }, () => { if (active) setSources({}) })
    return () => { active = false }
  }, [type])
  return sources
}

const INSTALL: Readonly<Record<ElementState, string>> = { 'built-in': 'Built in', unknown: 'Install', absent: 'Install', installed: 'Installed', update: 'Update', refused: 'Install again' }

export const removeTitle = (connected: boolean, inUse: boolean): string => (!connected ? NEEDS_BOARD : inUse ? 'Devices on the board are made of it' : 'Remove from the board')

type View = 'guide' | 'code'
const VIEWS: readonly (readonly [View, string])[] = [['guide', 'Guide'], ['code', 'Code']]

const blocksOf = (element: LibraryElement, blocks: readonly BlockType[]): readonly BlockType[] =>
  blocks.filter(({ device }) => device?.deviceType === element.id || (device?.contract !== undefined && element.type.contracts.includes(device.contract)))

export function ElementPage({ element, state, docs, board, connected, blocks, onAdd, onOpenDevice }: LibraryScreenProps & { element: LibraryElement }) {
  const { type, pack } = element
  const { own } = useLibraryState()
  const file = usePackageFile(pack?.name, pack?.version)
  const driver = useDriver(pack ? undefined : type.id)
  const sources = pack ? file?.sources : driver
  const [view, setView] = useState<View>('guide')
  const at = stateOf(element, board.on)
  const devices = state.devicesOf(element.id)
  const busy = board.work !== undefined
  const working = pack !== undefined && board.work?.name === pack.name ? board.work : undefined
  const { channels } = type
  const most = Math.max(0, ...(channels?.byConfig?.variants.map((v) => v.count) ?? []))
  const measures = most > 1 ? [`1 to ${most} channels${channels?.units?.length === 1 ? ` (${channels.units[0]})` : ''}`] : channels?.labels?.map((label, i) => {
    const unit = channels.units?.[i] ?? (channels.units?.length === 1 ? channels.units[0] : undefined)
    return unit ? `${label} (${unit})` : label
  })
  const supply = supplyOf(element)
  const uses = blocksOf(element, blocks)
  const size = file ? Object.values(file.drivers).map((d) => d.bytes.length)[0] : undefined
  const mine = pack !== undefined && own.has(pack.name)
  const drawing = partWithPins(type.id)
  // One drawing of the part a page: the guide's, with its pins named, where it has one.
  const said = docs.docs && driverText(docs.docs, type.id)
  const place = docs.docs?.drivers[type.id]
  const chapter = place && pathTo(docs.docs!.tree, { page: place.page }).at(-1)
  const text = (html: string, title: string) => <DocsFrame key={`${title} ${element.id}`} docs={docs.docs!} html={html} title={`${title}: ${element.name}`} part onLink={(href) => docs.follow(place!.page, href, type.id)} />
  const inGuide = drawing !== undefined && element.guide !== undefined && showsPart(element.guide)

  return (
    <>
      <PanelHeader className="library-title" icon={<Button size="icon" aria-label="Back to the library" title="Back to the library" onClick={() => state.open({ kind: 'shelf' })}><ArrowLeft aria-hidden="true" /></Button>} title={element.name}>
        {!pack && <Badge title="Its driver is in the firmware: nothing to install">built in</Badge>}
        {mine && <Badge tone="other" title="You added it from a file">my file</Badge>}
        <StateBadge state={at} />
        <ActionRow className="library-actions">
          {pack && (
            <>
              <Button size="icon" aria-label="Remove from the board" title={removeTitle(connected, board.inUse.has(pack.name))} disabled={!connected || busy || !board.on?.has(pack.name) || board.inUse.has(pack.name)} onClick={() => void board.remove(pack.name)}>
                <Trash2 aria-hidden="true" />
              </Button>
              <Button disabled={!connected || busy || at === 'installed' || at === 'unknown'} title={!connected ? NEEDS_BOARD : 'Write does it by itself for the devices of the project'} onClick={() => void board.install([pack.name])}>
                <Download aria-hidden="true" />{INSTALL[at]}
              </Button>
            </>
          )}
          <Button variant="primary" onClick={() => onAdd(type)}><Plus aria-hidden="true" />Add to the project</Button>
        </ActionRow>
      </PanelHeader>
      <div className="library-page">
        <div className="library-about">
          {!inGuide && <ElementPicture type={type} />}
          <div className="library-facts">
            <p className="library-summary">{element.summary}</p>
            <FormGrid>
              <FormRow label="Connection"><span className="ui-kv-value">{connectionOf(element)}</span></FormRow>
              {supply && <FormRow label="Supply"><span className="ui-kv-value">{supply}</span></FormRow>}
              {measures && <FormRow label="Measures"><span className="ui-kv-value">{measures.join(', ')}</span></FormRow>}
              {uses.length > 0 && <FormRow label="Blocks"><span className="ui-kv-value">{uses.map((b) => b.alias).join(', ')}</span></FormRow>}
              {pack && <FormRow label="Package"><span className="ui-kv-value">{pack.name}</span></FormRow>}
              {pack && <FormRow label="Version"><span className="ui-kv-value">{pack.version}{size !== undefined ? ` · ${kilobytes(size)}` : ''}</span></FormRow>}
              {pack?.license && <FormRow label="Licence"><span className="ui-kv-value">{pack.license}</span></FormRow>}
            </FormGrid>
            {devices.length > 0 && <div className="library-devices">{devices.map((d) => <RefPill key={d.id} name={d.name} icon={deviceIcon(type.tags)} onJump={() => onOpenDevice(d)} />)}</div>}
            {working && <ProgressBar label={working.share === undefined ? 'Working…' : 'Sending…'} fraction={working.share} />}
          </div>
        </div>
        <div className="library-bar">
          <SegmentedSwitch className="library-views" label="What of it is shown" value={view} options={VIEWS} onChange={setView} />
          <ActionRow className="is-inline">
            {chapter && <Button size="sm" title="The page of the docs it is on" onClick={() => docs.open({ page: place!.page }, type.id)}><BookOpen aria-hidden="true" />{chapter.title}</Button>}
            {type.datasheet && <Button size="sm" title={type.datasheet} onClick={() => openPage(type.datasheet!, `Datasheet: ${element.name}`)}><FileText aria-hidden="true" />Datasheet</Button>}
            {pack?.url && <Button size="sm" title={pack.url} onClick={() => openPage(pack.url!, `Repository: ${pack.name}`)}><FolderGit2 aria-hidden="true" />Repository</Button>}
            {mine && <Button size="sm" variant="danger" title="The file goes out of this app; the board keeps what it has" onClick={() => { state.open({ kind: 'shelf' }); void library.remove(pack.name) }}><Trash2 aria-hidden="true" />Remove my file</Button>}
          </ActionRow>
        </div>
        <Card className="library-text">
          {view === 'code'
            ? (sources ? <DriverCode key={`${type.id} ${pack?.version ?? ''}`} sources={sources} type={type} catalog={state.catalog} docs={docs} /> : <ScreenNote>Reading the code…</ScreenNote>)
            : (
              <>
                {said && text(said.about, 'About')}
                {element.guide !== undefined ? <GuideView key={element.id} title={`Guide of ${element.name}`} html={element.guide} pictures={file?.pictures} drawing={drawing} /> : !said && <ScreenNote>{type.description ?? element.summary}</ScreenNote>}
                {said?.reference && text(said.reference, 'Settings')}
              </>
            )}
        </Card>
      </div>
    </>
  )
}
