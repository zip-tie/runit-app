import { useEffect, useState } from 'react'
import type { Services } from '@backend'
import { Badge, PaletteSectionHeader, ScreenNote } from '@ui/components'
import { usePersistedFlag } from '@ui/hooks/useStorage'
import { followCounters } from './counters'
import type { CountersReading } from './counters'
import './Counters.css'

/*
 * The board's counters (counters.ts) in the Console's left panel, under what the errors are about. They are read only while they
 * are seen: the section open, its board's view shown and the board connected. A read that fails is said here, never in a toast.
 */

const useCounters = (services: Services, on: boolean): { readonly reading?: CountersReading; readonly failed?: string } => {
  const [state, setState] = useState<{ readonly reading?: CountersReading; readonly failed?: string }>({})
  useEffect(() => {
    if (!on) return
    const stop = followCounters(services, {
      onRead: (reading) => setState({ reading }),
      onFailed: (failed) => setState((s) => ({ ...s, failed })),
    })
    return () => { stop(); setState({}) }
  }, [services, on])
  return state
}

export function CountersSection({ services, connected, active }: { services: Services; connected: boolean; active: boolean }) {
  const [open, setOpen] = usePersistedFlag('runit.console.counters', true)
  const { reading, failed } = useCounters(services, open && connected && active)
  const hidden = reading ? reading.total - reading.counters.length : 0
  return (
    <section className="counters" data-help="What the board's modules counted since the board started, such as events a full queue lost. Read every 10 seconds while this list is open.">
      <PaletteSectionHeader label="Counters" count={reading?.total ?? 0} open={open} onToggle={() => setOpen(!open)} />
      {open && (
        <>
          {reading && reading.counters.length > 0 && (
            <dl className="counters-list">
              {reading.counters.map((c) => (
                <div key={c.code} className="counters-row" title={c.description}>
                  <dt>{c.name}</dt>
                  <dd><Badge tone={c.count > 0 ? 'warning' : 'neutral'} title="Since the board started">{c.count}</Badge></dd>
                </div>
              ))}
            </dl>
          )}
          {!connected
            ? <ScreenNote>Connect the board to see its counters.</ScreenNote>
            : failed !== undefined
            ? <ScreenNote>The counters could not be read: {failed}</ScreenNote>
            : !reading
            ? <ScreenNote>Reading the counters…</ScreenNote>
            : reading.total === 0
            ? <ScreenNote>The board has no counters.</ScreenNote>
            : hidden > 0 && <ScreenNote>{hidden} more did not fit in the board's answer.</ScreenNote>}
        </>
      )}
    </section>
  )
}
