import { useEffect, useState } from 'react'
import { Download, RefreshCw, Upload } from 'lucide-react'
import { errorText, getRuntimeBundle, initRuntimeBundle, packRuntimeBundle, setRuntimeBundle, unpackRuntimeBundle } from '@backend'
import { ActionRow, Badge, Button, FormGrid, FormRow, PageShell, ScreenNote, SegmentedSwitch, Slider } from '@ui/components'
import { JsonLayoutRenderer } from '@ui/framework'
import type { LayoutNode } from '@ui/framework'
import workspaceSpec from '../ui-specs/workspace.json'
import { useAppPrefs } from './AppPrefs'
import { FirstFlashCard } from './FirstFlashCard'
import { RestApiCard } from './RestApiCard'
import { ShortcutsCard } from './ShortcutsCard'

/*
 * The Project view's App settings tab: rendered declaratively from `ui-specs/workspace.json` (`appSettingsLayout`) via
 * `JsonLayoutRenderer`, with slots for theme/zoom controls and the runtime descriptor bundle inspector.
 */

const percent = (factor: number) => `${Math.round(factor * 100)} %`

export function AppSettingsScreen() {
  const prefs = useAppPrefs()
  const { theme, setTheme: onTheme, accent, setAccent, zoom } = prefs
  const [bundle, setBundle] = useState(() => getRuntimeBundle())
  const [packKb, setPackKb] = useState<string | undefined>()
  const [status, setStatus] = useState<string | undefined>()

  useEffect(() => {
    let active = true
    packRuntimeBundle(bundle)
      .then((bytes) => { if (active) setPackKb(`${(bytes.byteLength / 1024).toFixed(1)} KB`) })
      .catch(() => { if (active) setPackKb(undefined) })
    return () => { active = false }
  }, [bundle])

  const reloadExternal = async () => {
    const loaded = await initRuntimeBundle()
    const next = getRuntimeBundle()
    setBundle(next)
    setStatus(loaded ? `Reloaded from ${next.source}` : 'No external descriptors/ folder found (using bundled JSONs).')
  }

  const exportPack = async () => {
    const bytes = await packRuntimeBundle(bundle)
    const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/gzip' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'bundle.pack.json.gz'
    a.click()
    URL.revokeObjectURL(url)
    setStatus(`Exported bundle.pack.json.gz (${(bytes.byteLength / 1024).toFixed(1)} KB).`)
  }

  const importPack = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.gz,application/gzip'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const payload = await unpackRuntimeBundle(bytes, file.name)
        setRuntimeBundle(payload)
        setBundle(getRuntimeBundle())
        setStatus(`Loaded ${file.name} (${(bytes.byteLength / 1024).toFixed(1)} KB) into runtime catalog.`)
      } catch (err) {
        setStatus(`Failed to load bundle: ${errorText(err)}`)
      }
    }
    input.click()
  }

  const values = {
    sliders: prefs.sliders,
    switches: prefs.switches,
    builtInEdits: prefs.builtInEdits,
  }

  const onChange = (id: string, value: unknown) => {
    const on = Boolean(value)
    if (id === 'sliders') prefs.setSliders(on)
    else if (id === 'switches') prefs.setSwitches(on)
    else if (id === 'builtInEdits') prefs.setBuiltInEdits(on)
  }

  return (
    <PageShell>
      <JsonLayoutRenderer
        nodes={workspaceSpec.appSettingsLayout as unknown as readonly LayoutNode[]}
        values={values}
        onChange={onChange}
        slots={{
          appearance: () => (
            <FormGrid>
              <FormRow label="Theme">
                <SegmentedSwitch label="Theme" value={theme} options={[['dark', 'Dark'], ['light', 'Light']]} onChange={onTheme} />
              </FormRow>
              <FormRow label="Leading colour">
                <SegmentedSwitch label="Leading colour" value={accent} options={[['orange', 'Orange'], ['blue', 'Blue']]} onChange={setAccent} />
              </FormRow>
              <FormRow label="Interface scale" note="Ctrl + / Ctrl − also change it, Ctrl 0 resets to 130 %.">
                {zoom.zoom === undefined
                  ? <ScreenNote>Available in the desktop app. In a browser, use browser zoom (Ctrl + / Ctrl −).</ScreenNote>
                  : <Slider label="Interface scale" min={0.7} max={2} step={0.1} value={zoom.zoom} format={percent} onChange={zoom.setZoom} />}
              </FormRow>
            </FormGrid>
          ),
          shortcuts: () => <ShortcutsCard />,
          'rest-api': () => <RestApiCard />,
          'first-flash': () => <FirstFlashCard />,
          descriptors: () => (
            <>
              <FormGrid>
                <FormRow label="Active source">
                  <span className="ui-kv-value"><Badge tone={bundle.source === 'bundled' ? 'info' : 'success'}>{bundle.source}</Badge></span>
                </FormRow>
                <FormRow label="Compact pack size" note="Gzip-9 single-file pack (`bundle.pack.json.gz`) for sharing or hot-reloading UI & firmware descriptors without rebuilding the app.">
                  <span className="ui-kv-value">{packKb ?? '…'}</span>
                </FormRow>
                <FormRow className="is-wide" label="Contents">
                  <span className="ui-kv-value">
                    {bundle.devices.length} devices · {bundle.contracts.length} contracts · {bundle.services.length} services · {bundle.blocks.length} blocks · {Object.keys(bundle.boards).length} boards
                  </span>
                </FormRow>
              </FormGrid>
              <ActionRow>
                <Button size="sm" onClick={reloadExternal}><RefreshCw aria-hidden="true" />Reload descriptors</Button>
                <Button size="sm" onClick={exportPack}><Download aria-hidden="true" />Export .gz pack</Button>
                <Button size="sm" onClick={importPack}><Upload aria-hidden="true" />Load .gz pack</Button>
              </ActionRow>
              {status && <ScreenNote>{status}</ScreenNote>}
            </>
          ),
        }}
      />
    </PageShell>
  )
}
