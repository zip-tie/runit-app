import { describe, expect, it } from 'vitest'
import { errorCatalog, errorIdKinds, type ErrorInfo, type IdKindInfo } from '../definitions'
import { combineResolvers, ErrorInterpreter, refKey, refWithin } from './interpret'

describe('ErrorInterpreter', () => {
  it('formats refKey, checks refWithin and combines resolvers in priority order', () => {
    const dev = { kind: 'device', id: 3 }
    const pin = { kind: 'pin', id: 5, scope: dev }
    expect(refKey(dev)).toBe('device:3')
    expect(refKey(pin)).toBe('device:3/pin:5')
    expect(refWithin(pin, dev)).toBe(true)
    expect(refWithin(pin, 'device:3')).toBe(true)
    expect(refWithin(pin, 'device:4')).toBe(false)

    const combined = combineResolvers(
      (ref) => (ref.id === 3 ? { label: 'First', target: 'a' } : undefined),
      (ref) => (ref.id === 3 ? { label: 'Second', target: 'b' } : { label: 'Fallback' }),
    )
    expect(combined(dev)).toEqual({ label: 'First', target: 'a' })
    expect(combined({ kind: 'device', id: 9 })).toEqual({ label: 'Fallback' })
  })

  it('interprets known and unknown tags and supports custom RefResolver labels', () => {
    const catalog = errorCatalog()
    const firstTag = [...catalog.keys()][0]!
    const info = catalog.get(firstTag)!
    const interpreter = new ErrorInterpreter({
      resolve: (ref) => (ref.kind === 'device' && ref.id === 7 ? { label: 'Motor A', target: { id: 7 } } : undefined),
    })

    expect(interpreter.label({ kind: 'device', id: 7 })).toBe('Motor A')
    expect(interpreter.target({ kind: 'device', id: 7 })).toEqual({ id: 7 })

    const knownReport = interpreter.interpret({
      source: 'internal',
      time: 100,
      chain: [{ tag: firstTag, severity: info.severity, payload: new Uint8Array(0), info }],
      chainCut: false,
    })
    expect(knownReport.cause?.known).toBe(true)
    expect(knownReport.cause?.name).toBe(info.name)

    const unknownTag = 0x00ff_9999
    const unknownReport = interpreter.interpret({
      source: 'internal',
      time: 100,
      chain: [{ tag: unknownTag, severity: 1, payload: new Uint8Array(0) }],
      chainCut: false,
    })
    expect(unknownReport.cause?.known).toBe(false)
    expect(unknownReport.cause?.message).toContain(String(unknownTag & 0xffff))
  })

  it('formats negative hex values as unsigned, resolves set_of via id_kind_by, and ignores non-integer bitsets', () => {
    const tagHex = 0x0001_0001
    const tagSet = 0x0001_0002
    const errors = new Map<number, ErrorInfo>([
      [
        tagHex,
        {
          tag: tagHex,
          name: 'ERR_TEST_HEX',
          module: 'TEST',
          severity: 2,
          context: false,
          description: '',
          message: 'code={code}',
          fields: [{ name: 'code', type: 'i32', offset: 0, size: 4, format: 'hex' }],
        },
      ],
      [
        tagSet,
        {
          tag: tagSet,
          name: 'ERR_TEST_SET',
          module: 'TEST',
          severity: 2,
          context: false,
          description: '',
          message: 'items={items}',
          fields: [
            { name: 'sel', type: 'u8', offset: 0, size: 1 },
            { name: 'items', type: 'u32', offset: 1, size: 4, id_kind_by: { field: 'sel', kinds: { '1': 'item_set' } } },
          ],
        },
      ],
    ])
    const kinds = new Map<string, IdKindInfo>([
      ...errorIdKinds(),
      ['item_set', { alias: 'Items', set_of: 'item' }],
      ['item', { alias: 'Item' }],
    ])

    const interpreter = new ErrorInterpreter({
      errors,
      kinds,
      resolve: (ref) => (ref.kind === 'item' ? { label: `Item#${ref.id}` } : undefined),
    })

    const hexReport = interpreter.interpret({
      source: 'internal',
      time: 0,
      chain: [{ tag: tagHex, severity: 2, payload: new Uint8Array(0), info: errors.get(tagHex), fields: { code: -1 } }],
      chainCut: false,
    })
    expect(hexReport.message).toBe('code=0xFFFFFFFF')

    const setReport = interpreter.interpret({
      source: 'internal',
      time: 0,
      chain: [{ tag: tagSet, severity: 2, payload: new Uint8Array(0), info: errors.get(tagSet), fields: { sel: 1, items: 0b101 } }],
      chainCut: false,
    })
    expect(setReport.message).toBe('items=Item#0, Item#2')

    // Non-integer float must not throw RangeError from BigInt()
    const badFloat = interpreter.interpret({
      source: 'internal',
      time: 0,
      chain: [{ tag: tagSet, severity: 2, payload: new Uint8Array(0), info: errors.get(tagSet), fields: { sel: 1, items: 1.5 } }],
      chainCut: false,
    })
    expect(badFloat.message).toBe('items=')
  })
})
