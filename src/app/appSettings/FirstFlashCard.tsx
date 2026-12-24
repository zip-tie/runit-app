import { errorText } from '@backend'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Cpu, RefreshCw, Trash2, Upload, Usb, X } from 'lucide-react'
import { ActionRow, Badge, Button, Card, ChoiceField, Dialog, FieldError, FormGrid, FormRow, ScreenNote, Switch } from '@ui/components'
import { desktop } from '../desktop'
import type { SerialPortChoice } from '../desktop'
import { flashFirmware, loadFirmwareManifest, webSerialSupported } from './flasher'
import type { CustomBinary, FirmwareManifest, FlashProgress } from './flasher'
import './FirstFlash.css'

/*
 * First flash card inside App settings: flashes the latest bundled runIT firmware image (ESP32-S3 / ESP32) or a custom
 * .bin straight over USB using Web Serial + esptool-js, with no ESP-IDF or Python needed on the user's machine.
 */

const BAUD_CHOICES = [
  { value: '460800', label: '460 800 baud', description: 'Recommended balance of speed and stability' },
  { value: '921600', label: '921 600 baud', description: 'Fastest (USB-JTAG / good cable)' },
  { value: '115200', label: '115 200 baud', description: 'Safest fallback for noisy USB-UART bridges' },
]

const OFFSET_CHOICES = [
  { value: '0', label: '0x0 (merged full image)' },
  { value: '4096', label: '0x1000 (ESP32 bootloader)' },
  { value: '65536', label: '0x10000 (app firmware only)' },
]

