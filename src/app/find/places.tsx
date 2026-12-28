import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { flattenVariables } from '@engine'
import { fitView } from '@ui/canvas/geometry'
import { paletteBlocks } from '../code/BlockPalette'
import type { BlocksState } from '../code/useBlocks'
import type { CodeState } from '../code/useCode'
import type { DevicesState } from '../devices/useDevices'
import type { DocsState } from '../docs/useDocs'
import { search } from '../library/search'
import type { LibraryState } from '../library/useLibrary'
import { isInterfaceType } from '../interfaces/interfaces'
import type { ProjectTab } from '../project/ProjectTabs'
import { WidgetInTile } from '../remote/RemotePalette'
import type { RemotePanelState } from '../remote/useRemote'
import { kindLabel, WIDGET_KINDS, WIDGETS } from '../screens/screens'
import type { ScreensState } from '../screens/useScreens'
import { viewLook } from '../shell/ViewTabs'
import type { ViewName } from '../shell/ViewTabs'
import { DevicesScreen } from '../devices/DevicesScreen'
import { partRect } from '../wiring/placement'
import type { WiringState } from '../wiring/useWiring'
import { WiringCanvas } from '../wiring/WiringCanvas'
import { DocsExplorer } from '../docs/DocsExplorer'
import { DocsScreen } from '../docs/DocsScreen'
import { LibraryScreen } from '../library/LibraryScreen'
import type { LibraryScreenProps } from '../library/LibraryScreen'
import { PICTURE } from './picture'
import type { FoundPlace, Mark, Place, Thing } from './find'

/*
 * The places of the app the search knows, each made of what its view itself is made of: the tabs of `workspace.json` and the descriptors,
 * the catalog of blocks, the library, the project. A picture of a place is that view, drawn by the same components (`App.tsx` gives them:
 * `strip`, `left`, `centre`).
 */

/** What the left panel lists in Code and Screens. */
export interface Lists {
  readonly code: 'variables' | 'blocks'
  readonly screens: 'widgets' | 'screens' | 'vm'
  /** The operations of every device block are unfolded. */
  readonly unfolded?: boolean
}

export interface FindSources {
  /** The tabs over the left panel, what it lists and the main screen, as they are for this view. */
  readonly strip: (view: ViewName) => ReactNode
  readonly left: (view: ViewName, tab: string, lists: Lists) => ReactNode
  readonly centre: (view: ViewName, tab: string, lists: Lists) => ReactNode
  readonly tabs: readonly ProjectTab[]
  readonly home: string
  readonly blocks: BlocksState
  readonly code: CodeState
  readonly devices: DevicesState
  readonly wiring: WiringState
  readonly library: LibraryScreenProps
  readonly screens: ScreensState
  readonly remote: RemotePanelState
  readonly docs: DocsState
  readonly connection: ReactNode
  readonly debug: ReactNode
  /** The contexts the screens stand in, round one that is drawn apart. */
  readonly round: (node: ReactNode) => ReactNode
  readonly go: {
    /** `list`: what is looked for is in the list on the left. */
    readonly view: (view: ViewName, list?: boolean) => void
    readonly tab: (tab: string) => void
    readonly palette: (block?: string) => void
    readonly variables: (id?: string) => void
    readonly block: (id: string) => void
    readonly canvas: () => void
    readonly device: (id: number) => void
    readonly action: (id: number) => void
    readonly element: (type?: string) => void
    readonly screens: (lists: Lists['screens']) => void
    readonly connection: () => void
    readonly debug: () => void
  }
}

const LISTS: Lists = { code: 'blocks', screens: 'widgets' }
const inLeft = (text: string): Mark => ({ text, side: 'left' })

