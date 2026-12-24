import { parseSteps } from '@engine'
import type { ExpressionLanguage, PathStep, Source } from '@engine'

/*
 * The formula as the user reads and types it. A block keeps its formula with the inputs as `in0`, `in1` …; the field never shows
 * those: a wired input is written as what it reads (`speed`, `MQTT receive.Message.temp`), one with no wire as `?`, the same as
 * on the canvas. `shownName` and `inputNames` give the names, `readShown` turns the typed text back.
 * `findNames` finds what is typed and is no input yet: a variable, another block's output, a field of a message.
 */

/** An input with no wire. After a value a `?` is the operator (`a ? b : c`); where a value is expected it is an input. */
export const HOLE = '?'
/** Behind a typed word that looks like an input (`in1`, a variable called so): the word is a name, not the block's input. */
const NAME_MARK = 'ˑ'

/** The place of an input that is being put in the text: `readShown` leaves it as it is, a value. */
export const SLOT = '\uE000'

const INPUT = /^in\d+$/i
const WORD = /^[\p{L}_][\p{L}\p{N}_]*/u
const NUMBER = /^(0x[0-9a-f]+|0b[01]+|\d+\.?\d*(e[+-]?\d+)?|\.\d+(e[+-]?\d+)?)/i

/** Formula text without the marks: a word or a message as the user reads it. */
export const withoutMarks = (text: string): string => text.replaceAll(NAME_MARK, '')

type Language = Pick<ExpressionLanguage, 'tokenize' | 'functions' | 'constants'>

/** What an input is written as: what it reads; in quotes when that word means something else in a formula (a variable called `pi`). */
export const shownName = (language: Language, label: string): string => {
  const word = label.toLowerCase()
  const taken = INPUT.test(label) || word in language.constants || language.functions.some((f) => f.name.toLowerCase() === word) || (WORD.exec(label)?.[0] === label && language.tokenize(label).tokens[0]?.kind === 'op')
  return taken ? `"${label}"` : label
}

/** The name of each wired input, each different: a second input that reads the same is `speed#2`. */
export const inputNames = (language: Language, inputCount: number, labelOf: (pin: number) => string | undefined): ReadonlyMap<number, string> => {
  const names = new Map<number, string>()
  const taken = new Set<string>()
  for (let pin = 0; pin < inputCount; pin++) {
    const label = labelOf(pin)
    if (!label) continue
    const name = shownName(language, label)
    let own = name
    for (let n = 2; taken.has(own); n++) own = `${name}#${n}`
    taken.add(own)
    names.set(pin, own)
  }
  return names
}

/**
 * The text of the field back to the formula the block keeps. `current` is the formula it was shown from: its unwired inputs are
 * the `?` of the text, in order; one more `?` takes an input that is free.
 */
