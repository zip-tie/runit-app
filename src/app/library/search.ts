/*
 * The search of the library: over everything that is known of an element, with small mistakes forgiven, the best first. A query is a
 * few words, or a whole question ("how warm is the water"): a word that no element has is left out, all the others have to match.
 */

/** A text of an element and how much a match in it counts. */
export interface SearchField {
  readonly text: string
  readonly weight: number
}

interface IndexedField {
  /** By their place in the index's words. */
  readonly words: readonly number[]
  readonly weight: number
}

export interface SearchIndex<T> {
  readonly entries: readonly { readonly item: T; readonly fields: readonly IndexedField[] }[]
  /** Every word once, in however many texts it is: a word of a query is held against each a single time. */
  readonly words: readonly string[]
  /** How well the words asked for lately fit each of them. */
  readonly fits: Map<string, Float32Array>
}

/** So many words are remembered: a query while it is typed, letter by letter. */
const FITS_KEPT = 64

/** What people say, and the words the elements have for it. */
const MEANS: Readonly<Record<string, readonly string[]>> = {
  warm: ['temperature'], hot: ['temperature'], heat: ['temperature'], cold: ['temperature'], thermometer: ['temperature'], degrees: ['temperature'],
  wet: ['humidity'], damp: ['humidity'], moisture: ['humidity'], weather: ['pressure', 'humidity'], height: ['altitude', 'pressure'],
  far: ['distance'], near: ['distance'], close: ['distance'], range: ['distance'], obstacle: ['distance'],
  spin: ['motor'], turn: ['motor', 'servo'], move: ['motor', 'servo'], wheel: ['motor'], arm: ['servo'], angle: ['servo'],
  screen: ['display'], picture: ['display'], text: ['display'], lamp: ['light', 'led'], glow: ['led'], rgb: ['led'],
  amps: ['current'], ampere: ['current'], volts: ['voltage'], volt: ['voltage'], watts: ['power'], consumption: ['current', 'power'],
  charger: ['usb-c', 'supply'], usb: ['usb-c'], pins: ['gpio', 'expander'], analog: ['adc', 'dac'], analogue: ['adc', 'dac'],
}

/** Words that say nothing of an element. */
const EMPTY = new Set(['a', 'an', 'the', 'is', 'it', 'of', 'in', 'on', 'to', 'for', 'and', 'or', 'with', 'my', 'i', 'how', 'what', 'which', 'do', 'does', 'can', 'me', 'at', 'much', 'many', 'want', 'need', 'some', 'something'])

const plain = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** The words of a text; one with a dash or a digit in it ("usb-c", "ina3221") also without the dash. */
export const wordsOf = (text: string): string[] => {
  const words = plain(text).split(/[^\p{L}\p{N}-]+/u).map((w) => w.replace(/^-+|-+$/g, '')).filter(Boolean)
  return [...new Set(words.flatMap((w) => (w.includes('-') ? [w, w.replaceAll('-', ''), ...w.split('-')] : [w])))]
}

/** Whether `a` becomes `b` by at most `most` letters added, left out, changed or two neighbours swapped. */
const nearly = (a: string, b: string, most: number): boolean => {
  if (Math.abs(a.length - b.length) > most) return false
  let before: number[] = []
  let last = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      const change = last[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)
      const swap = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? before[j - 2]! + 1 : Infinity
      row.push(Math.min(change, swap, last[j]! + 1, row[j - 1]! + 1))
    }
    if (Math.min(...row) > most) return false
    before = last
    last = row
  }
  return last[b.length]! <= most
}

/** How well a word of the query fits a word of an element, 0 to 1. */
const fit = (query: string, word: string): number => {
  if (word === query) return 1
  if (word.startsWith(query)) return 0.6 + 0.3 * (query.length / word.length)
  if (query.length >= 3 && word.includes(query)) return 0.5
  // A mistake is forgiven in a word long enough to tell, also while its end is not typed yet.
  if (query.length < 4) return 0
  const most = query.length >= 8 ? 2 : 1
  if (nearly(query, word, most)) return 0.4
  return word.length > query.length && nearly(query, word.slice(0, query.length), 1) ? 0.3 : 0
}

