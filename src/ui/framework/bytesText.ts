import { hexBytes } from '@ui/hex'

/** What is typed in a hex byte field, and the value the field had with it. */
export interface BytesDraft {
  readonly text: string
  readonly value: readonly number[]
}

/** The bytes typed (`00 01 ff`); undefined while one of them is no byte yet. */
export const parseBytesText = (text: string): number[] | undefined => {
  const parts = text.trim().split(/[\s,]+/).filter(Boolean)
  return parts.every((part) => /^(0x)?[0-9a-f]{1,2}$/i.test(part)) ? parts.map((part) => parseInt(part, 16)) : undefined
}

/** What the field shows: the text as typed while the value is still the one typed with it, else the value (Undo, Defaults). */
export const shownBytesText = (value: readonly number[], draft: BytesDraft | undefined): string =>
  draft && draft.value.length === value.length && draft.value.every((byte, i) => byte === value[i]) ? draft.text : hexBytes(value)
