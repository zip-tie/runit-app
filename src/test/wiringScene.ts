import { bundledServiceCatalog } from '@backend'
import { boardFromProfile, profileFromBoard } from '../app/devices/boardEditor'
import { boardHardware, bundledBoard } from '../app/devices/boardDescriptor'
import { deviceList } from '../app/devices/devices'
import { emptyPart } from '../app/project/projectFile'
import type { BoardPart, ProjectDevice } from '../app/project/projectFile'
import { bundledParts } from '../app/wiring/partLibrary'
import { connected, partsOf, wiresOf } from '../app/wiring/wiring'
import type { CanvasPart, CanvasPin, WiringContext } from '../app/wiring/wiring'

/* The device canvas of a small project on a bundled board, for the tests of src/app/wiring. */

export const catalog = bundledServiceCatalog()

/** The canvas of a part of a project on the board `kind`. */
export const seen = (kind: string, part: BoardPart) => {
  const board = boardFromProfile(profileFromBoard(kind, catalog), bundledBoard(kind), catalog)
  const ctx: WiringContext = { catalog, board, kind, hardware: boardHardware(kind), devices: deviceList(part, catalog, board), parts: bundledParts(), models: part.wiring?.models ?? [], feeds: part.wiring?.feeds ?? [] }
  const parts = partsOf(ctx)
  return { ctx, parts, ...wiresOf(ctx, parts, part.wiring?.supply ?? []) }
}
export const withDevices = (...devices: ProjectDevice[]): BoardPart => ({ ...emptyPart(), devices })
export const servo = (config: ProjectDevice['config'] = {}): ProjectDevice => ({ id: 20, type: 'servo', name: 'Arm', config })
export const pinOf = (parts: readonly CanvasPart[], part: string, is: (pin: CanvasPin) => boolean): CanvasPin => {
  const pin = parts.find((p) => p.key === part)?.pins.find(is)
  if (!pin) throw new Error(`${part} has no such pin`)
  return pin
}
export const gives = (device: number, pin: number) => (p: CanvasPin) => p.role.kind === 'pin' && p.role.at.device === device && p.role.at.pin === pin
export const role = (kind: string) => (p: CanvasPin) => p.role.kind === kind
/** Links two pins, and the canvas anew. */
export const link = (kind: string, part: BoardPart, a: (parts: readonly CanvasPart[]) => CanvasPin, b: (parts: readonly CanvasPart[]) => CanvasPin): BoardPart => {
  const { ctx, parts } = seen(kind, part)
  return connected(part, ctx, parts, a(parts), b(parts))
}
