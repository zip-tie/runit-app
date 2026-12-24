import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Activity, Play, PlugZap, RotateCcw, Sparkles, Square, Unplug } from 'lucide-react'
import { bundledEnums } from '@backend'
import type { CatalogEntry, FieldValues, SimHardware } from '@backend'
import { ActionRow, Badge, Button, ChoiceField, DisclosureSection, EditableField, FormGrid, FormRow, NumberField, PageShell, ScreenNote, Slider, Switch, useErrorToast } from '@ui/components'
import { JsonLayoutRenderer } from '@ui/framework'
import type { LayoutNode } from '@ui/framework'
import workspaceSpec from '../ui-specs/workspace.json'
import type { Choice } from '@ui/components'
import type { PartState } from '../devices/useBoardProfile'
import { FieldsForm } from '../devices/FieldsForm'
import { boardDisplays, dutyOfPercent, percentOfDuty, spiBus, withScreen } from './display'
import { displayOrientation, effectiveRotation, EMPTY_SCREENS, isRotation, renderLimits, renderSettings, setRenderSetting, setScreenRotation, withScreens } from '../screens/screens'
import type { ScreenRotation } from '../screens/screens'
import { DEVICE_COMMANDS, baseConfig, showAnswer } from '../devices/devices'
import type { DeviceInfo } from '../devices/devices'
import type { DevicesState } from '../devices/useDevices'
import { useBusy } from '../useBusy'
import { PresetField } from '../devices/PresetField'
import { NEEDS_BOARD } from '../connection/needsBoard'
import { DisplayPicture, useSimDisplay } from '../sim/DisplayPicture'
import { noPictureText } from '../sim/simView'

/** No device (`SYS_DEVICE_ID_NONE` in enums.json): an empty adapter's display, a screen with no touch. */
const DEVICE_NONE = bundledEnums().device_id!.members.find((m) => m.name === 'SYS_DEVICE_ID_NONE')!.value

/** The field a write of a command of a service or contract takes, as its descriptor gives it (choices, range, default). */
const writeField = (entry: CatalogEntry, command: string, id: string) =>
  entry.commands.get(command)!.write!.args!.fields.find((f) => f.id === id)!

type RenderPhase = 'idle' | 'stopped' | 'running'

