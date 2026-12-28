import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { BatteryFull, ChevronDown, ChevronRight, CircleAlert, Crosshair, Info, Plug, TriangleAlert, Usb } from 'lucide-react'
import { ActionRow, Badge, Button, Card, ChoiceField, Dialog, FormRow, NumberField, SegmentedSwitch, Slider } from '@ui/components'
import { usePersistedFlag } from '@ui/hooks/useStorage'
import { batteryOf, chargerOf, CHARGERS, offersOf, packVolts, supplyFigures } from './feeds'
import type { ChargerOffer } from './feeds'
import type { Activity } from './loads'
import type { FeedKind, FeedValues, PowerFeed } from './projectWiring'
import { amps, loadOf, volts, watts } from './supply'
import type { SupplyHint, SupplyNet, VoltageOffer } from './supply'
import type { WiringState } from './useWiring'
import { BOARD_PART } from './wiring'

const ACTIVITIES: readonly (readonly [Activity, string])[] = [['idle', 'Idle'], ['run', 'Running'], ['peak', 'Worst case']]
const ICONS = { error: CircleAlert, warning: TriangleAlert, info: Info }
const FEEDS = [['battery', 'Battery', 'Feed the board from a battery', BatteryFull], ['supply', 'Supply', 'Feed the board from a power supply', Plug], ['usb', 'USB-C', 'Feed the board from a USB-C charger', Usb]] as const
const CELLS = [1, 2, 3, 4, 5, 6]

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

/** What a battery, a supply or a charger is. */
function FeedSettings({ feed, net, ask, onChange }: { feed: PowerFeed; net: SupplyNet; /** What the board may ask this charger for. */ ask: { readonly offers: readonly ChargerOffer[]; readonly choose: (offer: ChargerOffer) => void } | undefined; onChange: (feed: PowerFeed) => void }) {
  const set = (change: FeedValues) => onChange({ ...feed, ...change })
  if (feed.kind === 'usb') {
    return (
      <>
        <FormRow label="Charger"><ChoiceField aria-label="Charger" value={chargerOf(feed).id} choices={CHARGERS.map((c) => ({ value: c.id, label: c.label }))} onChange={(charger) => set({ charger })} /></FormRow>
        {ask && (
          <FormRow label="The board asks for">
            <ChoiceField aria-label="The voltage the board asks the charger for" value={net.set_mV!} choices={ask.offers.map((o) => ({ value: o.mV, label: `${volts(o.mV)}, ${watts((o.mV * o.mA) / 1000)}` }))} onChange={(mV) => ask.choose(ask.offers.find((o) => o.mV === mV)!)} />
          </FormRow>
        )}
      </>
    )
  }
  if (feed.kind === 'supply') {
    const { mV, mA } = supplyFigures(feed)
    return (
      <>
        <FormRow label="Voltage, V"><NumberField value={mV / 1000} min={1} max={60} step={0.1} aria-label="Voltage, V" onCommit={(v) => set({ mV: Math.round(v * 1000) })} /></FormRow>
        <FormRow label="Current, A"><NumberField value={mA / 1000} min={0.1} max={100} step={0.1} aria-label="Highest current, A" onCommit={(v) => set({ mA: Math.round(v * 1000) })} /></FormRow>
      </>
    )
  }
  const { cells, mAh, c, charge_pct } = batteryOf(feed)
  return (
    <>
      <FormRow label="Cells"><ChoiceField aria-label="Cells" value={cells} choices={CELLS.map((n) => ({ value: n, label: `${n}S, ${volts(packVolts(n))}` }))} onChange={(n) => set({ cells: n })} /></FormRow>
      <FormRow label="Capacity, mAh"><NumberField value={mAh} min={50} max={50_000} step={50} aria-label="Capacity, mAh" onCommit={(v) => set({ mAh: v })} /></FormRow>
      <FormRow label="C rating"><NumberField value={c} min={1} max={200} step={1} aria-label="C rating" onCommit={(v) => set({ c: v })} /></FormRow>
      <FormRow label="Charge"><Slider label="Charge" value={charge_pct} min={0} max={100} step={5} format={(v) => `${v} %`} onChange={(v) => set({ charge_pct: v })} /></FormRow>
    </>
  )
}

