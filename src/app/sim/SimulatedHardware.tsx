import { useCallback, useState, useSyncExternalStore } from 'react'
import { ChevronDown, ChevronRight, Send } from 'lucide-react'
import { simDeviceType } from '@backend'
import type { SimControl, SimDeviceSpec, SimHardware } from '@backend'
import { Button, Card, NumberField, Slider, Switch, TextField, useErrorToast } from '@ui/components'
import { readStored, writeStored } from '@ui/hooks/useStorage'
import { categoryLabel } from '../devices/categories'
import { DisplayPicture } from './DisplayPicture'
import { simCategories, simPinControls, simRaw, simSections, simStep, simSummary, simText, simValue } from './simView'
import type { PinAbout, SimDevice, SimRow } from './simView'
import './SimulatedHardware.css'

/*
 * The simulated board's hardware (backend/sim/simHardware.ts): what each device's sensors see, for the user to set, and what its
 * outputs do, in the groups its descriptor has (backend/sim/simDevices.ts). In the connection panel every device, by category; in a
 * device's or a pin's own panel its part, beside what the board reads of it.
 */

const useControls = (hardware: SimHardware): readonly SimControl[] => {
  const now = () => hardware.controls
  return useSyncExternalStore(useCallback((changed: () => void) => hardware.subscribe(changed), [hardware]), now, now)
}

const OPEN_KEY = 'runit.sim.open'

const parseOpen = (raw: string): readonly number[] | undefined => {
  const ids: unknown = JSON.parse(raw)
  return Array.isArray(ids) ? ids.filter((id) => typeof id === 'number') : undefined
}

/** A serial line: what the board sent, and a line to send to it. */
function SerialLine({ control, hardware }: { control: SimControl; hardware: SimHardware }) {
  const { showError } = useErrorToast()
  const [text, setText] = useState('')
  const send = () => {
    hardware.send(control.id, `${text}\n`).then(() => setText(''), showError)
  }
  return (
    <div className="sim-serial">
      <pre className="sim-sent" aria-label={`${control.name}: what the board sent`}>{hardware.sent(control.id) || 'Nothing sent yet'}</pre>
      <div className="sim-send">
        <TextField value={text} placeholder="Text to the board" aria-label={`${control.name}: text to the board`} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') send() }} />
        <Button size="icon-sm" aria-label="Send" title="Send, with a line feed" onClick={send}><Send aria-hidden="true" /></Button>
      </div>
    </div>
  )
}

function ControlRow({ row, hardware }: { row: SimRow; hardware: SimHardware }) {
  const { control, name, about } = row
  const { showError } = useErrorToast()
  const set = (value: number) => void hardware.set(control.id, value).catch(showError)
  if (control.kind === 'serial') return <SerialLine control={control} hardware={hardware} />
  if (control.kind === 'display') return <DisplayPicture hardware={hardware} control={control} />
  const range = { min: control.min / control.scale, max: control.max / control.scale, step: simStep(control) }
  const setTyped = (typed: number | undefined) => { if (typed !== undefined) set(simRaw(control, typed)) }
  return (
    <div className="sim-row" role="group" aria-label={control.name} title={control.driven ? 'Another chip drives this pin' : undefined}>
      <span className="sim-name" title={name}>{name}</span>
      {control.kind === 'input' && !control.driven ? (
        <>
          <NumberField value={simValue(control)} {...range} aria-label={control.name} onCommit={setTyped} />
          <span className="sim-unit">{control.unit}</span>
        </>
      ) : control.kind === 'switch' && !control.driven
        ? <div className="sim-switch"><Switch checked={control.value !== 0} label={simText(control)} onChange={(on) => set(on ? 1 : 0)} /></div>
        : <span className="sim-value">{simText(control)}</span>}
      {about && <span className="sim-about" title={about}>{about}</span>}
      {row.slider && <div className="sim-slider"><Slider label={`${control.name}: slider`} value={simValue(control)} {...range} onInput={setTyped} onChange={setTyped} /></div>}
    </div>
  )
}

