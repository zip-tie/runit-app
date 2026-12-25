import type { TrackedHistory } from './history'

/*
 * One Undo and Redo over several histories (the board's part, the whole project, the board profile). Every step carries
 * when it was made (history.ts), so the order is read from the histories themselves: a step another view takes back is
 * out of it at once.
 */

/** One history as the common Undo sees it. */
export interface UndoStore {
  /** When the step Undo would take back was made; undefined: nothing to undo. */
  readonly undoAt: number | undefined
  /** When the step Redo would bring back was made; undefined: nothing to redo. */
  readonly redoAt: number | undefined
  readonly undo: () => void
  readonly redo: () => void
}

export const stepsOf = (tracked: TrackedHistory<unknown> | undefined): Pick<UndoStore, 'undoAt' | 'redoAt'> => ({
  undoAt: tracked?.pastAt.at(-1),
  redoAt: tracked?.futureAt[0],
})

/** The store of the last step made; undefined when there is nothing to undo. */
export const nextUndo = (stores: readonly UndoStore[]): UndoStore | undefined =>
  stores.reduce<UndoStore | undefined>((last, s) => (s.undoAt !== undefined && (last?.undoAt === undefined || s.undoAt > last.undoAt) ? s : last), undefined)

/** The store of the first of the undone steps; undefined when there is nothing to redo. */
export const nextRedo = (stores: readonly UndoStore[]): UndoStore | undefined =>
  stores.reduce<UndoStore | undefined>((first, s) => (s.redoAt !== undefined && (first?.redoAt === undefined || s.redoAt < first.redoAt) ? s : first), undefined)

/** A history that offers only the steps `shows` accepts: the state before the step, and the one after it. */
export const onlySteps = <T>(store: UndoStore, tracked: TrackedHistory<T> | undefined, shows: (before: T, after: T) => boolean): UndoStore => {
  if (!tracked) return store
  const { past, present, future } = tracked.history
  const before = past.at(-1)
  const after = future[0]
  return {
    ...store,
    undoAt: before !== undefined && shows(before, present) ? store.undoAt : undefined,
    redoAt: after !== undefined && shows(present, after) ? store.redoAt : undefined,
  }
}

/** `<input>` types that do not support native text undo and therefore must NOT block global Ctrl+Z / Ctrl+Y. */
const NON_TEXT_INPUT_TYPES = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image'])

/**
 * Whether `target` is inside a native text-editing control (where Ctrl+Z / Ctrl+Y should stay the field's own undo).
 * Sliders (`type="range"`), switches (`type="checkbox"`), radios and buttons return `false`.
 */
export const isTextInputTarget = (target: EventTarget | null): boolean => {
  if (!target || typeof target !== 'object') return false
  const el = target as { closest?: (selector: string) => Element | null; isContentEditable?: boolean }
  if (el.isContentEditable) return true
  const editable = el.closest?.('input, textarea, [contenteditable="true"]')
  if (!editable) return false
  if (editable.tagName.toUpperCase() !== 'INPUT') return true
  const type = (editable.getAttribute('type') ?? 'text').toLowerCase()
  return !NON_TEXT_INPUT_TYPES.has(type)
}

/** Whether a key is typed into a text field, one in a shadow root too (the event's target is only its host then). */
export const isTyping = (event: Pick<KeyboardEvent, 'composedPath' | 'target'>): boolean => isTextInputTarget(event.composedPath()[0] ?? event.target)