export const findPlaces = (from: FindSources): Place[] => {
  const { go, blocks, code, devices, wiring, screens, remote, library } = from
  const seen = (view: ViewName, tab = '', lists: Lists = LISTS, centre?: ReactNode) => () => ({
    left: <><div className="side-panel-header left-strip">{from.strip(view)}</div><div className="side-panel-body">{from.left(view, tab, lists)}</div></>,
    centre: centre ?? from.centre(view, tab, lists),
  })
  /** The place itself, found by its name. */
  const itself = (name: string, about = '', tags = ''): Thing => ({ id: 'itself', name, kind: 'Page', about, tags, mark: inLeft(name) })
  const title = (view: ViewName) => viewLook(view).title

  const tabPlaces = [...from.tabs].map((tab): Place => ({
    id: `tab:${tab.id}`, name: tab.label, within: title('Project'), view: 'Project', read: true,
    draw: seen('Project', tab.id), go: () => go.tab(tab.id), things: [itself(tab.label, tab.title, tab.tags)],
  }))

  const palette: Place = {
    id: 'palette', name: 'Blocks', within: title('Code'), view: 'Code', draw: seen('Code', '', { ...LISTS, unfolded: true }), go: () => go.palette(),
    things: paletteBlocks(blocks).flatMap(({ block, operations }): Thing[] => [
      { id: block.id, name: block.alias, kind: 'Block', tags: `${block.id} ${block.tags.join(' ')}`, about: block.description, mark: inLeft(block.alias), go: () => go.palette(block.id) },
      ...operations.map((v): Thing => ({ id: `${block.id}#${v.id}`, name: v.alias, kind: `${block.alias} block`, tags: v.id, about: v.description ?? '', mark: inLeft(v.alias), go: () => go.palette(block.id) })),
    ]),
  }
  const program: Place = {
    id: 'program', name: 'Program', within: title('Code'), view: 'Code', draw: seen('Code'), go: () => go.palette(),
    things: blocks.program.blocks.map((b): Thing => ({ id: b.id, name: blocks.nameOf(b.id) ?? '', kind: 'Block of the program', tags: `${b.type} ${blocks.catalog.get(b.type)?.alias ?? ''}`, mark: { key: `block:${b.id}`, side: 'centre' }, go: () => go.block(b.id) })),
  }
  const variables: Place = {
    id: 'variables', name: 'Variables', within: title('Code'), view: 'Code', draw: seen('Code', '', { ...LISTS, code: 'variables' }), go: () => go.variables(),
    things: [itself('Variables'), ...flattenVariables(code.tree).map((v): Thing => ({ id: v.id, name: v.name, kind: v.kind === 'folder' ? 'Folder' : 'Variable', mark: inLeft(v.name), go: () => go.variables(v.id) }))],
  }

  // The canvas as a whole, whatever part of it the user looks at now.
  const all = wiring.parts.map((p) => partRect(p, wiring.places.get(p.key)!))
  const fitted: WiringState = { ...wiring, view: { viewport: { current: fitView(all, { width: PICTURE.w - 310, height: PICTURE.h }, 0.1) }, surfaceSize: { current: { width: 0, height: 0 } } } }
  const own = devices.devices.filter((d) => d.board === undefined && !isInterfaceType(d.type))
  const canvas: Place = {
    id: 'devices', name: 'Canvas', within: title('Devices'), view: 'Devices',
    draw: seen('Devices', '', LISTS, <WiringCanvas state={fitted} devices={devices} onOpenDetails={() => undefined} />), go: go.canvas,
    things: own.map((d): Thing => {
      const part = wiring.parts.find((p) => p.device?.id === d.id)
      return { id: String(d.id), name: d.name, kind: d.system ? 'Device of the board' : 'Device', tags: `${d.type?.label ?? ''} ${d.type?.tags.join(' ') ?? ''}`, mark: part ? { selector: `[data-part="${part.key}"]`, side: 'centre' } : inLeft(d.name), go: () => go.device(d.id) }
    }),
  }
  const actions: Place = {
    id: 'actions', name: 'Actions', within: title('Devices'), view: 'Devices', draw: seen('Devices', '', LISTS, <DevicesScreen state={{ ...devices, selection: undefined, selectedDevice: undefined }} onOpenLibrary={() => undefined} />), go: () => go.view('Devices'),
    things: devices.project.actions.map((a): Thing => ({ id: String(a.id), name: a.name, kind: 'Action', mark: inLeft(a.name), go: () => go.action(a.id) })),
  }

  const shelf: LibraryState = { ...library.state, page: { kind: 'shelf' }, shelf: 'all', query: '', words: [], found: library.state.elements }
  const elements: Place = {
    id: 'library', name: title('Library'), view: 'Library', draw: seen('Library', '', LISTS, <LibraryScreen {...library} state={shelf} />), go: () => go.element(),
    things: [itself(title('Library')), ...library.state.elements.map((e): Thing => ({ id: e.id, name: e.name, kind: 'Element', tags: `${e.id} ${e.type.tags.join(' ')} ${e.pack?.tags?.join(' ') ?? ''}`, about: e.summary, mark: { selector: `[data-element="${e.id}"]`, side: 'centre' }, go: () => go.element(e.id) }))],
  }

  const widgets: Place = {
    id: 'widgets', name: 'Widgets', within: title('Screens'), view: 'Screens', draw: seen('Screens'), go: () => go.screens('widgets'),
    things: WIDGET_KINDS.map((kind): Thing => ({ id: kind, name: kindLabel(kind), kind: 'Widget of a screen', about: WIDGETS[kind].help, mark: inLeft(kindLabel(kind)) })),
  }
  const objects: Place = {
    id: 'screens', name: title('Screens'), view: 'Screens', draw: seen('Screens', '', { ...LISTS, screens: 'screens' }), go: () => go.screens('screens'),
    things: [itself(title('Screens')), ...screens.screens.objects.map((o): Thing => ({ id: String(o.id), name: o.name, kind: kindLabel(o.kind), mark: inLeft(o.name), go: () => screens.select(o.id) }))],
  }
  const panel: Place = {
    id: 'remote', name: title('Remote'), view: 'Remote', draw: seen('Remote'), go: () => go.view('Remote', true),
    alive: (picture) => [...picture.querySelectorAll('[data-widget]')].map((tile) => {
      const def = remote.library.widgets.get(tile.getAttribute('data-widget')!)
      tile.replaceChildren()
      return def && createPortal(<WidgetInTile def={def} />, tile, def.id)
    }),
    things: [itself(title('Remote')), ...[...remote.library.widgets.values()].map((w): Thing => ({ id: w.id, name: w.label, kind: 'Widget of the Remote', tags: w.id, about: w.help, mark: inLeft(w.label) }))],
  }
  const views = (['Docs', 'Console'] as const).map((view): Place => ({ id: view, name: title(view), view, draw: seen(view), go: () => go.view(view), things: [itself(title(view))] }))
  const connection: Place = {
    id: 'connection', name: 'Connection', view: 'Project', read: true, draw: () => ({ right: from.connection }), go: go.connection,
    things: [{ ...itself('Connection', 'Connect the app to a board', 'connect scan link bluetooth usb serial mqtt'), mark: {} }],
  }
  const debug: Place = { id: 'debug', name: 'Debug', view: 'Code', read: true, draw: () => ({ right: from.debug }), go: go.debug, things: [{ ...itself('Debug', 'Run the program step by step', 'step slow'), mark: {} }] }

  return [
    { id: 'home', name: title('Project'), view: 'Project', draw: seen('Project', from.home), go: () => go.tab(from.home), things: [itself(title('Project'))], read: true },
    canvas, elements, palette, ...(program.things.length > 0 ? [program] : []), variables, objects, widgets, panel, ...(actions.things.length > 0 ? [actions] : []), ...tabPlaces, ...views, connection, debug,
  ]
}