/** The simulated controls of one pin, in a row: for a bar beside the pin. */
export function PinControls({ hardware, device, pin }: { hardware: SimHardware; device: number; pin: number }) {
  const own = useControls(hardware).filter((control) => control.device === device)
  const { spec } = simDeviceType(own[0]?.type ?? -1)
  return <>{simPinControls(own, spec, pin).map((control) => <ControlRow key={control.id} row={{ control, name: control.name, slider: false }} hardware={hardware} />)}</>
}

/** A device's controls, a card for each group. */
function Groups({ controls, spec, hardware, pinAbout }: { controls: readonly SimControl[]; spec: SimDeviceSpec | undefined; hardware: SimHardware; pinAbout: PinAbout }) {
  return (
    <div className="sim-groups">
      {simSections(controls, spec, pinAbout).map((section) => (
        <Card key={section.title} className="sim-group" title={section.title} {...(section.help ? { help: section.help } : {})}>
          {section.rows.map((row) => <ControlRow key={row.control.id} row={row} hardware={hardware} />)}
        </Card>
      ))}
    </div>
  )
}

/** A device in the list: its name and its main values in one row, its groups under it once open. */
function DeviceFold({ device, open, onToggle, hardware, pinAbout }: { device: SimDevice; open: boolean; onToggle: () => void; hardware: SimHardware; pinAbout: PinAbout }) {
  const Chevron = open ? ChevronDown : ChevronRight
  const summary = simSummary(device.controls, device.spec)
  return (
    <div className="sim-fold">
      <Button block className="sim-fold-row" aria-expanded={open} onClick={onToggle}>
        <Chevron aria-hidden="true" />
        <span className="sim-fold-name">{device.name}</span>
        <span className="sim-fold-summary" title={summary}>{summary}</span>
      </Button>
      {open && <Groups controls={device.controls} spec={device.spec} hardware={hardware} pinAbout={pinAbout} />}
    </div>
  )
}

interface SimulatedHardwareProps {
  readonly hardware: SimHardware
  readonly nameOf: (device: number) => string | undefined
  readonly pinAbout: PinAbout
}

/** Every device the board has, by category; the open ones stay open. */
function AllDevices({ hardware, nameOf, pinAbout }: SimulatedHardwareProps) {
  const categories = simCategories(useControls(hardware), nameOf, simDeviceType, categoryLabel)
  const [open, setOpen] = useState<readonly number[]>(() => readStored(OPEN_KEY, parseOpen, []))
  const toggle = (device: number) => {
    const next = open.includes(device) ? open.filter((id) => id !== device) : [...open, device]
    setOpen(next)
    writeStored(OPEN_KEY, JSON.stringify(next))
  }
  return (
    <div className="sim-hardware" data-help="The simulated hardware: set what the sensors see, and the board reads it as from a real chip. What the board drives is shown.">
      {categories.length === 0 && <p>The simulated hardware appears here with the devices of the board.</p>}
      {categories.map(({ category, devices }) => (
        <section key={category} className="sim-category">
          <h4>{categoryLabel(category)}</h4>
          {devices.map((device) => (
            <DeviceFold key={device.device} device={device} open={open.includes(device.device)} onToggle={() => toggle(device.device)} hardware={hardware} pinAbout={pinAbout} />
          ))}
        </section>
      ))}
    </div>
  )
}

/** The simulated hardware of one device, or of one pin of it; nothing when it has none. */
function OneDevice({ hardware, pinAbout, device, pin }: Omit<SimulatedHardwareProps, 'nameOf'> & { device: number; pin?: number }) {
  const own = useControls(hardware).filter((control) => control.device === device)
  if (own.length === 0) return null
  const { spec } = simDeviceType(own[0]!.type)
  const controls = pin === undefined ? own : simPinControls(own, spec, pin)
  if (controls.length === 0) return null
  return (
    <section className="sim-category">
      <h4>Simulated hardware</h4>
      <Groups controls={controls} spec={spec} hardware={hardware} pinAbout={pinAbout} />
    </section>
  )
}

/** The controls of every device the board has, or of `device` alone, or of one pin of it. */
export function SimulatedHardware({ device, pin, ...props }: SimulatedHardwareProps & { device?: number; pin?: number }) {
  return device === undefined ? <AllDevices {...props} /> : <OneDevice {...props} device={device} {...(pin !== undefined ? { pin } : {})} />
}