/** What a rail of the board is set to at the start, where it can be set. */
function RailSettings({ net, state }: { net: SupplyNet; state: WiringState }) {
  const { ctx, setVoltage, setLimit } = state
  const regulator = net.regulator!
  const rail = ctx.hardware?.rails.find((r) => r.id === net.id)
  return (
    <div className="wiring-net-settings">
      <FormRow label="Voltage, V">
        <NumberField value={(net.set_mV ?? 0) / 1000} min={(rail?.min_mV ?? 0) / 1000} max={(rail?.max_mV ?? ctx.board.power.limits.max_mV) / 1000} step={0.1} aria-label={`Voltage of ${net.name}, V`} onCommit={(v) => setVoltage({ regulator, mV: Math.round(v * 1000) })} />
      </FormRow>
      <FormRow label="Current limit, A" hint={net.shared ? `0: the power manager gives it a share, ${amps(net.limit_mA!)} now.` : '0: none of its own. At its limit the rail lowers its voltage.'}>
        <NumberField value={(net.own_mA ?? 0) / 1000} min={0} max={(regulator.type?.maxCurrentMa ?? ctx.board.power.limits.max_mA) / 1000} step={0.1} aria-label={`Current limit of ${net.name}, A`} onCommit={(v) => setLimit(regulator, Math.round(v * 1000))} />
      </FormRow>
    </div>
  )
}

const lasts = (minutes: number): string => (minutes < 90 ? `${Math.round(minutes)} min` : `${Number((minutes / 60).toFixed(1))} h`)

const FEED_ICONS = Object.fromEntries(FEEDS.map(([kind, , , Icon]) => [kind, Icon])) as Readonly<Record<FeedKind, (typeof FEEDS)[number][3]>>

/**
 * One source: its voltage, and how much of what it can give is taken. It opens to what is behind it: of what comes in from outside its
 * settings (`children`), of a supply of the board what takes from it, and of a rail its settings too.
 */
function Net({ net, open, onOpen, children }: { net: SupplyNet; open: boolean; onOpen: () => void; children?: ReactNode }) {
  const { limit_mA: limit, mA, mV, set_mV: set, complete } = net
  const { percent, state } = loadOf(net)
  const Icon = net.cable && FEED_ICONS[net.cable.feed.kind]
  const falls = mV !== undefined && set !== undefined && mV < set * 0.98
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <div className={`wiring-net is-${state}`}>
      <Button block className="wiring-net-head" aria-expanded={open} title={net.cable ? 'What it is' : 'What takes from it'} onClick={onOpen}>
        {Icon && <Icon aria-hidden="true" />}
        <span className="wiring-net-name">{net.name}</span>
        <b>{set !== undefined ? volts(set) : mV !== undefined ? volts(mV) : net.regulator ? 'Not set' : ''}</b>
        <Chevron aria-hidden="true" />
      </Button>
      {limit !== undefined && <span className="wiring-net-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, percent!)}%` }} /></span>}
      <div className="wiring-net-line">
        <span>{complete ? '' : 'At least '}{amps(mA)}{limit !== undefined ? ` of ${amps(limit)}` : ''}</span>
        {percent !== undefined && <span className="wiring-net-share">{state === 'over' ? `Too much, ${percent} %` : `${percent} %`}</span>}
      </div>
      {net.off && <div className="wiring-net-line"><span>Protection (OCP)</span><span className="wiring-net-share">Switches off</span></div>}
      {falls && !net.off && <div className="wiring-net-line"><span>Falls to</span><span className="wiring-net-share">{volts(mV)}</span></div>}
      {net.lasts_min !== undefined && <div className="wiring-net-line"><span>Lasts</span><span>{lasts(net.lasts_min)}</span></div>}
      {open && !net.cable && (
        <div className="wiring-net-loads">
          {net.loads.map((l, i) => <div key={`${l.device.id}:${i}`} className="wiring-net-line"><span>{l.device.name}</span><span>{l.mA === undefined ? 'Not known' : amps(l.mA)}</span></div>)}
        </div>
      )}
      {open && children}
    </div>
  )
}

