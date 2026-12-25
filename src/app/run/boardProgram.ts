import { programRefs } from '@backend'
import type { CompileResult, Engine, Project } from '@engine'

/**
 * The program as the board has it: every way of putting it there, and all that reads what the board says of it, compiles it with
 * this, so an object's number means the same everywhere. Every block has its When done, for the live view and the debug.
 */
export const compileForBoard = (engine: Pick<Engine, 'compile'>, program: Project): CompileResult => engine.compile(program, { allEnableOuts: true })

/**
 * What the board's numbers mean (an error names an object, an accessor, a block): in the program this session `loaded` into it, else
 * in the one `written` to it, which a start of the board runs. Undefined when there is none, or it does not compile.
 */
export const boardRefs = (engine: Pick<Engine, 'compile'>, written: Project | undefined, loaded?: Project): ReturnType<typeof programRefs> | undefined => {
  const program = loaded ?? written
  if (!program) return undefined
  const result = compileForBoard(engine, program)
  return result.ok ? programRefs(program, result) : undefined
}
