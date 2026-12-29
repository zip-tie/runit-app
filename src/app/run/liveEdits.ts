import type { CompileResult, LoadFrame, Project } from '@engine'

/** A program on the board, and what it was compiled to. */
export interface OnBoard {
  readonly program: Project
  readonly result: CompileResult
}

export interface LiveEditSteps {
  /** Whether the edits are still to be followed: asked before each change, never in the middle of one. */
  readonly following: () => boolean
  /** The program on the board; undefined when that is not known. Another one: it was replaced meanwhile. */
  readonly board: () => OnBoard | undefined
  /** The project's program now. */
  readonly wanted: () => Project
  /** The change from one to the other; undefined when it has to be loaded. */
  readonly change: (from: OnBoard, to: Project) => { readonly result: CompileResult; readonly frames: readonly LoadFrame[] } | undefined
  readonly send: (frame: LoadFrame) => Promise<unknown>
  /** The board has this one now. */
  readonly adopt: (now: OnBoard) => void
}

/**
 * Makes the program on the board follow the edits of the project's, one change after the other: what is edited while a change is on
 * its way goes with the next one, from what the board has by then. Ends when the two are the same, or with false when the edit needs a
 * load, and with true when it is no longer to follow. Throws what the board refused, or the link's error: then it is not known what the board has.
 */
export const followEdits = async ({ following, board, wanted, change, send, adopt }: LiveEditSteps): Promise<boolean> => {
  while (following()) {
    const from = board()
    const program = wanted()
    if (!from) return false
    if (from.program === program) return true
    const to = change(from, program)
    if (!to) return false
    for (const frame of to.frames) {
      if (board() !== from) return false
      await send(frame)
    }
    if (board() !== from) return false
    adopt({ program, result: to.result })
  }
  return true
}
