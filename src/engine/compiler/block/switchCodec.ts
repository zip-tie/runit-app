import { CASES_EDITOR, casesOf } from '../../model/program/cases'
import { utf8 } from '../../wire/format/bytes'
import type { BlockCodec } from './codecs'

/** `vm_block_switch_data_t`: what the cases are, then their values: an i32 each, or a text each with its NUL. */
const HEAD = 4
const NUMBERS = 0
const TEXTS = 1

const isI32 = (v: number): boolean => Number.isInteger(v) && v >= -0x80000000 && v <= 0x7fffffff

/**
 * The cases of a switch. They are texts when the selector is a text, or may be one (a field of a message) and a case is no
 * number; else numbers, a case without a value standing for its place.
 */
export const switchCasesCodec: BlockCodec = {
  editor: CASES_EDITOR,
  encode: ({ instance, pins, reads, report }) => {
    const cases = casesOf(instance.editor, pins.outputs.length)
    const selector = reads(0)
    const texts = selector === 'text' || (selector === 'unknown' && cases.some((v) => typeof v === 'string'))
    const seen = new Set<number | string>()
    let ok = true
    const wrong = (index: number, code: string, message: string) => {
      ok = false
      report('error', code, message, { pin: { side: 'out', index } })
    }
    const values = cases.map((given, i): number | string => {
      const value = texts ? (given === null ? '' : String(given)) : given ?? i
      if (value === '') wrong(i, 'case-empty', 'This case needs a text.')
      else if (typeof value === 'string' && !texts) wrong(i, 'case-not-number', 'The selector is a number: this case needs one too.')
      else if (typeof value === 'number' && !isI32(value)) wrong(i, 'case-not-integer', 'A case is a whole number: the selector is rounded.')
      else if (seen.has(value)) wrong(i, 'case-twice', 'Another case has this value: only the first one would fire.')
      seen.add(value)
      return value
    })
    if (!ok) return null
    const parts = values.map((v) => {
      if (typeof v === 'string') return utf8(`${v}\0`)
      const bytes = new Uint8Array(4)
      new DataView(bytes.buffer).setInt32(0, v, true)
      return bytes
    })
    return Uint8Array.from([texts ? TEXTS : NUMBERS, ...new Array<number>(HEAD - 1).fill(0), ...parts.flatMap((p) => [...p])])
  },
}
