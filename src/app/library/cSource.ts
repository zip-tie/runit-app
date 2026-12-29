import type { Side } from '@backend'

/* C as the library shows it: coloured line by line, and where in it a driver answers an operation. */

export type CKind = 'comment' | 'string' | 'macro' | 'number' | 'keyword' | 'type' | 'call' | 'plain'
export interface CToken { readonly kind: CKind; readonly text: string }

const KEYWORDS = 'auto|bool|break|case|char|const|constexpr|continue|default|do|double|else|enum|extern|false|float|for|goto|if|inline|int|long|nullptr|register|restrict|return|short|signed|sizeof|static|static_assert|struct|switch|true|typedef|typeof|union|unsigned|void|volatile|while'
const TOKEN = new RegExp([
  String.raw`(?<comment>\/\*[\s\S]*?(?:\*\/|(?![\s\S]))|\/\/[^\n]*)`,
  String.raw`(?<string>"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)`,
  String.raw`(?<macro>(?<=^[ \t]*)#[ \t]*\w+|\b[A-Z][A-Z0-9_]+\b)`,
  String.raw`(?<number>\b(?:0[xX][\da-fA-F']+|\d[\d.']*(?:[eE][+-]?\d+)?)[uUlLfF]*\b)`,
  String.raw`(?<keyword>\b(?:${KEYWORDS})\b)`,
  String.raw`(?<type>\b\w+_[teh]\b)`,
  String.raw`(?<call>\b[a-zA-Z_]\w*(?=\())`,
  String.raw`(?<plain>\w+)`,
].join('|'), 'gm')

/** The lines of a source, each its coloured pieces. */
export const cLines = (source: string): CToken[][] => {
  const lines: CToken[][] = [[]]
  const add = (kind: CKind, text: string) => text.split('\n').forEach((part, i) => {
    if (i > 0) lines.push([])
    if (!part) return
    const line = lines.at(-1)!
    const last = line.at(-1)
    if (last?.kind === kind) line[line.length - 1] = { kind, text: last.text + part }
    else line.push({ kind, text: part })
  })
  const text = source.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  let at = 0
  for (const match of text.matchAll(TOKEN)) {
    add('plain', text.slice(at, match.index))
    add(Object.entries(match.groups!).find(([, found]) => found !== undefined)![0] as CKind, match[0])
    at = match.index + match[0].length
  }
  add('plain', text.slice(at))
  return lines
}

/**
 * The line (from 1) where a driver answers a side of the operation `symbol` (`CONTRACT_SENSOR_OP_VALUE`): its handler
 * (`OP_DECLARE_READ(CONTRACT_SENSOR, OP_VALUE)`, `OP_DECLARE_READ_OUT(...)`), else its row in the driver's table (`OP_ENTRY_R(...)`), which may take the firmware's.
 */
export const lineOfOperation = (source: string, symbol: string, side: Side): number | undefined => {
  const [handler, row] = side === 'read' ? ['READ(?:_OUT)?', '_R'] : ['WRITE', '_W']
  const find = (macro: string) => [...source.matchAll(new RegExp(String.raw`\b${macro}\(\s*(\w+)\s*,\s*(\w+)`, 'g'))].find(([, owner, op]) => `${owner}_${op}` === symbol)?.index
  const at = find(`OP_DECLARE_${handler}`) ?? find(`OP_ENTRY(?:${row})?`)
  return at === undefined ? undefined : source.slice(0, at).split('\n').length
}
