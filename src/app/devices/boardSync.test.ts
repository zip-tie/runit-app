import { describe, expect, it, vi } from 'vitest'
import { bundledLinkDefinitions, bundledServiceCatalog, frameImage, linkFrames, recordMaxBytes } from '@backend'
import type { RunitLink } from '@backend'
import { newBlock } from '@engine'
import { bundledBoard } from '../devices/boardDescriptor'
import { DEVICE_CLASS, PROJECT_CLASS, PROJECT_RECORD_ID, SETTINGS_CLASS, USER_CLASS } from '../devices/devices'
import { emptyProject } from '../project/projectFile'
import {
  connectionRecords,
  programBootSections,
  PROJECT_TAG_RECORD_ID,
  recordSizeProblems,
  staleRecords,
  writePlan,
  writeToBoard,
} from './boardSync'

describe('boardSync', () => {
  const defs = bundledLinkDefinitions()
  const catalog = bundledServiceCatalog()
  const board = bundledBoard('pcb')

  it('orders writePlan so boot list and tag are removed first and written last', () => {
    const rec = { id: ((DEVICE_CLASS << 24) | 10) >>> 0, frames: [new Uint8Array([1, 2])] }
    const boot = { id: PROJECT_RECORD_ID, frames: [new Uint8Array([3, 4])] }
    const tag = { id: PROJECT_TAG_RECORD_ID, frames: [new Uint8Array([5, 6])] }
    const dropId = ((DEVICE_CLASS << 24) | 99) >>> 0

    const plan = writePlan([PROJECT_RECORD_ID, PROJECT_TAG_RECORD_ID, dropId], [rec], [dropId], boot, tag)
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
      return new Uint8Array([1, 0, 0, 0, 0]) // sys_system_safe_t: SYS_SAFE_STOP, 0 ms
    })
    const link = { defs, catalog, state: 'connected', request } as unknown as RunitLink

    await expect(writeToBoard(link, catalog, board, emptyProject('P'), { project: 'p', name: 'P' })).rejects.toThrow('safe state')
    expect(asked).toEqual(['SYS SAFE'])
  })

  it('stores every link to another board, the wired ones too', async () => {
    const writes: number[] = []
    const { key } = catalog.service('ACTIONS')
    const { op } = catalog.command(catalog.service('ACTIONS'), 'WRITE')
    const request = vi.fn(async (req: { key: number; body: Uint8Array }, opts?: { label?: string }) => {
      if (req.key === key && req.body[1] === op) writes.push(...req.body.subarray(4)) // [dir][op][offset u16][data]
      return new Uint8Array(opts?.label === 'SYS SAFE' ? 5 : 2) // not in its safe state; ACTIONS LIST: 0 records
    })
    const link = { defs, catalog, state: 'connected', request } as unknown as RunitLink
    const links = [
      { kind: 'uart' as const, wire: { uart: 1, tx: 17, rx: 18, baud: 115200 } },
      { kind: 'ble' as const, link: { addr: 'AA:BB:CC:DD:EE:FF', addrType: 0 } },
    ]

    await writeToBoard(link, catalog, board, { ...emptyProject('P'), links }, { project: 'p', name: 'P' })

    const image = [...frameImage(linkFrames(defs, catalog, links))].join()
    expect(writes.join()).toContain(image)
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
    expect(programBootSections(defs, catalog, board, emptyProject('E')).kind).toBe('empty')

    const disabled = {
      ...emptyProject('D'),
      autorun: false,
      program: {
        variables: [{ id: 'v1', kind: 'value' as const, name: 'x', type: 'f32' as const, count: 1 }],
        blocks: [],
      },
    }
    expect(programBootSections(defs, catalog, board, disabled).kind).toBe('disabled')

    const invalid = {
      ...emptyProject('I'),
      program: { variables: [], blocks: [newBlock('bad', 'no_such_block')] },
    }
    expect(programBootSections(defs, catalog, board, invalid).kind).toBe('invalid')

    const valid = {
      ...emptyProject('V'),
      program: {
        variables: [{ id: 'v1', kind: 'value' as const, name: 'x', type: 'f32' as const, count: 1 }],
        blocks: [
          newBlock('b1', 'set', {
            inputs: [null, { kind: 'variable', path: { root: 'v1', steps: [] } }],
            values: { value: 7 },
          }),
        ],
      },
    }
    const built = programBootSections(defs, catalog, board, valid)
    expect(built.kind).toBe('ok')
    expect(built.sections.length).toBeGreaterThan(0)
  })
})