export const readShown = (language: Language, names: ReadonlyMap<number, string>, text: string, current: string, maxInputs: number): string => {
  const known = [...names].sort((a, b) => b[1].length - a[1].length)
  const holes = language.tokenize(current).tokens.filter((t) => t.kind === 'input').map((t) => Number(t.text.slice(2))).filter((pin) => !names.has(pin))
  const spent = new Set(holes)
  const hole = (): number | undefined => {
    const next = holes.shift()
    if (next !== undefined) return next
    for (let pin = 0; pin < maxInputs; pin++) if (!names.has(pin) && !spent.has(pin)) { spent.add(pin); return pin }
    return undefined
  }
  let out = ''
  let value = false
  for (let at = 0; at < text.length;) {
    const rest = text.slice(at)
    const inWord = /[\p{L}\p{N}_."]$/u.test(text.slice(0, at))
    const input = inWord ? undefined : known.find(([, name]) => rest.startsWith(name) && !/^([\p{L}\p{N}_[#]|\.[\p{L}_])/u.test(rest.slice(name.length)))
    if (input) {
      out += `in${input[0]}`
      at += input[1].length
      value = true
      continue
    }
    const word = WORD.exec(rest)?.[0]
    if (word) {
      out += INPUT.test(word) ? word + NAME_MARK : word
      at += word.length
      value = language.tokenize(word).tokens[0]?.kind !== 'op'
      continue
    }
    const number = NUMBER.exec(rest)?.[0]
    if (number) {
      out += number
      at += number.length
      value = true
      continue
    }
    const char = rest[0]!
    at++
    const pin = char === HOLE && !value ? hole() : undefined
    if (pin !== undefined) {
      out += `in${pin}`
      value = true
      continue
    }
    out += char
    if (!/\s/.test(char)) value = char === ')' || char === SLOT
  }
  return out
}

/** What a formula can read by a typed name: a variable or another block's output. */
export interface FormulaSource {
  /** Its own name: enough when only one has it. */
  readonly name: string
  /** What the formula writes for it: a variable's path, `MQTT receive.Message`. */
  readonly label: string
  readonly source: Source
  /** What a path typed behind the name reads (`.temp`, `[2]`); undefined where the path leads nowhere. */
  readonly at?: (steps: readonly PathStep[]) => { readonly source: Source; readonly label: string } | undefined
}

/** A name found in a formula, and what it reads. */
export interface FoundName {
  readonly from: number
  readonly to: number
  readonly label: string
  readonly source: Source
  /** The label of the whole thing it reads or reads in (`MQTT receive.Message` of `MQTT receive.Message.temp`). */
  readonly of: string
}

const PATH = /^(\.[\p{L}_][\p{L}\p{N}_]*|\["(?:[^"\\]|\\.)*"\]|\[\d+\])+/u
const GOES_ON = /^([\p{L}\p{N}_[#]|\.[\p{L}_])/u

/** The names in a formula that stand for a source: whole labels first (they may have spaces), then a word only one source is called. */
export const findNames = (language: Language, sources: readonly FormulaSource[], text: string): FoundName[] => {
  const byLength = sources.map((s) => ({ s, typed: shownName(language, s.label).toLowerCase() })).sort((a, b) => b.typed.length - a.typed.length)
  const found: FoundName[] = []
  for (let at = 0; at < text.length;) {
    const rest = text.slice(at)
    const lower = rest.toLowerCase()
    const match = (s: FormulaSource, length: number): FoundName | undefined => {
      const tail = rest.slice(length)
      if (!GOES_ON.test(tail)) return { from: at, to: at + length, label: s.label, source: s.source, of: s.label }
      const path = s.at && PATH.exec(tail)?.[0]
      const steps = path ? parseSteps(path) : undefined
      const read = steps && 'steps' in steps && !GOES_ON.test(tail.slice(path!.length)) ? s.at!(steps.steps) : undefined
      return read && { from: at, to: at + length + path!.length, ...read, of: s.label }
    }
    let hit: FoundName | undefined
    for (const { s, typed } of byLength) if (!hit && lower.startsWith(typed)) hit = match(s, typed.length)
    const word = WORD.exec(rest)?.[0]
    if (!hit && word && !(INPUT.test(word) || word.toLowerCase() in language.constants || language.tokenize(word).tokens[0]?.kind === 'op' || language.functions.some((f) => f.name.toLowerCase() === word.toLowerCase()))) {
      const named = sources.filter((s) => s.name.toLowerCase() === withoutMarks(word).toLowerCase())
      if (named.length === 1) hit = match(named[0]!, word.length)
    }
    if (hit) found.push(hit)
    // Past the name, or past the word, number or character that is none: a name never starts inside a word.
    at = hit?.to ?? at + (word ?? NUMBER.exec(rest)?.[0] ?? rest[0]!).length
    if (!hit) at += PATH.exec(text.slice(at))?.[0].length ?? 0
  }
  return found
}

/** The text with each found name as one plain word of the same length, so it splits into tokens at the same places. */
export const maskNames = (text: string, found: readonly FoundName[]): string =>
  found.reduce((out, f) => out.slice(0, f.from) + '_'.repeat(f.to - f.from) + out.slice(f.to), text)

/** What is being typed before the caret, to search the sources by: the start of a label, spaces included, else the last word. */
export const typedStart = (before: string, sources: readonly FormulaSource[]): string => {
  const lower = before.toLowerCase()
  let best = /[\p{L}_][\p{L}\p{N}_]*$/u.exec(before)?.[0] ?? ''
  if (best && before[before.length - best.length - 1] === '.') best = ''
  for (const { label } of sources) {
    for (let length = Math.min(label.length, before.length); length > best.length; length--) {
      if (!lower.endsWith(label.slice(0, length).toLowerCase()) || /[\p{L}\p{N}_."]$/u.test(before.slice(0, -length))) continue
      best = before.slice(-length)
      break
    }
  }
  return best
}
