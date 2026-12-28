import { resolveIcon } from '@ui/framework'
import { useHold } from '@ui/hooks/useHold'
import { useAppKeys } from './keys'
import workspaceSpec from '../ui-specs/workspace.json'

/** The screens, as tabs along the top of the left panel (the Console's and the Remote's on the right), loaded from `ui-specs/workspace.json`. */
export type ViewName = 'Project' | 'Devices' | 'Library' | 'Code' | 'Screens' | 'Remote' | 'Docs' | 'Console'
export const VIEW_NAMES: readonly ViewName[] = ['Project', 'Devices', 'Library', 'Code', 'Screens', 'Remote', 'Docs', 'Console']
const VIEWS = workspaceSpec.views.map((v) => ({
  name: v.name as ViewName,
  icon: resolveIcon(v.icon),
  title: v.title,
}))

export const RIGHT_VIEWS: readonly ViewName[] = ['Remote', 'Console']
/** The left panel's tabs. The Console and the Remote have theirs on the right of the frame (`ViewButton`). */
const LEFT_VIEWS = VIEWS.filter((v) => !RIGHT_VIEWS.includes(v.name))

/** A view's name and icon, for its tab in the window's bar. */
export const viewLook = (name: ViewName) => VIEWS.find((v) => v.name === name)!

export const errorsNotRead = (count: number): string => (count === 1 ? '1 error not read' : `${count} errors not read`)

/**
 * One screen's tab. `unread`: the console's unread errors, a red dot that blinks in the icon's corner. `onOpenTab`: a right click or a
 * long press, which opens the view in a tab of its own.
 */
export function ViewButton({ name, selected, unread = 0, onSelect, onOpenTab }: { name: ViewName; selected: boolean; unread?: number; onSelect: () => void; onOpenTab?: (() => void) | undefined }) {
  const { icon: Icon, title } = viewLook(name)
  const hold = useHold(onOpenTab)
  const notes = [...useAppKeys()[name].filter(Boolean), ...(onOpenTab ? ['right click: in a tab of its own'] : [])].join('; ')
  const tip = unread ? `${title}: ${errorsNotRead(unread)}` : title
  return (
    <button // ui-raw: a tab of the shell's view menu, which styles its own
      type="button" className={`view-tab ${selected ? 'selected' : ''}`.trim()} role="tab" aria-selected={selected} title={notes ? `${tip} (${notes})` : tip} aria-label={title} onClick={onSelect} {...hold}>
      <Icon aria-hidden="true" />
      {unread ? <span className="view-mark" aria-hidden="true" /> : null}
    </button>
  )
}

/** The views the left panel's tabs offer: the board profile mode has no program, so no Library, Code or Screens. */
export const leftViews = (profile: boolean) => LEFT_VIEWS.filter(({ name }) => !profile || !['Library', 'Code', 'Screens'].includes(name))

export function ViewTabs({ view, onView, onOpenTab, profile }: { view: ViewName; onView: (view: ViewName) => void; onOpenTab?: ((view: ViewName) => void) | undefined; profile: boolean }) {
  return (
    <div className="view-menu" role="tablist" aria-label="Current view">
      {leftViews(profile).map(({ name }) => <ViewButton key={name} name={name} selected={view === name} onSelect={() => onView(name)} onOpenTab={onOpenTab && (() => onOpenTab(name))} />)}
    </div>
  )
}
