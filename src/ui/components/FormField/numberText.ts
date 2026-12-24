/** What a number field takes: whole numbers only, a range. */
export interface NumberRange {
  readonly min?: number
  readonly max?: number
  readonly integer?: boolean
}

/** The number typed; NaN while it is not one yet (an empty box, a lone "-", "12."): it is not committed early. */
export const parseNumberText = (text: string, integer = false): number => {
  const trimmed = text.trim()
  const normalized = integer ? trimmed : trimmed.replace(',', '.')
  return /^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(normalized) ? Number(normalized) : NaN
}

/** Whether the field takes what is typed as its value. */
export const takesNumberText = (text: string, { min, max, integer }: NumberRange): boolean => {
  const number = parseNumberText(text, integer)
  return Number.isFinite(number) && (!integer || Number.isInteger(number)) && (min === undefined || number >= min) && (max === undefined || number <= max)
}

/** Text the field drops when it is left (out of its range, no number): painted red while it stands. An empty box is not. */
export const isRefusedNumberText = (text: string, range: NumberRange): boolean => text.trim() !== '' && !takesNumberText(text, range)

/** What the field takes, for the hint of a refused text. */
export const numberRangeText = ({ min, max, integer }: NumberRange): string => {
  const what = integer ? 'A whole number' : 'A number'
  return min !== undefined && max !== undefined ? `${what} from ${min} to ${max}` : min !== undefined ? `${what}, ${min} or more` : max !== undefined ? `${what}, ${max} or less` : what
}
