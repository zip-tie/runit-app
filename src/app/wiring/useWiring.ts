import { useCallback, useMemo, useState } from 'react'
import { useKeptView } from '@ui/canvas/usePanZoom'
import type { Point } from '@ui/canvas/geometry'
import { boardHardware } from '../devices/boardDescriptor'
import { autoConnected, missingWires, withSet } from './auto'
import type { AutoWired } from './auto'
import { deviceList, projectProblems } from '../devices/devices'
import type { PartState } from '../devices/useBoardProfile'
import type { DevicesState } from '../devices/useDevices'
import { supplyFor } from './feeds'
import { bundledParts } from './partLibrary'
import { asTurned, facing, freePlace, partRect, placesOf, turnedOnce } from './placement'
import { EMPTY_WIRING, withFeed, withModel, withPlaces } from './projectWiring'
import type { DeviceInfo } from '../devices/devices'
import type { DeviceModel, FeedKind, PowerFeed, Turn } from './projectWiring'
import type { BoardPart, ProjectDevice } from '../project/projectFile'
import type { ChargerOffer } from './feeds'
import { supplyOf, withAskedOfChip, withAskedOfManager, withLimit, withVoltage } from './supply'
import type { VoltageOffer } from './supply'
import { rangeOf, suits } from './voltage'
import type { Activity } from './loads'
import { BOARD_PART, cableKey, cablesOf, connected, disconnected, fed, feedFits, intakeOf, partsOf, pinFit, unplugged, wiresOf } from './wiring'
import { fitting } from './view'
import type { Cable, CanvasPart, CanvasPin, Wire, WiringContext } from './wiring'

const listed = (names: readonly string[]): string => (names.length > 3 ? `${names.length} devices` : names.join(', '))
/** What auto connect did, and the first thing it could not do. */
const autoNote = ({ wired, turnedOn, left }: AutoWired): string => [
  ...(wired.length > 0 ? [`Connected ${listed(wired)}.`] : []),
  ...(turnedOn.length > 0 ? [`Turned on ${turnedOn.join(', ')}.`] : []),
  ...left.slice(0, 1), ...(left.length > 1 ? [`And ${left.length - 1} more.`] : []),
].join(' ')

/**
 * The device canvas over a board's view: its parts, pins, wires and supply (all read from the project and the board's profile), what is
 * selected on it, and its edits, each one undo step of the project.
 */
