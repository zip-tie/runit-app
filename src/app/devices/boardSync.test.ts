import { describe, expect, it, vi } from 'vitest'
import { bundledLinkDefinitions, bundledServiceCatalog, frameImage, linkFrames, recordMaxBytes } from '@backend'
import type { RunitLink } from '@backend'
import { newBlock } from '@engine'
import { bundledBoard } from '../devices/boardDescriptor'
import { DEVICE_CLASS, PROJECT_CLASS, PROJECT_RECORD_ID, SETTINGS_CLASS, USER_CLASS } from '../devices/devices'
import { boardView, emptyPart, emptyProject } from '../project/projectFile'
import type { BoardLink, BoardPart, BoardView, Step } from '../project/projectFile'
import {
  connectionRecords,
  problemsLine,
  programBootSections,
  PROJECT_TAG_RECORD_ID,
  recordSizeProblems,
  staleRecords,
  writeProblems,
  writePlan,
  writeToBoard,
  writtenText,
} from './boardSync'

describe('boardSync', () => {
  const defs = bundledLinkDefinitions()
  const catalog = bundledServiceCatalog()
  const board = bundledBoard('pcb')
  const tag = { project: 'p', name: 'P', board: 1 }
  /** Board 1 of a project with two boards, its part with `change`. */
  const viewOf = (change: Partial<BoardPart> = {}, links: readonly BoardLink[] = []) => {
    const project = emptyProject('P')
    const two = { id: 2, name: 'Two', part: emptyPart() }
    return boardView({ ...project, boards: [{ ...project.boards[0]!, part: { ...emptyPart(), ...change } }, two], links }, 1)
  }

  it('orders writePlan so boot list and tag are removed first and written last', () => {
    const rec = { id: ((DEVICE_CLASS << 24) | 10) >>> 0, frames: [new Uint8Array([1, 2])] }
    const boot = { id: PROJECT_RECORD_ID, frames: [new Uint8Array([3, 4])] }
    const tagRecord = { id: PROJECT_TAG_RECORD_ID, frames: [new Uint8Array([5, 6])] }
    const dropId = ((DEVICE_CLASS << 24) | 99) >>> 0

    const plan = writePlan([PROJECT_RECORD_ID, PROJECT_TAG_RECORD_ID, dropId], [rec], [dropId], boot, tagRecord)
    expect(plan.map((s) => [s.kind, s.id])).toEqual([
      ['remove', PROJECT_RECORD_ID],
      ['remove', PROJECT_TAG_RECORD_ID],
      ['store', rec.id],
      ['remove', dropId],
      ['store', PROJECT_RECORD_ID],
      ['store', PROJECT_TAG_RECORD_ID],
    ])
  })

  it('writes nothing to a board in its safe state: only SYS SAFE is asked', async () => {
    const asked: (string | undefined)[] = []
    const request = vi.fn(async (_req: unknown, opts?: { label?: string }) => {
      asked.push(opts?.label)
      return new Uint8Array([1, 0, 0, 0, 0]) // sys_system_safe_t: SYS_SYSTEM_SAFE_STOP, 0 ms
    })
    const link = { defs, catalog, state: 'connected', request } as unknown as RunitLink

    await expect(writeToBoard(link, catalog, board, viewOf(), tag)).rejects.toThrow('safe state')
    expect(asked).toEqual(['SYS SAFE'])
  })

  it('asks a board nothing while the project gives it two links to the same other board', async () => {
    const request = vi.fn()
    const link = { defs, catalog, state: 'connected', request } as unknown as RunitLink
    const wire = (uart: number, from: number, to: number): BoardLink => ({ kind: 'uart', wire: { uart, tx: 17, rx: 18, baud: 115200 }, from, to })

    await expect(writeToBoard(link, catalog, board, viewOf({}, [wire(1, 1, 2), wire(2, 2, 1)]), tag)).rejects.toThrow('two links')
    expect(request).not.toHaveBeenCalled()
  })

  it('names every mistake before a Write, a pin that is not set with its device and label', async () => {
    const lcd = (id: number, name: string) => ({ id, type: 'spi_lcd', name, config: { bus: 2 } })
    const view = viewOf({ devices: [{ id: 2, type: 'esp32s3_spi', name: 'Bus', config: { sclk_pin: { device: 0, pin: 12 } } }, lcd(20, 'Front'), lcd(21, 'Rear')] })
    const problems = writeProblems(view, catalog, board)
    expect(problems).toEqual(expect.arrayContaining(['Front: DC pin is not set.', 'Rear: DC pin is not set.']))

    const request = vi.fn()
    await expect(writeToBoard({ defs, catalog, state: 'connected', request } as unknown as RunitLink, catalog, board, view, tag)).rejects.toThrow(problemsLine(problems))
    expect(request).not.toHaveBeenCalled()
  })

  it('says the first mistake, and how many more there are', () => {
    expect(problemsLine(['A.'])).toBe('A.')
    expect(problemsLine(['A.', 'B.', 'C.'])).toBe('A. 2 more to fix: the Project page lists them.')
  })

  it('stores the links the board makes, wired and wireless, not the ones made to it', async () => {
    const writes: number[] = []
    const asked: string[] = []
    const { key } = catalog.service('ACTIONS')
    const { op } = catalog.command(catalog.service('ACTIONS'), 'WRITE')
    const request = vi.fn(async (req: { key: number; body: Uint8Array }, opts?: { label?: string }) => {
      if (req.key === key && req.body[1] === op) writes.push(...req.body.subarray(4)) // [dir][op][offset u16][data]
      asked.push(opts?.label ?? '')
      if (opts?.label?.includes('PEERS')) return new Uint8Array(1) // no session
      if (opts?.label?.includes('LIST (links)')) return new Uint8Array(0) // no device
      return new Uint8Array(opts?.label === 'SYS SAFE' ? 5 : 2) // not in its safe state; ACTIONS LIST: 0 records
    })
    const link = { defs, catalog, state: 'connected', request } as unknown as RunitLink
    const links: BoardLink[] = [
      { kind: 'uart', wire: { uart: 1, tx: 17, rx: 18, baud: 115200 }, from: 1, to: 2 },
      { kind: 'ble', link: { addr: 'AA:BB:CC:DD:EE:FF', addrType: 0 }, from: 1 },
    ]
    const toIt: BoardLink = { kind: 'uart', wire: { uart: 2, tx: 4, rx: 5, baud: 57600 }, from: 2 }

    await writeToBoard(link, catalog, board, viewOf({}, [...links, toIt]), tag)

    const image = [...frameImage(linkFrames(defs, catalog, links))].join()
    expect(writes.join()).toContain(image)
    // Made last, once everything is stored: the Write may have come over a link.
    expect(asked.findIndex((l) => l.includes('PEERS'))).toBeGreaterThan(asked.lastIndexOf('ACTIONS WRITE'))
    expect(asked.filter((l) => l.includes('ATTACH'))).toHaveLength(2)
  })

  it('runs what the channels carry after the channels and the devices are made', async () => {
    const run: number[] = []
    const actions = catalog.service('ACTIONS')
    const { op } = catalog.command(actions, 'RUN_ALL')
    const request = vi.fn(async (req: { key: number; body: Uint8Array }, opts?: { label?: string }) => {
      if (req.key === actions.key && req.body[1] === op) run.push(new DataView(req.body.buffer, req.body.byteOffset + 2).getUint32(0, true)) // [dir][op][id u32]
      if (['PROVIDER', 'SESSION'].some((id) => catalog.service(id).key === req.key)) return new Uint8Array(1) // none of them
      return new Uint8Array(opts?.label === 'SYS SAFE' ? 5 : 2)
    })
    const changeTable = vi.fn((work: () => Promise<unknown>) => work())
    const link = { defs, catalog, state: 'connected', request, changeTable } as unknown as RunitLink
    const gatt = [{ uuid: 0xee00, characteristics: [{ provider: 16, chr: 0xee01, framed: false, name: '', carries: [defs.keys.log!] }] }]
    const devices = [{ id: 40, type: 'pca9685', name: 'PWM', config: { i2c_bus: 1 } }]

    await writeToBoard(link, catalog, board, viewOf({ settings: { values: {}, tables: {}, gatt }, devices }), tag)

    const [made, device, carried] = [catalog.service('BLE').recordId!, ((DEVICE_CLASS << 24) | 40) >>> 0, catalog.service('DATA_MATRIX').recordId!].map((id) => run.indexOf(id))
    expect(made).toBeGreaterThanOrEqual(0)
    expect(device).toBeGreaterThan(made!)
    expect(carried).toBe(run.length - 1)
    // The channels are made while the link knows the table changes, and once.
    expect(changeTable).toHaveBeenCalledTimes(1)
    expect(run.filter((id) => id === catalog.service('BLE').recordId)).toHaveLength(1)
  })

  it('identifies stale records without ever touching boot list, user actions or Wi-Fi/MQTT records', () => {
    const conn = [...connectionRecords()]
    const staleDev = ((DEVICE_CLASS << 24) | 5) >>> 0
    const keptDev = ((DEVICE_CLASS << 24) | 6) >>> 0
    const staleSetting = ((SETTINGS_CLASS << 24) | 0xfe) >>> 0
    const staleChunk = ((PROJECT_CLASS << 24) | 2) >>> 0
    const userAction = ((USER_CLASS << 24) | 1) >>> 0

    const ids = [...conn, PROJECT_RECORD_ID, staleDev, keptDev, staleSetting, staleChunk, userAction]
    expect(staleRecords(ids, new Set([keptDev]))).toEqual([staleDev, staleSetting, staleChunk])
  })

  it('flags oversized records against recordMaxBytes()', () => {
    const ok = { id: 1, frames: [new Uint8Array(10)] }
    const huge = { id: 2, frames: [new Uint8Array(recordMaxBytes() + 1)] }
    expect(recordSizeProblems([ok])).toEqual([])
    expect(recordSizeProblems([huge])).toHaveLength(1)
  })

  it('builds programBootSections for empty, disabled, invalid and valid programs', () => {
    expect(programBootSections(defs, catalog, board, viewOf()).kind).toBe('empty')

    const disabled = viewOf({
      autorun: false,
      program: {
        variables: [{ id: 'v1', kind: 'value' as const, name: 'x', type: 'f32' as const, count: 1 }],
        blocks: [],
      },
    })
    expect(programBootSections(defs, catalog, board, disabled).kind).toBe('disabled')

    const invalid = viewOf({ program: { variables: [], blocks: [newBlock('bad', 'no_such_block')] } })
    expect(programBootSections(defs, catalog, board, invalid).kind).toBe('invalid')

    const valid = viewOf({
      program: {
        variables: [{ id: 'v1', kind: 'value' as const, name: 'x', type: 'f32' as const, count: 1 }],
        blocks: [
          newBlock('b1', 'set', {
            inputs: [null, { kind: 'variable', path: { root: 'v1', steps: [] } }],
            values: { value: 7 },
          }),
        ],
      },
    })
    const built = programBootSections(defs, catalog, board, valid)
    expect(built.kind).toBe('ok')
    expect(built.sections.length).toBeGreaterThan(0)
  })
})

