import { flattenVariables } from '@engine'
import type { Project } from '@engine'

/**
 * The ids the variables and blocks of the programs seen so far have or had: the project's in every state of this session, the one
 * written to the board. The board may still run such a program and sends its values under these ids (run/live.ts): a new
 * variable or block with the id of a removed one would show the values and the trail of that one, so none is given again.
 */
export class UsedIds {
  private readonly ids = new Set<string>()

  add(program: Pick<Project, 'variables' | 'blocks'> | undefined): void {
    if (!program) return
    for (const { id } of flattenVariables(program.variables)) this.ids.add(id)
    for (const { id } of program.blocks) this.ids.add(id)
  }

  /** Whether a new variable or block must not take an id: it was used, or something still names it (`mentions`, project/references.ts). */
  or(named: (id: string) => boolean): (id: string) => boolean {
    return (id) => this.ids.has(id) || named(id)
  }
}