export function useWiring(owner: PartState, devices: DevicesState, kind: string | undefined) {
  const { project: part, edit } = owner
  const view = useKeptView()
  const [activity, setActivity] = useState<Activity>('run')
  /** The wire or the cable selected, by its key. */
  const [line, selectLine] = useState<string | undefined>()
  /** With the board connected, a wire just made is put on it at once: whether it works shows before anything is written. */
  const [trying, setTrying] = useState(false)
  /** What became of the last wire. */
  const [note, setNote] = useState<string | undefined>()
  const wiring = part.wiring ?? EMPTY_WIRING
  const { models, feeds } = wiring
  const ctx = useMemo<WiringContext>(() => ({ catalog: devices.catalog, board: devices.board, kind, hardware: boardHardware(kind), devices: devices.devices, parts: bundledParts(), models, feeds }), [devices.catalog, devices.board, kind, devices.devices, models, feeds])
  const made = useMemo(() => asTurned(partsOf(ctx), wiring.places), [ctx, wiring.places])
  const places = useMemo(() => placesOf(made, wiresOf(ctx, made, wiring.supply).wires, wiring.places), [ctx, made, wiring.supply, wiring.places])
  const parts = useMemo(() => facing(made, places, wiring.places), [made, places, wiring.places])
  const { wires, loose } = useMemo(() => wiresOf(ctx, parts, wiring.supply), [ctx, parts, wiring.supply])
  const cables = useMemo(() => cablesOf(parts, feeds), [parts, feeds])
  const supply = useMemo(() => supplyOf(ctx, part, parts, wires, activity), [ctx, part, parts, wires, activity])

  /** What is wrong with each device, as Write would say. */
  const mistakes = useMemo(() => {
    const of = new Map<number, string[]>()
    for (const { device, text } of projectProblems(part, devices.catalog, devices.board)) if (device !== undefined) of.set(device, [...(of.get(device) ?? []), text])
    return of
  }, [part, devices.catalog, devices.board])

  const missing = useMemo(() => parts.filter((p) => missingWires({ ctx, parts, wires, cables }, p).length > 0).map((p) => p.key), [ctx, parts, wires, cables])

  const { setDefaults, install, missingFor, probe, explain } = devices
  /** Puts devices on the board with the settings their new wires gave them, each after those it uses, up to the first it does not take; what the board said. */
  const tryOn = useCallback(async (changed: readonly ProjectDevice[]): Promise<string> => {
    try {
      for (const device of changed) {
        const lacks = missingFor(device)
        if (lacks) return lacks
        await install(device)
      }
      return 'The board has it like this now.'
    } catch (failure) {
      return `The board refused it: ${explain(failure)}`
    } finally {
      void probe()
    }
  }, [install, missingFor, probe, explain])
  /** The devices of the project other than they are now, each after those it uses. */
  const changedIn = useCallback((next: BoardPart): ProjectDevice[] => deviceList(next, ctx.catalog, ctx.board).flatMap(({ id, system }) => {
    const device = system ? undefined : next.devices.find((d) => d.id === id)
    return device && device !== part.devices.find((o) => o.id === id) ? [device] : []
  }), [ctx, part])
  // What the user did not place stays where it was put by itself: a wire made or a part moved never makes another one jump.
  const stay = useCallback((p: BoardPart, moved?: { readonly key: string; readonly to: Point; readonly turn?: Turn }): BoardPart => ({
    ...p,
    wiring: withPlaces(p.wiring ?? EMPTY_WIRING, parts.flatMap(({ key, device }) => {
      const at = moved?.key === key ? moved.to : places.get(key)
      const turn = (moved?.key === key ? moved.turn : undefined) ?? wiring.places.find((o) => o.device === device?.id)?.turn
      return device && at ? [{ device: device.id, x: at.x, y: at.y, ...(turn !== undefined ? { turn } : {}) }] : []
    })),
  }), [parts, places, wiring.places])
  /** The free place nearest to `to` for a part, beside all the others. */
  const settled = useCallback((item: CanvasPart, to: Point): Point => freePlace(item, to, parts.filter((p) => p.key !== item.key).map((p) => partRect(p, places.get(p.key)!))), [parts, places])
  return {
    ctx, part, parts, wires, cables, loose, places, supply, activity, setActivity, view, mistakes,
    trying: trying && devices.connected, setTrying,
    tryOn, note, setNote,
    selectedWire: wires.find((w) => w.key === line), selectedCable: cables.find((c) => c.key === line), selectLine,
    fit: useCallback((a: CanvasPin, b: CanvasPin) => pinFit(ctx, parts, a, b), [ctx, parts]),
    /** The pins a wire from `from` is offered. */
    offered: useCallback((from: CanvasPin) => fitting(parts, from, (a, b) => pinFit(ctx, parts, a, b), (a, b) => suits(models, parts, a, b)), [ctx, models, parts]),
    /** Makes a wire, and with a device's signal the supply that goes with it. The device whose settings it changes, as it is then. */
    connect: useCallback((a: CanvasPin, b: CanvasPin): ProjectDevice | undefined => {
      const wired = (p: BoardPart) => withSet(connected(p, ctx, parts, a, b), { ctx, parts }, places, a, b)
      edit((p) => stay(wired(p)))
      return changedIn(wired(part))[0]
    }, [edit, ctx, parts, places, changedIn, stay]),
    /** What there is to wire yet: the parts by their keys. */
    missing,
    /** Wires everything a part misses, or all of them do, in one step; what is on the board already is put there anew while wires are tried. Says what became of it. */
    autoConnect: useCallback((only?: string) => {
      const done = autoConnected(part, { ctx, parts }, places, only)
      const changed = changedIn(done.part)
      if (done.wired.length > 0) edit(() => stay(done.part))
      const said = autoNote(done)
      setNote(said)
      if (trying && devices.connected && changed.length > 0) void tryOn(changed).then((answer) => setNote(`${said} ${answer}`))
    }, [edit, part, ctx, parts, places, changedIn, stay, trying, devices.connected, tryOn]),
    disconnect: useCallback((which: Wire) => { edit((p) => disconnected(p, parts, which)); selectLine(undefined) }, [edit, parts]),
    /** Where a new cable of this kind goes: the first inlet of the board it fits that is free. */
    inletFor: useCallback((kind: FeedKind): CanvasPin | undefined => {
      const free = (parts.find((p) => p.key === BOARD_PART)?.pins ?? []).filter((p) => feedFits(p, kind) && !cables.some((c) => c.pin.key === p.key))
      // A battery has the plug of its own, a supply bare leads.
      return free.find((p) => (p.shape === 'xt60') === (kind === 'battery')) ?? free[0]
    }, [parts, cables]),
    /** Feeds a pin from outside; a supply is at once of a voltage that pin takes. */
    plugIn: useCallback((pin: CanvasPin, kind: FeedKind) => {
      const item = parts.find((p) => p.key === pin.part)!
      const takes = intakeOf(pin)?.mV ?? (item.device && rangeOf(models, item, pin))
      edit((p) => fed(p, parts, pin, { kind, ...(kind === 'supply' && takes ? { mV: supplyFor(takes) } : {}) }))
      selectLine(cableKey(pin))
    }, [edit, models, parts]),
    unplug: useCallback((which: Cable) => { edit((p) => unplugged(p, which)); selectLine(undefined) }, [edit]),
    setFeed: useCallback((feed: PowerFeed) => edit((p) => ({ ...p, wiring: withFeed(p.wiring ?? EMPTY_WIRING, feed) }), `feed:${feed.to.device ?? ''}:${feed.to.pin}`), [edit]),
    move: useCallback((item: CanvasPart, to: Point) => { const at = settled(item, to); edit((p) => stay(p, { key: item.key, to: at })) }, [edit, stay, settled]),
    /** Turns a device a quarter to the right, round its middle. */
    turn: useCallback((item: CanvasPart) => {
      const next = turnedOnce(item, places.get(item.key)!)
      const at = settled(next.part, next.at)
      edit((p) => stay(p, { key: item.key, to: at, turn: next.part.turn }))
    }, [edit, stay, settled, places]),
    setModel: useCallback((model: DeviceModel) => edit((p) => ({ ...p, wiring: withModel(p.wiring ?? EMPTY_WIRING, model) }), `model:${model.device}`), [edit]),
    /** Asks the charger for one of its voltages: by the power manager where the project runs it, else by the board's PD chip at the start. Undefined: the board has none, it gets 5 V. */
    askCharger: useMemo(() => {
      const sink = ctx.devices.find((d) => d.id === ctx.board.power.usbPd)
      if (!sink) return undefined
      return (offer: ChargerOffer) => (part.powerManager === true ? edit((p) => withAskedOfManager(p, offer)) : setDefaults(sink, (steps) => withAskedOfChip(steps, sink.id, offer)))
    }, [ctx.devices, ctx.board, part.powerManager, edit, setDefaults]),
    /** The current limit of a rail's regulator, mA; 0: none of its own. */
    setLimit: useCallback((regulator: DeviceInfo, mA: number) => setDefaults(regulator, (steps) => withLimit(steps, regulator.id, mA)), [setDefaults]),
    /** Sets a regulator to what its loads need: the user said yes. */
    setVoltage: useCallback((offer: Pick<VoltageOffer, 'regulator' | 'mV'>) => setDefaults(offer.regulator, (steps) => withVoltage(steps, ctx.catalog, offer.regulator.id, offer.mV)), [setDefaults, ctx.catalog]),
  }
}

export type WiringState = ReturnType<typeof useWiring>