describe('what a Write puts on the board', () => {
  const step = (device: number): Step => ({ kind: 'device', device, contract: 'IO', command: 'LEVEL', args: { pin: 0, level: 1 } })
  const alias = (id: number, name = `PWM ${id}`) => ({ id, type: 'pca9685', name, board: 2, remoteId: id })
  const uart = (from: number, to: number, controller = 1): BoardLink => ({ kind: 'uart', wire: { uart: controller, tx: 17, rx: 18, baud: 115200 }, from, to })
  const part: BoardPart = { ...emptyPart(), devices: [alias(40), alias(41)], actions: [{ id: 1, name: 'Act', steps: [step(40)] }] }
  const two = { id: 2, name: 'Two', part: emptyPart() }
  const view: BoardView = { ...part, id: 1, name: 'One', boards: [two], links: [uart(1, 2)] }
  const same = (change: Partial<BoardView>) => writtenText({ ...view, ...change }) === writtenText(view)
  const showing = (board: number) => ({
    objects: [
      { id: 1, kind: 'screen' as const, name: 'Main' },
      { id: 2, kind: 'bar' as const, name: 'Bar', parent: 1, bindings: { value: { source: { kind: 'variable' as const, id: 'v1', board } } } },
    ],
  })

  it('is not changed by what stays in the app: an alias nothing uses, a name, a link another board makes', () => {
    expect(same({ devices: [alias(40), alias(41, 'Renamed'), alias(42)], pinAliases: [{ device: 41, pin: 1, name: 'LED' }] })).toBe(true)
    expect(same({ name: 'Rover', boards: [{ ...two, name: 'Pump', part: { ...emptyPart(), devices: [{ id: 9, type: 'pca9685', name: 'PWM' }] } }] })).toBe(true)
    expect(same({ links: [uart(1, 2), uart(2, 1, 2)] })).toBe(true)
    expect(same({ powerDisplay: [] })).toBe(true)
  })

  it('is changed by a used alias, and by the kind of link it goes over', () => {
    expect(same({ actions: [{ id: 1, name: 'Act', steps: [step(40), step(41)] }] })).toBe(false)
    expect(same({ links: [{ kind: 'ble', link: { addr: 'AA:00:00:00:00:02', addrType: 0 }, from: 2, to: 1 }, uart(1, 3)] })).toBe(false)
  })

  it('is changed by the links the board makes', () => {
    expect(same({ links: [uart(1, 2), uart(1, 3, 2)] })).toBe(false)
  })

  it("is changed by its program's values on another board's screens, not by the others there", () => {
    expect(same({ boards: [{ ...two, part: { ...emptyPart(), screens: showing(1) } }] })).toBe(false)
    expect(same({ boards: [{ ...two, part: { ...emptyPart(), screens: showing(3) } }] })).toBe(true)
  })
})
