import { BLOCK_TEXT_MAX, SLOT_FORMAT_WIRE, TEMPLATE_DECIMALS_MAX, templateBytes, templateRuns, TEXT_EDITOR, textEditorOf } from '../../model/program/textTemplate'
import type { BlockCodec } from './codecs'

/** `vm_block_text_data_t`: how many slots, how many bytes of text; then how each slot is shown, then the text with its marks. */
export const textCodec: BlockCodec = {
  editor: TEXT_EDITOR,
  encode: ({ instance, pins, report }) => {
    const { text, slots } = textEditorOf(instance.editor)
    const shown = templateRuns(text).flatMap((run) => (run.kind === 'slot' ? [run.slot] : []))
    if (text === '') {
      report('error', 'text-empty', 'The block has no text.')
      return null
    }
    if (shown.length !== pins.inputs.length || shown.some((slot, i) => slot !== i)) {
      report('error', 'text-slots', 'The text does not show the values of the block in their order: write it again.')
      return null
    }
    const bytes = templateBytes(text)
    if (bytes.length > BLOCK_TEXT_MAX) {
      report('error', 'text-too-long', `The text takes ${bytes.length} bytes; the board takes ${BLOCK_TEXT_MAX}.`)
      return null
    }
    const looks = shown.flatMap((slot) => {
      const { decimals = 1, format = 'number' } = slots[slot] ?? {}
      return [Math.max(0, Math.min(TEMPLATE_DECIMALS_MAX, Math.trunc(decimals))), SLOT_FORMAT_WIRE[format]]
    })
    return Uint8Array.from([shown.length, bytes.length, 0, 0, ...looks, ...bytes])
  },
}
