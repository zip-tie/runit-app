import { useMemo } from 'react'
import { BLOCK_TEXT_MAX, draftForVariable, toPath } from '@engine'
import type { BlockInstance, ObjectPath, Source, TemplateOf } from '@engine'
import { TemplateEditor } from '../screens/TemplateEditor'
import type { TemplateValues } from '../screens/TemplateEditor'
import { sourceLabel, sourceType, templateOf, textSources } from './blocks'
import type { BlockContext } from './blocks'
import { HOLE } from './formulaNames'
import { VARIABLE_DRAG_TYPE } from './VariablesExplorer'

/** The text of a Text block, edited as a label's is: a value in it is an input of the block. `max`: the inputs the block can have. */
export function TextEditor({ ctx, block, max, picked, onChange }: {
  readonly ctx: Pick<BlockContext, 'catalog' | 'project'>
  readonly block: BlockInstance
  readonly max: number
  /** The variable chosen in the tree. */
  readonly picked: ObjectPath | undefined
  readonly onChange: (template: TemplateOf<Source | null>) => void
}) {
  const { catalog, project } = ctx
  const template = useMemo(() => templateOf(block), [block])
  const values = useMemo((): TemplateValues<Source | null> => ({
    sources: textSources({ catalog, project }, block.id).map((s) => ({ ...s, key: JSON.stringify(s.source) })),
    labelOf: (source) => (source ? sourceLabel({ catalog, project }, source) : HOLE),
    typeOf: (source) => (source ? sourceType({ catalog, project }, source) : undefined),
    takesDrop: (data) => data.types.includes(VARIABLE_DRAG_TYPE),
    dropped: (data) => {
      const draft = draftForVariable(project.variables, data.getData(VARIABLE_DRAG_TYPE))
      const path = draft && toPath(draft)
      return path && { kind: 'variable', path }
    },
    ...(picked ? { picked: { kind: 'variable', path: picked } } : {}),
  }), [catalog, project, block.id, picked])
  return (
    <TemplateEditor text={template.text} template={template.slots.length ? template : undefined} values={values}
      limits={{ slots: max, template: BLOCK_TEXT_MAX, text: BLOCK_TEXT_MAX, per: 'text' }}
      onCommit={(text, next) => onChange(next ?? { text, slots: [] })} />
  )
}
