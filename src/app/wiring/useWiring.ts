import { useCallback, useMemo, useState } from 'react'
import { useKeptView } from '@ui/canvas/usePanZoom'
import type { Point } from '@ui/canvas/geometry'
import { boardHardware } from '../devices/boardDescriptor'
import { projectProblems } from '../devices/devices'
import type { PartState } from '../devices/useBoardProfile'
import type { DevicesState } from '../devices/useDevices'
import { bundledParts } from './partLibrary'
import { asTurned, facing, freePlace, partRect, placesOf, turnedOnce } from './placement'
import { EMPTY_WIRING, withModel, withPlaces } from './projectWiring'
import type { DeviceModel, Turn } from './projectWiring'
import type { BoardPart, ProjectDevice } from '../project/projectFile'
import { supplyOf, withVoltage } from './supply'
import type { VoltageOffer } from './supply'
import type { Activity } from './loads'
import { connected, disconnected, partsOf, pinFit, wiresOf } from './wiring'
import { withSet } from './sets'
import type { CanvasPart, CanvasPin, Wire, WiringContext } from './wiring'

/**
 * The device canvas over a board's view: its parts, pins, wires and supply (all read from the project and the board's profile), what is
 * selected on it, and its edits, each one undo step of the project.
 */
export function useWiring(owner: PartState, devices: DevicesState, kind: string | undefined) {
  const { project: part, edit } = owner
  const view = useKeptView()
  const [activity, setActivity] = useState<Activity>('run')
  const [wire, selectWire] = useState<string | undefined>()
  /** With the board connected, a wire just made is put on it at once: whether it works shows before anything is written. */
  const [trying, setTrying] = useState(false)
  const wiring = part.wiring ?? EMPTY_WIRING
  const { models } = wiring
  const ctx = useMemo<WiringContext>(() => ({ catalog: devices.catalog, board: devices.board, kind, hardware: boardHardware(kind), devices: devices.devices, parts: bundledParts(), models }), [devices.catalog, devices.board, kind, devices.devices, models])
  const made = useMemo(() => asTurned(partsOf(ctx), wiring.places), [ctx, wiring.places])
  const places = useMemo(() => placesOf(made, wiresOf(ctx, made, wiring.supply).wires, wiring.places), [ctx, made, wiring.supply, wiring.places])
  const parts = useMemo(() => facing(made, places, wiring.places), [made, places, wiring.places])
  const { wires, loose } = useMemo(() => wiresOf(ctx, parts, wiring.supply), [ctx, parts, wiring.supply])
  const supply = useMemo(() => supplyOf(ctx, part, parts, wires, activity), [ctx, part, parts, wires, activity])

  /** What is wrong with each device, as Write would say. */
  const mistakes = useMemo(() => {
    const of = new Map<number, string[]>()
    for (const { device, text } of projectProblems(part, devices.catalog, devices.board)) if (device !== undefined) of.set(device, [...(of.get(device) ?? []), text])
    return of
  }, [part, devices.catalog, devices.board])

  const { setDefaults, install, probe, explain } = devices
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
    ctx, part, parts, wires, loose, places, supply, activity, setActivity, view, mistakes,
    trying: trying && devices.connected, setTrying,
    /** Puts a device on the board with the settings its new wire gave it; what the board said. */
    tryOn: async (device: ProjectDevice): Promise<string> => {
      try {
        await install(device)
        return 'The board has it like this now.'
      } catch (failure) {
        return `The board refused it: ${explain(failure)}`
      } finally {
        void probe()
      }
    },
    selectedWire: wires.find((w) => w.key === wire), selectWire,
    fit: useCallback((a: CanvasPin, b: CanvasPin) => pinFit(ctx, parts, a, b), [ctx, parts]),
    /** Makes a wire, and with a device's signal the supply that goes with it. The device whose settings it changes, as it is then. */
    connect: useCallback((a: CanvasPin, b: CanvasPin): ProjectDevice | undefined => {
      const wired = (p: BoardPart) => withSet(connected(p, ctx, parts, a, b), ctx, parts, a, b)
      edit((p) => stay(wired(p)))
      return wired(part).devices.find((d) => d !== part.devices.find((o) => o.id === d.id))
    }, [edit, ctx, parts, part, stay]),
    disconnect: useCallback((which: Wire) => { edit((p) => disconnected(p, parts, which)); selectWire(undefined) }, [edit, parts]),
    move: useCallback((item: CanvasPart, to: Point) => { const at = settled(item, to); edit((p) => stay(p, { key: item.key, to: at })) }, [edit, stay, settled]),
    /** Turns a device a quarter to the right, round its middle. */
    turn: useCallback((item: CanvasPart) => {
      const next = turnedOnce(item, places.get(item.key)!)
      const at = settled(next.part, next.at)
      edit((p) => stay(p, { key: item.key, to: at, turn: next.part.turn }))
    }, [edit, stay, settled, places]),
    setModel: useCallback((model: DeviceModel) => edit((p) => ({ ...p, wiring: withModel(p.wiring ?? EMPTY_WIRING, model) }), `model:${model.device}`), [edit]),
    /** Sets a regulator to what its loads need: the user said yes. */
    setVoltage: useCallback((offer: VoltageOffer) => setDefaults(offer.regulator, (steps) => withVoltage(steps, ctx.catalog, offer.regulator.id, offer.mV)), [setDefaults, ctx.catalog]),
  }
}

export type WiringState = ReturnType<typeof useWiring>
