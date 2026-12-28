import { useMemo, useState } from 'react'
import { Badge, PaletteSearch, PaletteSectionHeader, ScreenNote, TreeChildren, TreeDisclosure, TreeSlab } from '@ui/components'
import { search } from '../library/search'
import { isEmptyPage, pathTo, placeOf } from './docs'
import type { Docs, DocsNode } from './docs'
import type { DocsState } from './useDocs'
import './Docs.css'

/** The most parts the search shows. */
const FOUND_MAX = 30

const countOf = (node: DocsNode): number => (node.children ?? []).reduce((sum, child) => sum + 1 + countOf(child), 0)

/** The Docs view's left panel: the tree of the pages, or what the search found. */
export function DocsExplorer({ state }: { state: DocsState }) {
  const { docs, index, at, query } = state
  const found = useMemo(() => (index && query.trim() ? search(index, query).items.slice(0, FOUND_MAX) : undefined), [index, query])
  if (!docs) return <div className="docs-explorer"><ScreenNote>{state.missing ? 'This app was built without the docs.' : 'Reading the docs…'}</ScreenNote></div>
  return (
    <div className="docs-explorer">
      <PaletteSearch value={query} onChange={state.look} label="Search the docs" placeholder="Search the docs" onEnter={() => { if (found?.[0]) state.open(found[0]) }} />
      {found
        ? found.length === 0
          ? <ScreenNote>Nothing found.</ScreenNote>
          : found.map((part) => (
            <TreeSlab key={`${part.page}#${part.id ?? ''}`} label={part.title} title={part.text.slice(0, 200) || part.title} selected={part.page === at.page && part.id === at.id}
              {...(part.id === undefined ? {} : { badges: <span className="docs-found-page">{part.pageTitle}</span> })} onClick={() => state.open(part)} />
          ))
        : <Tree docs={docs} state={state} />}
    </div>
  )
}

function Tree({ docs, state }: { docs: Docs; state: DocsState }) {
  const path = pathTo(docs.tree, state.at)
  const here = path.at(-1)
  // What the user opened or closed; the way to the page shown is open otherwise.
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(new Map())
  const isOpen = (node: DocsNode) => turned.get(node.title + node.href) ?? (path.length < 2 ? docs.tree.children!.includes(node) : path.includes(node))
  const turn = (node: DocsNode) => setTurned(new Map(turned).set(node.title + node.href, !isOpen(node)))
  const row = (node: DocsNode) => {
    const place = placeOf(node.href)
    const empty = node.planned || (place.id === undefined && isEmptyPage(docs, place.page))
    return (
      <div key={node.title + node.href}>
        <TreeSlab label={node.title} selected={node.href === here?.href} {...(empty ? { badges: <Badge size="compact">not written yet</Badge> } : {})}
          {...(node.children ? { disclosure: <TreeDisclosure open={isOpen(node)} onToggle={() => turn(node)} /> } : {})} onClick={() => state.open(place)} />
        {node.children && <TreeChildren open={isOpen(node)}>{node.children.map(row)}</TreeChildren>}
      </div>
    )
  }
  return (
    <>
      <TreeSlab label="Overview" selected={here === docs.tree} onClick={() => state.open(placeOf(docs.tree.href))} />
      {docs.tree.children!.map((part) => (
        <section key={part.title}>
          <PaletteSectionHeader label={part.title} count={countOf(part)} open={isOpen(part)} onToggle={() => turn(part)} />
          {isOpen(part) && <>{row({ title: 'Overview', href: part.href })}{part.children?.map(row)}</>}
        </section>
      ))}
    </>
  )
}
