import { useCallback, useState, useSyncExternalStore } from 'react'
import { Send } from 'lucide-react'
import type { SimControl, SimHardware } from '@backend'
import { Button, DisclosureSection, NumberField, Switch, TextField, useErrorToast } from '@ui/components'
import { simGroups, simRaw, simText, simValue } from './simView'
import './SimulatedHardware.css'

/*
 * The simulated board's hardware (backend/sim/simHardware.ts): what each device's sensors see, for the user to set, and what its
 * outputs do. In the connection panel with every device, and in a device's own panel beside what the board reads of it.
 */

const useControls = (hardware: SimHardware): readonly SimControl[] =>
  useSyncExternalStore(useCallback((changed: () => void) => hardware.subscribe(changed), [hardware]), () => hardware.controls)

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

function ControlRow({ control, hardware }: { control: SimControl; hardware: SimHardware }) {
  const { showError } = useErrorToast()
  const set = (value: number) => void hardware.set(control.id, value).catch(showError)
  if (control.kind === 'serial') return <SerialLine control={control} hardware={hardware} />
  return (
    <div className="sim-row" role="group" aria-label={control.name} title={control.driven ? 'Another chip drives this pin' : undefined}>
      <span className="sim-name">{control.name}</span>
      {control.kind === 'input' && !control.driven ? (
        <>
          <NumberField value={simValue(control)} min={control.min / control.scale} max={control.max / control.scale} step={control.scale > 1 ? 0.1 : 1}
            aria-label={control.name} onCommit={(typed) => set(simRaw(control, typed))} />
          <span className="sim-unit">{control.unit}</span>
        </>
      ) : control.kind === 'switch' && !control.driven
        ? <div className="sim-switch"><Switch checked={control.value !== 0} label={simText(control)} onChange={(on) => set(on ? 1 : 0)} /></div>
        : <span className="sim-value">{simText(control)}</span>}
    </div>
  )
}

/** The controls of every device the board has, or of `device` alone, or of one pin of it. */
export function SimulatedHardware({ hardware, nameOf, device, pin }: { hardware: SimHardware; nameOf: (device: number) => string | undefined; device?: number; pin?: number }) {
  const groups = simGroups(useControls(hardware), nameOf, { ...(device !== undefined ? { device } : {}), ...(pin !== undefined ? { pin } : {}) })
  if (device !== undefined && groups.length === 0) return null
  return (
    <div className="sim-hardware" data-help="The simulated hardware: set what the sensors see, and the board reads it as from a real chip. What the board drives is shown.">
      {groups.length === 0 && <p>The simulated hardware appears here with the devices of the board.</p>}
      {groups.map((group) => {
        const rows = group.controls.map((control) => <ControlRow key={control.id} control={control} hardware={hardware} />)
        return device === undefined
          ? <DisclosureSection key={group.device} label={group.name}><div className="sim-device">{rows}</div></DisclosureSection>
          : <section key={group.device} className="sim-device"><h4>Simulated hardware</h4>{rows}</section>
      })}
    </div>
  )
}
