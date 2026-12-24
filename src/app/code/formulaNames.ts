import type { ExpressionLanguage } from '@engine'

/*
 * The formula as the user reads and types it. A block keeps its formula with the inputs as `in0`, `in1` …; the field never shows
 * those: a wired input is written as what it reads (`speed`, `MQTT receive.Message.temp`), one with no wire as `?`, the same as
 * on the canvas. `shownName` and `inputNames` give the names, `readShown` turns the typed text back.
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
    const inWord = /[\p{L}\p{N}_.]$/u.test(text.slice(0, at))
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