/** The most pages of the docs that are shown for what is looked for, and parts of one. */
const PAGES_MAX = 2
const PARTS_MAX = 5

/** The pages of the docs that say the most of it. */
export const docsPages = ({ docs, strip }: Pick<FindSources, 'docs' | 'strip'>, query: string): FoundPlace[] => {
  const { index } = docs
  if (!index || !query.trim()) return []
  const parts = search(index, query).items
  const pages = [...new Set(parts.map((p) => p.page))].slice(0, PAGES_MAX)
  return pages.map((page): FoundPlace => {
    const on = parts.filter((p) => p.page === page).slice(0, PARTS_MAX)
    const at = { ...docs, at: { page }, query: '' }
    const things = on.map((p): Thing => ({ id: p.id ?? '', name: p.title, kind: p.id === undefined ? 'Page of the docs' : 'In the docs', about: p.text.slice(0, 200), minor: true, mark: inLeft(p.pageTitle), go: () => docs.open(p) }))
    const place: Place = {
      id: `docs:${page}`, name: on[0]!.pageTitle, within: viewLook('Docs').title, view: 'Docs',
      draw: () => ({ left: <><div className="side-panel-header left-strip">{strip('Docs')}</div><div className="side-panel-body"><DocsExplorer state={at} /></div></>, centre: <DocsScreen state={at} /> }),
      go: () => docs.open({ page }), things,
    }
    return { place, things }
  })
}
