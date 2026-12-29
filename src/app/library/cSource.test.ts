import { describe, expect, it } from 'vitest'
import { cLines, lineOfOperation } from './cSource'

describe('cLines', () => {
  it('colours a line by its words', () => {
    expect(cLines('static uint8_t a = get(0x1Fu, "x//y"); // end')[0]!.filter((t) => t.kind !== 'plain')).toEqual([
      { kind: 'keyword', text: 'static' }, { kind: 'type', text: 'uint8_t' }, { kind: 'call', text: 'get' },
      { kind: 'number', text: '0x1Fu' }, { kind: 'string', text: '"x//y"' }, { kind: 'comment', text: '// end' },
    ])
    expect(cLines('#define REG_ID 0xD0')[0]!.filter((t) => t.text.trim()).map((t) => t.kind)).toEqual(['macro', 'macro', 'number'])
  })

  it('keeps every character and a comment over its lines', () => {
    const source = '/** one\n * two */\nint a;\n\nchar b = \'"\';'
    const lines = cLines(`${source}\n`)
    expect(lines.map((line) => line.map((t) => t.text).join('')).join('\n')).toBe(source)
    expect(lines.slice(0, 2).map((line) => line.map((t) => t.kind))).toEqual([['comment'], ['comment']])
    expect(cLines('a\r\nb')).toHaveLength(2)
  })
})

describe('lineOfOperation', () => {
  const source = [
    'OP_DECLARE_READ(CONTRACT_IO, OP_VOLTAGE) {', '}', 'OP_DECLARE_WRITE(CONTRACT_IO, OP_VOLTAGE) {', '}',
    'k_ops[] = {', '  OP_ENTRY(CONTRACT_IO, OP_VOLTAGE), OP_ENTRY_R(CONTRACT_IO, OP_VOLTAGES),', '};',
  ].join('\n')

  it('is the handler of that side', () => {
    expect([lineOfOperation(source, 'CONTRACT_IO_OP_VOLTAGE', 'read'), lineOfOperation(source, 'CONTRACT_IO_OP_VOLTAGE', 'write')]).toEqual([1, 3])
  })

  it('is the handler that writes the bytes of its answer itself', () => {
    expect(lineOfOperation('\nOP_DECLARE_READ_OUT(CONTRACT_PD, OP_OPTIONS) {\n}\nOP_ENTRY_R(CONTRACT_PD, OP_OPTIONS),', 'CONTRACT_PD_OP_OPTIONS', 'read')).toBe(2)
  })

  it('is the row of the table where the driver has no handler of its own', () => {
    expect(lineOfOperation(source, 'CONTRACT_IO_OP_VOLTAGES', 'read')).toBe(6)
    expect(lineOfOperation(source, 'CONTRACT_IO_OP_VOLTAGES', 'write')).toBeUndefined()
    expect(lineOfOperation(source, 'CONTRACT_IO_OP_LEVEL', 'read')).toBeUndefined()
  })
})