/** The screen's panel: its wiring/presets, live Install/Uninstall/Reset, backlight PWM slider and health read. */
function DisplayPanel({ device, devices, onBeforeRemove, tools }: {
  device: DeviceInfo
  devices: DevicesState
  onBeforeRemove?: () => Promise<void>
  /** The engine's seldom-used buttons, with the panel's under Advanced. */
  tools?: ReactNode
}) {
  const { showError } = useErrorToast()
  const type = device.type
  const present = devices.isPresent(device.id)
  const own = devices.project.devices.find((d) => d.id === device.id)
  const { busy, run: go } = useBusy(devices.explain, devices.probe)
  const backlight = writeField(devices.services.catalog.contract('DISPLAY'), 'BACKLIGHT', 'brightness_duty')
  const [brightness, setBrightness] = useState<number>(typeof device.config.brightness_default === 'number' ? device.config.brightness_default : backlight.max!)
  const [healthText, setHealthText] = useState<string | undefined>()

  useEffect(() => {
    if (!present) {
      setHealthText(undefined)
      return
    }
    let cancelled = false
    devices.services.device(device.id, 'DISPLAY', 'BACKLIGHT', undefined, { side: 'read' })
      .then(({ value }) => {
        if (!cancelled && value && typeof value === 'object' && !Array.isArray(value)) {
          const duty = (value as { brightness_duty?: unknown }).brightness_duty
          if (typeof duty === 'number') setBrightness(duty)
        }
      })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [present, device.id, devices.services])

  const install = () => own && go(async () => {
    if (present) await onBeforeRemove?.()
    await devices.install(own)
  })

  const uninstall = () => go(async () => {
    await onBeforeRemove?.()
    await devices.uninstall(device.id)
  })
  const reset = () => go(() => devices.services.device(device.id, devices.lifecycle.id, DEVICE_COMMANDS.reset))

  const changeBrightness = (duty: number) => {
    setBrightness(duty)
    if (!present) return
    void devices.services.device(device.id, 'DISPLAY', 'BACKLIGHT', { brightness_duty: duty }, { side: 'write' })
      .catch((failure) => showError(devices.explain(failure)))
  }

  const checkHealth = () => go(async () => {
    const { value } = await devices.services.device(device.id, 'DISPLAY', 'HEALTH', undefined, { side: 'read' })
    const command = devices.services.catalog.contract('DISPLAY').commands.get('HEALTH')
    if (command) setHealthText(showAnswer(command, 'read', value, devices.nameOf, devices.pinName, device.id))
  })

  const context = { devices: devices.devices, own: device, board: devices.board }

  return (
    <>
      {present && (
        <FormGrid>
          <FormRow className="is-wide" label="Backlight">
            <Slider
              label="Backlight"
              disabled={!present || busy}
              value={percentOfDuty(brightness, backlight.max!)}
              min={0}
              max={100}
              step={1}
              format={(n) => `${n}%`}
              onChange={(percent) => changeBrightness(dutyOfPercent(percent, backlight.max!))}
            />
          </FormRow>
        </FormGrid>
      )}
      {healthText && <ScreenNote>{healthText}</ScreenNote>}
      {type?.config && (
        <DisclosureSection label="Panel configuration" defaultOpen={!present}>
          {!device.system && (
            <FormGrid>
              <FormRow label="Name">
                <EditableField value={device.name} maxLength={48} aria-label="Display name"
                  onChange={(name) => devices.updateDevice(device.id, (d) => ({ ...d, name }), `device-name:${device.id}`)} />
              </FormRow>
              {type.presets && type.presets.length > 0 && (
                <FormRow label="Preset">
                  <PresetField label="Display preset" devices={devices.devices} presets={type.presets} config={device.config}
                    onApply={(values) => devices.updateDevice(device.id, (d) => ({ ...d, config: { ...d.config, ...values } }))} />
                </FormRow>
              )}
            </FormGrid>
          )}
          <FieldsForm
            layout={type.config}
            values={device.config}
            context={context}
            disabled={device.system}
            onChange={(config: FieldValues) => devices.updateDevice(device.id, (d) => ({ ...d, config }), `device-config:${device.id}`)}
          />
          {!device.system && (
            <ActionRow>
              <Button size="sm" onClick={() => devices.updateDevice(device.id, (d) => ({ ...d, config: baseConfig(type, devices.board, devices.scope) }))}>
                <RotateCcw aria-hidden="true" />Defaults
              </Button>
            </ActionRow>
          )}
        </DisclosureSection>
      )}
      <DisclosureSection label="Advanced">
        <ActionRow>
          {tools}
          {own && (
            <>
              <Button size="sm" disabled={!devices.connected || busy}
                title={present ? 'Reinstall on the board with current settings' : 'Install on the board now'}
                onClick={() => void install()}>
                <PlugZap aria-hidden="true" />{present ? 'Reinstall' : 'Install'}
              </Button>
              {present && (
                <Button size="sm" disabled={!devices.connected || busy} title="Uninstall from the board" onClick={() => void uninstall()}>
                  <Unplug aria-hidden="true" />Uninstall
                </Button>
              )}
            </>
          )}
          <Button size="sm" disabled={!present || busy} title="Reset panel" onClick={() => void reset()}>
            <RotateCcw aria-hidden="true" />Reset
          </Button>
          <Button size="sm" disabled={!present || busy} title="Read panel power mode (RDDPM)" onClick={() => void checkHealth()}>
            <Activity aria-hidden="true" />Health
          </Button>
        </ActionRow>
      </DisclosureSection>
    </>
  )
}

/**
 * Project → Board → Display: manages DISPLAY devices (wiring, presets, backlight, health) and the
 * board's LVGL render adapter (`RENDER`: install, pool size, refresh rate, rotation, start/stop/reset, test screen).
 */
export function DisplayScreen({ devices, owner, profileMode = false, locked = false, hardware }: {
  devices: DevicesState
  /** Where the screen turned on is made: the project, or the board profile in its mode. */
  owner: PartState
  profileMode?: boolean
  locked?: boolean
  /** The simulated board's hardware, when that is the board. */
  hardware?: SimHardware
}) {
  const displays = boardDisplays(devices.devices)

  const [displayId, setDisplayId] = useState<number | undefined>(() => displays[0]?.id)
  const { catalog } = devices.services
  const limits = renderLimits(catalog)
  const design = owner.project.screens ?? EMPTY_SCREENS
  const { heapBytes, refreshHz } = renderSettings(catalog, design)
  const rotations = writeField(devices.services.catalog.service('RENDER'), 'ROTATION', 'rotation').choices!.map((c): Choice<number> => ({ value: Number(c.value), label: c.label, ...(c.description ? { description: c.description } : {}) }))
  const [phase, setPhase] = useState<RenderPhase>('idle')
  /** Why what the board draws could not be read when it connected; the state is not known then. */
  const [unread, setUnread] = useState<string | undefined>()
  const [installedDisplay, setInstalledDisplay] = useState<number | undefined>()
  const { busy, run } = useBusy(devices.explain)

  const screen = displays.find((d) => d.id === displayId) ?? displays[0]
  const picture = useSimDisplay(hardware, screen?.id)
  const rotation: ScreenRotation = screen
    ? (profileMode ? displayOrientation(screen) : effectiveRotation(design, screen))
    : 0

  // Keep selected display aligned when displays are added or removed.
  const firstDisplayId = displays[0]?.id
  useEffect(() => {
    if (displayId === undefined || !displays.some((d) => d.id === displayId)) {
      setDisplayId(firstDisplayId)
    }
  }, [displayId, firstDisplayId, displays])

  // Sync live RENDER state from the board when connected.
  useEffect(() => {
    if (!devices.connected) {
      setPhase('idle')
      setInstalledDisplay(undefined)
      return
    }
    setUnread(undefined)
    let cancelled = false
    const sync = async () => {
      try {
        const { value } = await devices.services.call('RENDER', 'INSTALL', undefined, { side: 'read' })
        if (!cancelled && value && typeof value === 'object' && !Array.isArray(value)) {
          const rec = value as { display?: number }
          if (typeof rec.display === 'number' && rec.display !== DEVICE_NONE) {
            setInstalledDisplay(rec.display)
            setDisplayId(rec.display)
            setPhase((prev) => (prev === 'idle' ? 'running' : prev))
          } else {
            setInstalledDisplay(undefined)
            setPhase('idle')
          }
        }
      } catch (failure) {
        if (!cancelled) setUnread(devices.explain(failure))
      }
    }
    void sync()
    return () => { cancelled = true }
  }, [devices.connected, devices.services, devices.explain])

  const selectedPresent = displayId !== undefined && devices.isPresent(displayId)
  const renderInstalled = installedDisplay !== undefined && phase !== 'idle'

  const installAndStartTest = () => {
    if (displayId === undefined) return
    void run(async () => {
      // The display itself is put on the board first, when it is not there yet.
      const own = devices.project.devices.find((d) => d.id === displayId)
      if (!selectedPresent && own) {
        await devices.install(own)
        void devices.probe()
      }
      await devices.services.call('RENDER', 'RESET', undefined, { side: 'write' })
      await devices.services.call('RENDER', 'INSTALL', {
        display: displayId,
        touch: DEVICE_NONE,
        heap_bytes: heapBytes,
        refresh_hz: refreshHz,
      }, { side: 'write' })
      setInstalledDisplay(displayId)
      await devices.services.call('RENDER', 'ROTATION', { rotation }, { side: 'write' })
      await devices.services.call('RENDER', 'TEST_SCREEN', undefined, { side: 'write' })
      await devices.services.call('RENDER', 'START', undefined, { side: 'write' })
      setPhase('running')
    })
  }

  const startRender = () => run(async () => {
    await devices.services.call('RENDER', 'START', undefined, { side: 'write' })
    setPhase('running')
  })

  const stopRender = () => run(async () => {
    await devices.services.call('RENDER', 'STOP', undefined, { side: 'write' })
    setPhase('stopped')
  })

  const drawTestScreen = () => run(async () => {
    await devices.services.call('RENDER', 'TEST_SCREEN', undefined, { side: 'write' })
  })

  const resetRender = () => run(async () => {
    await devices.services.call('RENDER', 'RESET', undefined, { side: 'write' })
    setInstalledDisplay(undefined)
    setPhase('idle')
  })

  const changeRotation = (next: number | undefined) => {
    if (!isRotation(next)) return
    if (profileMode) {
      if (screen && !locked) {
        devices.updateDevice(screen.id, (d) => ({ ...d, config: { ...d.config, orientation: next } }), `device-config:${screen.id}`)
      }
    } else {
      const base = screen ? displayOrientation(screen) : 0
      owner.edit((p) => withScreens(p, setScreenRotation(p.screens ?? EMPTY_SCREENS, next, base)))
    }
    if (!renderInstalled || !devices.connected) return
    void run(async () => {
      await devices.services.call('RENDER', 'ROTATION', { rotation: next }, { side: 'write' })
    })
  }

  /** One of the adapter's settings, kept with the project's screens: what starts it next takes it. */
  const changeRender = (key: 'heapBytes' | 'refreshHz', value: number) =>
    owner.edit((p) => withScreens(p, setRenderSetting(catalog, p.screens ?? EMPTY_SCREENS, key, value)), `render:${key}`)

  const displayChoices: Choice<number>[] = displays.map((d) => ({
    value: d.id,
    label: d.name,
    description: devices.connected ? (devices.isPresent(d.id) ? 'Installed on board' : 'Not installed on board') : undefined,
  }))

  const notKnown = phase === 'idle' && unread !== undefined
  const statusTone = notKnown ? 'warning' : phase === 'running' ? 'success' : phase === 'stopped' ? 'warning' : 'neutral'
  const statusLabel = notKnown ? 'Not read' : phase === 'running' ? 'Rendering' : phase === 'stopped' ? 'Paused' : 'Idle'

  const bus = spiBus(devices.devices)
  // A bus with no pin set is refused by the board: its pins are the SPI tab's.
  const busNoPins = bus !== undefined && !Object.values(bus.config).some((v) => v !== null && typeof v === 'object' && 'pin' in v)

  const toggle = (on: boolean) => {
    if (on) return owner.edit((p) => withScreen(p, devices.devices, devices.board, devices.catalog, devices.scope))
    if (!screen) return
    void run(async () => {
      if (installedDisplay === screen.id && devices.connected) await resetEngine()
      devices.removeDevice(screen.id)
    })
  }
  const resetEngine = async () => {
    await devices.services.call('RENDER', 'RESET', undefined, { side: 'write' }).catch(() => undefined)
    setInstalledDisplay(undefined)
    setPhase('idle')
  }
  const switchTitle = locked ? 'The board profile is locked: unlock it to change its screen'
    : screen?.system ? "The board profile's screen: changed in the board profile"
    : screen ? 'Turn off: the display leaves the project' : bus ? 'Turn on: adds an SPI colour display on the SPI bus' : 'Turn an SPI bus on first, in Interfaces → SPI'

  return (
    <PageShell>
      <JsonLayoutRenderer
        nodes={workspaceSpec.screens.display as unknown as readonly LayoutNode[]}
        flags={{ needsSpiBus: !screen && !bus, busNoPins: Boolean(screen && busNoPins), hasScreen: screen !== undefined, hasPicture: picture !== undefined || Boolean(hardware && screen && devices.isPresent(screen.id)) }}
        slots={{
          'display-actions': () => (
            <ActionRow inline>
              {screen && devices.connected && <Badge tone={statusTone} size="compact" title={notKnown ? unread : undefined}>{statusLabel}</Badge>}
              <span title={switchTitle}><Switch label={screen ? 'On' : 'Off'} checked={screen !== undefined} disabled={locked || busy || screen?.system === true || (!screen && !bus)} onChange={toggle} /></span>
            </ActionRow>
          ),
          'display-picture': () => (hardware && picture ? <DisplayPicture hardware={hardware} control={picture} /> : <ScreenNote>{noPictureText(true)}</ScreenNote>),
          'display-body': () =>
            screen ? (
              <>
                <FormGrid>
                  {displays.length > 1 && <FormRow label="Display">
                    <ChoiceField<number>
                      aria-label="LVGL display device"
                      value={displayId}
                      choices={displayChoices}
                      placeholder="No display"
                      disabled={busy}
                      onChange={(id) => id !== undefined && setDisplayId(id)}
                    />
                  </FormRow>}
                  <FormRow label="Rotation">
                    <ChoiceField<number>
                      aria-label="LVGL screen rotation"
                      value={rotation}
                      choices={rotations}
                      disabled={busy || (profileMode && locked)}
                      onChange={changeRotation}
                    />
                  </FormRow>
                  {/* The profile keeps what the board is, not what runs on it: these two are the project's. */}
                  {!profileMode && (
                    <>
                      <FormRow label="LVGL pool (KB)" note="32 KB recommended on ESP32 without PSRAM; up to 200 KB with PSRAM. Taken at the next start of the screen (Write, Live, the test screen).">
                        <NumberField
                          aria-label="LVGL pool in KB"
                          value={heapBytes / 1024}
                          min={limits.heapBytes.min / 1024}
                          max={limits.heapBytes.max / 1024}
                          step={8}
                          integer
                          disabled={busy}
                          onCommit={(kb) => changeRender('heapBytes', kb * 1024)}
                        />
                      </FormRow>
                      <FormRow label="Refresh rate (Hz)" note="Taken at the next start of the screen.">
                        <NumberField
                          aria-label="LVGL refresh rate in Hz"
                          value={refreshHz}
                          min={limits.refreshHz.min}
                          max={limits.refreshHz.max}
                          step={1}
                          integer
                          disabled={busy}
                          onCommit={(hz) => changeRender('refreshHz', hz)}
                        />
                      </FormRow>
                    </>
                  )}
                </FormGrid>

                <ActionRow>
                  <Button size="sm" variant="primary" disabled={!devices.connected || busy || phase === 'running'} title={devices.connected ? 'Put the display on the board and draw on it' : NEEDS_BOARD}
                    onClick={() => (phase === 'stopped' ? void startRender() : installAndStartTest())}>
                    <Play aria-hidden="true" />{phase === 'stopped' ? 'Resume' : 'Start test screen'}
                  </Button>
                  <Button size="sm" disabled={!devices.connected || busy || phase !== 'running'} onClick={() => void stopRender()}>
                    <Square aria-hidden="true" />Stop
                  </Button>
                </ActionRow>
                <DisplayPanel
                  key={screen.id}
                  device={screen}
                  devices={devices}
                  tools={<>
                    <Button size="sm" disabled={!devices.connected || busy || !renderInstalled} onClick={() => void drawTestScreen()}>
                      <Sparkles aria-hidden="true" />Redraw test
                    </Button>
                    <Button size="sm" disabled={!devices.connected || busy || !renderInstalled} onClick={() => void resetRender()}>
                      <RotateCcw aria-hidden="true" />Reset engine
                    </Button>
                  </>}
                  onBeforeRemove={async () => { if (installedDisplay === screen.id && devices.connected) await resetEngine() }}
                />
              </>
            ) : null,
        }}
      />
    </PageShell>
  )
}
