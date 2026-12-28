import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen } from 'lucide-react'
import type { CatalogEntry, ServiceCatalog } from '@backend'
import { Button, ScreenNote, SegmentedSwitch } from '@ui/components'
import type { DocsState } from '../docs/useDocs'
import { cLines } from './cSource'
import { operationsOf } from './operations'
import type { Operation } from './operations'

/* What a driver does, a package's or one of the firmware, and the C it does it with: a click on an operation goes to its lines. */

const CodeLines = memo(function CodeLines({ source, marked }: { source: string; marked: number | undefined }) {
  const lines = useMemo(() => cLines(source), [source])
  return (
    <>
      {lines.map((line, i) => (
        <div key={i} className={`code-line ${marked === i + 1 ? 'is-marked' : ''}`.trim()} data-line={i + 1}>
          {line.map((token, k) => (token.kind === 'plain' ? token.text : <span key={k} className={`c-${token.kind}`}>{token.text}</span>))}
        </div>
      ))}
    </>
  )
})

function OperationRow({ operation, onGo }: { operation: Operation; onGo: (at: NonNullable<Operation['at']>) => void }) {
  const { name, description, takes, gives, at } = operation
  return (
    <tr className={at ? 'is-link' : undefined} title={description} onClick={at && (() => onGo(at))}>
      <th scope="row">{name}</th>
      <td>{takes}</td>
      <td>{gives}</td>
      <td className="package-operation-line">{at ? <Button size="sm" title={`Show it in ${at.file}`}>line {at.line}</Button> : <span title="The firmware does it for the driver">firmware</span>}</td>
    </tr>
  )
}

export function DriverCode({ sources, type, catalog, docs }: { sources: Readonly<Record<string, string>>; type: CatalogEntry; catalog: ServiceCatalog; docs: DocsState }) {
  const names = Object.keys(sources)
  const [name, setName] = useState(names[0])
  // A new object with every click, so that a second one on the same operation goes there again.
  const [marked, setMarked] = useState<NonNullable<Operation['at']>>()
  const box = useRef<HTMLDivElement>(null)
  const operations = useMemo(() => operationsOf(catalog, type, sources), [catalog, type, sources])
  const groups = [...new Map(operations.map((o) => [o.of, o.group]))]

  useEffect(() => {
    if (!marked) return
    const line = box.current?.querySelector<HTMLElement>(`[data-line="${marked.line}"]`)
    if (line) box.current!.scrollTo({ top: Math.max(0, line.offsetTop - 60) })
    box.current?.scrollIntoView({ block: 'nearest' })
  }, [marked])

  return (
    <>
      <h3 className="package-code-title">Operations</h3>
      <table className="package-operations">
        <thead><tr><th>Name</th><th>Takes</th><th>Answers</th><th /></tr></thead>
        {groups.map(([of, group]) => (
          <tbody key={of}>
            <tr>
              <th className="package-operation-group" colSpan={3} scope="rowgroup">{group}</th>
              <td className="package-operation-line">{docs.docs?.contracts[of] && <Button size="icon-sm" aria-label={`${group} in the docs`} title={`What ${group} is: in the docs`} onClick={() => docs.open({ page: docs.docs!.contracts[of]!.page }, type.id)}><BookOpen aria-hidden="true" /></Button>}</td>
            </tr>
            {operations.filter((o) => o.of === of).map((o) => <OperationRow key={o.key} operation={o} onGo={(at) => { setName(at.file); setMarked({ ...at }) }} />)}
          </tbody>
        ))}
      </table>
      <h3 className="package-code-title">Source</h3>
      {name === undefined
        ? <ScreenNote>The app has no source of it.</ScreenNote>
        : (
          <>
            {names.length > 1 && <SegmentedSwitch className="package-files" label="The file shown" value={name} options={names.map((n) => [n, n.slice(n.lastIndexOf('/') + 1)] as const)} onChange={(next) => { setName(next); setMarked(undefined); box.current?.scrollTo({ top: 0 }) }} />}
            <div ref={box} className="package-code" tabIndex={0} role="region" aria-label={name}>
              <CodeLines source={sources[name]!} marked={marked?.file === name ? marked.line : undefined} />
            </div>
          </>
        )}
    </>
  )
}