const formatSize = (bytes: number): string =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(2)} MB` : `${Math.round(bytes / 1024)} KB`

const formatDate = (iso?: string): string => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString()
}

export function FirstFlashCard() {
  const [manifest, setManifest] = useState<FirmwareManifest>({ images: [] })
  const [loadingManifest, setLoadingManifest] = useState(true)
  const [target, setTarget] = useState<string>('auto')
  const [baud, setBaud] = useState<string>('460800')
  const [eraseAll, setEraseAll] = useState(false)
  const [custom, setCustom] = useState<CustomBinary>()
  const [customOffset, setCustomOffset] = useState<string>('0')
  const [flashing, setFlashing] = useState(false)
  const [progress, setProgress] = useState<FlashProgress>()
  const [error, setError] = useState<string>()
  const [logs, setLogs] = useState<string[]>([])
  const [serialPorts, setSerialPorts] = useState<readonly SerialPortChoice[]>()
  const logRef = useRef<HTMLPreElement>(null)

  const refreshManifest = useCallback(async () => {
    setLoadingManifest(true)
    const next = await loadFirmwareManifest()
    setManifest(next)
    setLoadingManifest(false)
  }, [])

  useEffect(() => { void refreshManifest() }, [refreshManifest])

  useEffect(() => {
    if (!desktop?.serial) return
    return desktop.serial.onPorts((ports) => setSerialPorts(ports))
  }, [])

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [logs])

  const chooseCustomFile = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.bin,application/octet-stream'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      const data = new Uint8Array(await file.arrayBuffer())
      setCustom({ name: file.name, address: Number(customOffset) || 0, data })
      setTarget('custom')
      setError(undefined)
    }
    input.click()
  }

  const pickPort = (portId: string) => {
    setSerialPorts(undefined)
    desktop?.serial?.select(portId)
  }

  const startFlash = async () => {
    setError(undefined)
    setLogs([])
    setFlashing(true)
    try {
      await flashFirmware({
        target,
        manifest,
        custom: custom ? { ...custom, address: Number(customOffset) || 0 } : undefined,
        baudrate: Number(baud) || 460800,
        eraseAll,
        onLog: (line) => setLogs((prev) => [...prev.slice(-199), line]),
        onProgress: (p) => setProgress(p),
      })
    } catch (err) {
      const msg = errorText(err)
      // Cancelling the port chooser is not an error to alarm about.
      if (!/No port selected|cancelled|canceled|AbortError/i.test(msg)) {
        setError(msg)
      } else {
        setProgress(undefined)
      }
    } finally {
      setSerialPorts(undefined)
      setFlashing(false)
    }
  }

  const supported = webSerialSupported()
  const targetChoices = [
    ...(manifest.images.length > 0
      ? [{ value: 'auto', label: 'Auto-detect chip (latest bundled)', description: 'Reads chip ID over USB and flashes the matching image' }]
      : []),
    ...manifest.images.map((im) => ({
      value: im.id,
      label: im.label,
      description: `${formatSize(im.totalBytes)}${im.gitRev ? ` · rev ${im.gitRev}` : ''}`,
    })),
    { value: 'custom', label: 'Custom .bin file…', description: custom ? `${custom.name} (${formatSize(custom.data.length)})` : 'Flash any local ESP32 binary' },
  ]

  const effectiveTarget = targetChoices.some((c) => c.value === target) ? target : (targetChoices[0]?.value ?? 'custom')
  const canFlash = supported && !flashing && (effectiveTarget !== 'custom' || custom !== undefined)

  return (
    <div className="first-flash">
      {!supported && (
        <ScreenNote>
          Web Serial is not supported in this browser. Open the runIT desktop app, Chrome, or Edge to flash boards over USB.
        </ScreenNote>
      )}

      <div className="first-flash-images">
        <div className="first-flash-images-head">
          <span>Bundled firmware images</span>
          <Button size="sm" disabled={loadingManifest || flashing} onClick={() => void refreshManifest()}>
            <RefreshCw aria-hidden="true" />Reload
          </Button>
        </div>
        {manifest.images.length === 0 ? (
          <ScreenNote>
            No bundled firmware binaries found yet. Build the firmware in <code>runit-esp</code> and run <code>npm run sync</code>, or pick a custom <code>.bin</code> file below.
          </ScreenNote>
        ) : (
          <div className="first-flash-list">
            {manifest.images.map((im) => (
              <div key={im.id} className="first-flash-item">
                <Cpu aria-hidden="true" className="first-flash-item-icon" />
                <div className="first-flash-item-info">
                  <strong>{im.label}</strong>
                  <span>
                    {formatSize(im.totalBytes)}
                    {im.gitRev ? ` · ${im.gitRev}` : ''}
                    {im.builtAt ? ` · ${formatDate(im.builtAt)}` : ''}
                  </span>
                </div>
                <Badge tone="info" size="compact">{im.flashSize}</Badge>
              </div>
            ))}
          </div>
        )}
      </div>

      <FormGrid>
        <FormRow label="Firmware image" note="Auto-detect reads the connected chip (ESP32 vs ESP32-S3) and picks the matching bundled build automatically.">
          <ChoiceField<string>
            aria-label="Firmware image"
            value={effectiveTarget}
            choices={targetChoices}
            onChange={(next) => {
              if (!next) return
              setTarget(next)
              setError(undefined)
            }}
          />
        </FormRow>
        <FormRow label="Baud rate" note="Lower to 115 200 if flashing drops out on a long USB cable.">
          <ChoiceField<string> aria-label="Baud rate" value={baud} choices={BAUD_CHOICES} onChange={(next) => next && setBaud(next)} />
        </FormRow>

        {effectiveTarget === 'custom' && (
          <>
            <FormRow label="Binary file">
              <ActionRow inline>
                <Button size="sm" disabled={flashing} onClick={chooseCustomFile}>
                  <Upload aria-hidden="true" />{custom ? 'Change .bin' : 'Choose .bin'}
                </Button>
                {custom && <span className="first-flash-file">{custom.name} ({formatSize(custom.data.length)})</span>}
              </ActionRow>
            </FormRow>
            <FormRow label="Flash offset" note="Use 0x0 for a merged image, or 0x10000 for an app-only build (runIT.bin).">
              <ChoiceField<string> aria-label="Flash offset" value={customOffset} choices={OFFSET_CHOICES} onChange={(next) => next && setCustomOffset(next)} />
            </FormRow>
          </>
        )}

        <FormRow className="is-wide" label="Erase entire flash" note="Wipes NVS, Wi-Fi credentials, and any previous project before writing (clean first flash).">
          <Switch label={eraseAll ? 'On' : 'Off'} checked={eraseAll} disabled={flashing} onChange={setEraseAll} />
        </FormRow>
      </FormGrid>

      <ActionRow>
        <Button variant="primary" disabled={!canFlash} onClick={() => void startFlash()}>
          <Usb aria-hidden="true" />{flashing ? 'Flashing…' : 'Flash board over USB'}
        </Button>
        {logs.length > 0 && !flashing && (
          <Button size="sm" onClick={() => { setLogs([]); setProgress(undefined) }}>
            <Trash2 aria-hidden="true" />Clear log
          </Button>
        )}
      </ActionRow>

      {progress && (
        <div className="first-flash-progress">
          <div className="first-flash-progress-head">
            <span>{progress.stage}</span>
            <span>{Math.round(progress.fraction * 100)} %</span>
          </div>
          <div className="first-flash-bar">
            <div className="first-flash-bar-fill" style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
          </div>
        </div>
      )}

      {error && <FieldError>{error}</FieldError>}

      {logs.length > 0 && (
        <pre ref={logRef} className="first-flash-log">{logs.join('\n')}</pre>
      )}

      {serialPorts !== undefined && (
        <Dialog label="Select USB serial port" onCancel={() => pickPort('')}>
          <Card
            title="Select USB serial port"
            help="Connect your ESP32 board over USB. If it does not enter bootloader automatically, hold BOOT while pressing EN/RESET."
            actions={<Button size="sm" onClick={() => pickPort('')}><X aria-hidden="true" />Cancel</Button>}
          >
            {serialPorts.length === 0 ? (
              <ScreenNote>No USB serial ports detected. Plug in the board and try again.</ScreenNote>
            ) : (
              <div className="first-flash-ports">
                {serialPorts.map((p) => (
                  <button key={p.portId} type="button" className="first-flash-port" onClick={() => pickPort(p.portId)}>
                    <Usb aria-hidden="true" />
                    <div className="first-flash-port-info">
                      <strong>{p.portName}</strong>
                      <span>
                        {p.displayName !== p.portName ? p.displayName : 'USB Serial Device'}
                        {p.vendorId && p.productId ? ` (${p.vendorId}:${p.productId})` : ''}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </Dialog>
      )}
    </div>
  )
}
