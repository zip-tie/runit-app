import { Copy } from 'lucide-react'
import { Badge, Button, DisclosureSection, ScreenNote, useErrorToast } from '@ui/components'
import { errorText } from '@backend'
import { API_ERRORS, API_REQUESTS } from '../remote/apiDocs'
import './ApiReference.css'

/** A text to copy: an example, or what answers it. */
function Code({ label, text, copy = false }: { label: string; text: string; copy?: boolean }) {
  const { showError } = useErrorToast()
  return (
    <div className="api-code">
      <span className="api-label">{label}</span>
      <pre><code>{text}</code></pre>
      {copy && <Button size="sm" aria-label="Copy the example" title="Copy" onClick={() => { navigator.clipboard.writeText(text).catch((failure) => showError(errorText(failure))) }}><Copy aria-hidden="true" /></Button>}
    </div>
  )
}

/** The remote API's requests, each with what it takes, an example for the address it is `at` and its answer. */
export function ApiReference({ at }: { at: string }) {
  return (
    <div className="api-reference">
      <ScreenNote>The curl examples are for bash and the Windows command prompt. In PowerShell 7 put the JSON in single quotes, without the backslashes.</ScreenNote>
      {API_REQUESTS.map((r) => (
        <DisclosureSection key={`${r.method} ${r.path}`} label={`${r.path === '/ws' ? 'WebSocket' : r.method} ${r.path}`}>
          <p>{r.does}</p>
          {r.takes && <dl>{r.takes.map(([name, text]) => <div key={name}><dt><code>{name}</code></dt><dd>{text}</dd></div>)}</dl>}
          <Code label="Example" text={r.example(at)} copy />
          <Code label="Answer" text={r.answer} />
        </DisclosureSection>
      ))}
      <DisclosureSection label="Errors">
        <ScreenNote>An error is {'{"error": "…"}'} with one of these.</ScreenNote>
        <dl>{API_ERRORS.map(([status, why]) => <div key={status}><dt><Badge tone="info">{status}</Badge></dt><dd>{why}</dd></div>)}</dl>
      </DisclosureSection>
    </div>
  )
}
