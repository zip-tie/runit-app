import { useMemo } from 'react'
import { PageShell, ScreenNote } from '@ui/components'
import { pageHtml, pathTo } from './docs'
import { DocsFrame } from './DocsFrame'
import type { DocsState } from './useDocs'

/** The Docs view: the page chosen in the left panel or by a link. A device has its page in the library (ElementPage.tsx), the same one. */
export function DocsScreen({ state }: { state: DocsState }) {
  const { docs, at } = state
  const html = useMemo(() => docs && pageHtml(docs, at.page), [docs, at.page])
  if (!docs || html === undefined) return <PageShell><ScreenNote>{state.missing ? 'This app was built without the docs.' : 'Reading the docs…'}</ScreenNote></PageShell>
  return <DocsFrame key={at.page} docs={docs} html={html} title={`Docs: ${pathTo(docs.tree, at).at(-1)?.title ?? at.page}`} show={at} onLink={(href) => state.follow(at.page, href)} />
}
