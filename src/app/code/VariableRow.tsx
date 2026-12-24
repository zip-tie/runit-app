import { useEffect, useRef, useState } from 'react'
import { Link2 } from 'lucide-react'
import { findVariable } from '@engine'
import type { ValueVariable, Variable } from '@engine'
import { MenuOption, OptionMenu, RefPill, TypeBadge, TypeLead, leadOf } from '@ui/components'
import { useErrors } from '../console/useConsole'
import type { CodeState } from './useCode'
import { NUMBER_TYPES, TYPE_LABEL, pathOf, retype } from './variables'

/** The room the list of number types needs under its lead, px; with less the list opens over it. */
const TYPE_MENU_HEIGHT = 150

/** A number's lead: a click lists the number types, a choice changes the variable's. The list is fixed to the window: the panel clips what leaves it. */
function NumberLead({ variable, code }: { variable: ValueVariable; code: CodeState }) {
  const [menu, setMenu] = useState<{ readonly left: number; readonly top?: number; readonly bottom?: number }>()
  const root = useRef<HTMLSpanElement>(null)
  const close = () => setMenu(undefined)
  useEffect(() => {
    if (!menu) return
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close() }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('scroll', close, true)
    }
  }, [menu])
  return (
    <span ref={root} className="number-lead">
      <TypeLead kind="number" title={`${TYPE_LABEL[variable.type]}: choose the number type`} open={menu !== undefined} onOpen={(lead) => {
        const at = lead.getBoundingClientRect()
        const below = window.innerHeight - at.bottom
        setMenu(menu ? undefined : { left: at.left, ...(below < TYPE_MENU_HEIGHT ? { bottom: window.innerHeight - at.top + 4 } : { top: at.bottom + 4 }) })
      }} />
      {menu && (
        <OptionMenu className="number-type-menu" style={menu} aria-label={`Number type of ${variable.name}`} onCancel={close}>
          {NUMBER_TYPES.map((type) => (
            <MenuOption key={type} selected={type === variable.type} autoFocus={type === variable.type} onChoose={() => {
              close()
              if (type !== variable.type) code.update(variable.id, retype(variable, type))
            }}>
              {TYPE_LABEL[type]}<TypeBadge type={type} />
            </MenuOption>
          ))}
        </OptionMenu>
      )}
    </span>
  )
}

/** A variable's lead square: the kind, a number's type (a click lists the others) and a single boolean's initial value (a click flips it). */
export function VariableLead({ variable, code }: { variable: Variable; code: CodeState }) {
  if (variable.kind !== 'value') return <TypeLead kind={variable.kind} />
  if (leadOf(variable.type) === 'number') return <NumberLead variable={variable} code={code} />
  if (variable.type !== 'bool' || variable.count !== 1) return <TypeLead kind={leadOf(variable.type)} />
  const on = variable.initial === true || (Array.isArray(variable.initial) && variable.initial[0] === true)
  return <TypeLead kind="bool" value={on} onToggle={() => code.update(variable.id, { initial: !on })} />
}

/** The variables the board's unread errors are about, with how many (the program on the board read back to them: `programRefs`). */
export function useVariableErrors(): ReadonlyMap<string, number> {
  const errors = useErrors()
  const counts = new Map<string, number>()
  for (const entry of errors?.console.entries ?? []) {
    if (entry.read) continue
    const ids = new Set(entry.report.refs.map((r) => errors!.console.interpreter.target(r))
      .flatMap((t) => (typeof t === 'object' && t !== null && (t as { kind?: unknown }).kind === 'variable' ? [String((t as { variable: unknown }).variable)] : [])))
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
}

/** What a reference points at, as a pill that jumps there; dashed while unset, red when the target is gone. */
export function TargetPill({ variable, code }: { variable: Variable; code: CodeState }) {
  if (variable.kind !== 'reference') return null
  if (variable.target === null) return <RefPill compact empty icon={Link2} name="Choose…" onJump={() => code.select(variable.id)} />
  const target = findVariable(code.tree, variable.target)
  if (!target) return <RefPill compact broken name="Missing" />
  return <RefPill compact icon={Link2} name={pathOf(code.tree, target.id) ?? target.name} onJump={() => code.select(target.id)} />
}
