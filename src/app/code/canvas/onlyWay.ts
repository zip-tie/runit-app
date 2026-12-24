import type { PickerRow, SourceChoice } from './LinkWindows'

/**
 * The one way two blocks can be linked, when there is nothing to choose: the first sends one thing and one pin of the second takes
 * it. Undefined when there is a choice, when nothing fits, and when the pin holds something the link would push out.
 */
export const onlyWay = (sources: readonly Pick<SourceChoice, 'key'>[], rows: readonly PickerRow[]): PickerRow | undefined => {
  const fit = rows.filter((row) => row.ok)
  return sources.length === 1 && fit.length === 1 && !fit[0]!.replaces ? fit[0] : undefined
}
