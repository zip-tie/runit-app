import { useState } from 'react'
import { ChevronDown, ChevronRight, CircleAlert, Crosshair, Info, TriangleAlert } from 'lucide-react'
import { ActionRow, Badge, Button, Card, Dialog, FormRow, NumberField, SegmentedSwitch } from '@ui/components'
import { usePersistedFlag } from '@ui/hooks/useStorage'
import type { Activity } from './loads'
import { amps, volts } from './supply'
import type { SupplyHint, SupplyNet, VoltageOffer } from './supply'
import type { WiringState } from './useWiring'

const ACTIVITIES: readonly (readonly [Activity, string])[] = [['idle', 'Idle'], ['run', 'Running'], ['peak', 'Worst case']]
const ICONS = { error: CircleAlert, warning: TriangleAlert, info: Info }

/** A regulator's voltage offered for what is wired to it: nothing is set until the user says yes, with this voltage or another its loads take. */
function OfferDialog({ offer, onSet, onClose }: { offer: VoltageOffer; onSet: (offer: VoltageOffer) => void; onClose: () => void }) {
  const [mV, setMv] = useState(offer.mV)
  const { min, max } = offer.range
  return (
    <Dialog label={`The voltage of ${offer.net}`} onCancel={onClose}>
      <Card title={`Set ${offer.net} to ${volts(mV)}?`} subhead={`What is wired to it takes ${volts(min)} to ${volts(max)}. It is on from the start of the project.`}>
        <FormRow label="Voltage, V">
          <NumberField value={mV / 1000} min={min / 1000} max={max / 1000} step={0.1} aria-label="Voltage in volts" onCommit={(v) => setMv(Math.round(v * 1000))} />
        </FormRow>
        <ActionRow>
          <Button onClick={onClose}>Leave it</Button>
          <Button variant="primary" onClick={() => { onSet({ ...offer, mV }); onClose() }}>Set {volts(mV)}</Button>
        </ActionRow>
      </Card>
    </Dialog>
  )
}

function Net({ net }: { net: SupplyNet }) {
  const { limit_mA: limit, mA, mV, set_mV: set, complete } = net
  const over = limit !== undefined && mA > limit
  return (
    <div className={`wiring-net ${over ? 'is-over' : ''}`} title={net.loads.map((l) => `${l.device.name}: ${l.mA === undefined ? 'not known' : amps(l.mA)}`).join('\n')}>
      <span className="wiring-net-name">{net.name}</span>
      <span className="wiring-net-value">{mV !== undefined ? volts(mV) : net.regulator ? 'not set' : ''}{set !== undefined && mV !== undefined && mV < set ? ` of ${volts(set)}` : ''}</span>
      <span className="wiring-net-value">{complete ? '' : 'at least '}{amps(mA)}{limit !== undefined ? ` of ${amps(limit)}` : ''}</span>
      <span className="wiring-net-bar" aria-hidden="true"><i style={{ width: `${limit ? Math.min(100, (mA / limit) * 100) : 0}%` }} /></span>
    </div>
  )
}

function Hint({ hint, onShow, onOffer }: { hint: SupplyHint; onShow: () => void; onOffer: (offer: VoltageOffer) => void }) {
  const Icon = ICONS[hint.severity]
  return (
    <div className={`wiring-hint is-${hint.severity}`}>
      <Icon aria-hidden="true" />
      <span>{hint.text}</span>
      <Button size="icon-sm" aria-label="Show it on the canvas" title="Show it on the canvas" onClick={onShow}><Crosshair aria-hidden="true" /></Button>
      {hint.offer && <Button className="wiring-hint-offer" size="sm" variant="primary" onClick={() => onOffer(hint.offer!)}>Set {volts(hint.offer.mV)}…</Button>}
    </div>
  )
}

/** The supply of the canvas, simulated in a simple way (supply.ts): each source with its voltage and current, and what is wrong with it. */
export function SupplyPanel({ state, onShow }: { state: WiringState; onShow: (parts: readonly string[]) => void }) {
  const [open, setOpen] = usePersistedFlag('runit.wiring.supply', true)
  const [offer, setOffer] = useState<VoltageOffer | undefined>()
  const { nets, hints } = state.supply
  const wrong = hints.filter((h) => h.severity !== 'info').length
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <div className={`wiring-supply ${open ? 'is-open' : ''}`} data-help="What the parts draw from each supply. Simulated from their models, not measured.">
      <Button block className="wiring-supply-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Chevron aria-hidden="true" /><span>Supply</span>
        {wrong > 0 && <Badge tone={hints.some((h) => h.severity === 'error') ? 'danger' : 'warning'} size="compact" title={`${wrong} to look at`}>{wrong}</Badge>}
      </Button>
      {open && (
        <div className="wiring-supply-body">
          <SegmentedSwitch label="What the parts do" value={state.activity} options={ACTIVITIES} onChange={state.setActivity} />
          {nets.length === 0 && <p>Nothing is wired to a supply yet.</p>}
          {nets.map((net) => <Net key={net.id} net={net} />)}
          {hints.map((hint) => <Hint key={hint.text} hint={hint} onShow={() => onShow(hint.parts)} onOffer={setOffer} />)}
        </div>
      )}
      {offer && <OfferDialog key={`${offer.net}:${offer.mV}`} offer={offer} onSet={state.setVoltage} onClose={() => setOffer(undefined)} />}
    </div>
  )
}