function Hint({ hint, shown, onShow, onOffer }: { hint: SupplyHint; /** Its line is lit on the canvas. */ shown: boolean; onShow: () => void; onOffer: (offer: VoltageOffer) => void }) {
  const Icon = ICONS[hint.severity]
  return (
    <div className={`wiring-hint is-${hint.severity}`}>
      <Icon aria-hidden="true" />
      <span>{hint.text}</span>
      <Button size="icon-sm" aria-label="Show it on the canvas" title="Show it on the canvas" aria-pressed={shown} onClick={onShow}><Crosshair aria-hidden="true" /></Button>
      {hint.offer && <Button className="wiring-hint-offer" size="sm" variant="primary" onClick={() => onOffer(hint.offer!)}>Set {volts(hint.offer.mV)}…</Button>}
    </div>
  )
}

/** The supply of the canvas, simulated in a simple way (supply.ts): each source with its voltage and current, and what is wrong with it. */
export function SupplyPanel({ state, traced, onTrace, onShow, onPlug }: { state: WiringState; /** The supply whose line is lit on the canvas: its card is open. */ traced: string | undefined; onTrace: (net: string | undefined) => void; onShow: (hint: SupplyHint) => void; onPlug: (kind: FeedKind) => void }) {
  const [open, setOpen] = usePersistedFlag('runit.wiring.supply', true)
  const [offer, setOffer] = useState<VoltageOffer | undefined>()
  const { ctx, askCharger } = state
  const { nets, hints } = state.supply
  // The settings of a cable just plugged in or picked on the canvas are in sight.
  const settings = useRef<HTMLDivElement>(null)
  const picked = state.selectedCable?.key
  useEffect(() => { if (picked) settings.current?.scrollIntoView({ block: 'nearest' }) }, [picked])
  const inside = nets.filter((n) => !n.cable)
  const hintRow = (hint: SupplyHint) => <Hint key={hint.text} hint={hint} shown={hint.net !== undefined && hint.net === traced} onShow={() => onShow(hint)} onOffer={setOffer} />
  const wrong = hints.filter((h) => h.severity !== 'info').length
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <div className={`wiring-supply ${open ? 'is-open' : ''}`} data-help="What feeds the board, and what the parts draw from each supply. Simulated from their models, not measured.">
      <Button block className="wiring-supply-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Chevron aria-hidden="true" /><span>Supply</span>
        {wrong > 0 && <Badge tone={hints.some((h) => h.severity === 'error') ? 'danger' : 'warning'} size="compact" title={`${wrong} to look at`}>{wrong}</Badge>}
      </Button>
      {open && (
        <div className="wiring-supply-body">
          <SegmentedSwitch label="What the parts do" value={state.activity} options={ACTIVITIES} onChange={state.setActivity} />
          {hints.filter((h) => h.severity !== 'info').map(hintRow)}
          <h4>Feeds the board</h4>
          <div className="wiring-feeds">
            {FEEDS.map(([kind, label, title, Icon]) => { const free = state.inletFor(kind) !== undefined; return <Button key={kind} size="sm" disabled={!free} title={free ? title : 'No free inlet for it'} onClick={() => onPlug(kind)}><Icon aria-hidden="true" />{label}</Button> })}
          </div>
          {nets.flatMap((net) => {
            const { cable } = net
            if (!cable) return []
            const chosen = picked === cable.key
            return [
              <div key={net.id} ref={chosen ? settings : undefined}>
                <Net net={net} open={chosen} onOpen={() => onTrace(chosen ? undefined : net.id)}><div className="wiring-net-settings"><FeedSettings feed={cable.feed} net={net} ask={askCharger && cable.pin.part === BOARD_PART ? { offers: offersOf(cable.feed, ctx.board.power.limits.max_mV), choose: askCharger } : undefined} onChange={state.setFeed} /></div></Net>
              </div>,
            ]
          })}
          {inside.length > 0 && <h4>Powers the parts</h4>}
          {inside.map((net) => <Net key={net.id} net={net} open={traced === net.id} onOpen={() => onTrace(net.id)}>{net.regulator && <RailSettings net={net} state={state} />}</Net>)}
          {hints.filter((h) => h.severity === 'info').map(hintRow)}
        </div>
      )}
      {offer && <OfferDialog key={`${offer.net}:${offer.mV}`} offer={offer} onSet={state.setVoltage} onClose={() => setOffer(undefined)} />}
    </div>
  )
}