export const searchIndex = <T>(items: readonly T[], fields: (item: T) => readonly SearchField[]): SearchIndex<T> => {
  const places = new Map<string, number>()
  const placeOf = (word: string): number => {
    const known = places.get(word)
    if (known !== undefined) return known
    places.set(word, places.size)
    return places.size - 1
  }
  const entries = items.map((item) => ({ item, fields: fields(item).map(({ text, weight }) => ({ words: wordsOf(text).map(placeOf), weight })) }))
  return { entries, words: [...places.keys()], fits: new Map() }
}

const fitsOf = ({ words, fits }: Pick<SearchIndex<unknown>, 'words' | 'fits'>, query: string): Float32Array => {
  const known = fits.get(query)
  if (known) return known
  const made = Float32Array.from(words, (word) => fit(query, word))
  if (fits.size >= FITS_KEPT) fits.delete(fits.keys().next().value!)
  fits.set(query, made)
  return made
}

const scoreOf = (fits: Float32Array, fields: readonly IndexedField[]): number => {
  let best = 0
  for (const { words, weight } of fields) {
    for (const word of words) best = Math.max(best, fits[word]! * weight)
  }
  return best
}

/** An item is found with this share of the best one's score, where nobody says another. */
const LEAST_SHARE = 0.25

export interface SearchResult<T> {
  readonly items: readonly T[]
  /** The words that were looked for, for the marks in the texts. */
  readonly words: readonly string[]
}

/** `index`: one, or several searched as one. `share`: what an item needs of the best one's score. The items for `query`, the best first; those that fit equally stay in their order. A query that says nothing: all of them. */
export const search = <T>(index: SearchIndex<T> | readonly SearchIndex<T>[], query: string, share = LEAST_SHARE): SearchResult<T> => {
  const parts = 'fits' in index ? [index] : index
  const entries = parts.flatMap((part) => part.entries)
  const telling = [...new Set(plain(query).split(/[^\p{L}\p{N}-]+/u).filter((w) => w !== '' && !EMPTY.has(w)))]
  if (telling.length === 0) return { items: entries.map((e) => e.item), words: [] }
  const table = telling.map((word) => {
    const said = MEANS[word] ?? []
    const scores = parts.flatMap((part) => {
      const [own, ...others] = [word, ...said].map((w) => fitsOf(part, w)) as [Float32Array, ...Float32Array[]]
      return part.entries.map(({ fields }) => others.reduce((best, fits) => Math.max(best, 0.8 * scoreOf(fits, fields)), scoreOf(own, fields)))
    })
    return { word, said, scores, known: scores.some((s) => s > 0) }
  })
  const known = table.filter((row) => row.known)
  if (known.length === 0) return { items: [], words: [] }
  const found = entries
    .map(({ item }, i) => ({ item, scores: known.map((row) => row.scores[i]!) }))
    .filter(({ scores }) => scores.every((s) => s > 0))
    .map(({ item, scores }) => ({ item, score: scores.reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.score - a.score)
  // One that only mentions the words somewhere is no answer beside one that is about them.
  const least = (found[0]?.score ?? 0) * share
  return { items: found.filter((f) => f.score >= least).map((f) => f.item), words: known.flatMap((row) => [row.word, ...row.said]) }
}

/** `text` in pieces, those that start as one of `words` marked. */
export const marked = (text: string, words: readonly string[]): { readonly text: string; readonly hit: boolean }[] => {
  const pieces = text.split(/([\p{L}\p{N}]+)/u).filter(Boolean)
  const out: { text: string; hit: boolean }[] = []
  const put = (piece: string, hit: boolean) => {
    const last = out.at(-1)
    if (last && last.hit === hit) last.text += piece
    else out.push({ text: piece, hit })
  }
  for (const piece of pieces) {
    const long = plain(piece)
    const length = Math.max(0, ...words.filter((w) => long.startsWith(w)).map((w) => w.length))
    if (length > 0) put(piece.slice(0, length), true)
    if (length < piece.length) put(piece.slice(length), false)
  }
  return out
}
