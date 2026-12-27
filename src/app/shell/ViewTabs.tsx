import { resolveIcon } from '@ui/framework'
import workspaceSpec from '../ui-specs/workspace.json'

/** The screens, as tabs along the top of the left panel (the Console's on the right), loaded from `ui-specs/workspace.json`. */
export type ViewName = 'Project' | 'Devices' | 'Library' | 'Code' | 'Screens' | 'Remote' | 'Console'
const VIEWS = workspaceSpec.views.map((v) => ({
  name: v.name as ViewName,
  icon: resolveIcon(v.icon),
  title: v.title,
}))

/** The left panel's tabs. The Console is not among them: its tab is on the right of the frame (`ViewButton`), with its red dot. */
const LEFT_VIEWS = VIEWS.filter((v) => v.name !== 'Console')

/** One screen's tab. `unread`: the console's unread errors, a red dot that blinks in the icon's corner. */
export function ViewButton({ name, selected, unread = 0, onSelect }: { name: ViewName; selected: boolean; unread?: number; onSelect: () => void }) {
  const { icon: Icon, title } = VIEWS.find((v) => v.name === name)!
  return (
    <button // ui-raw: a tab of the shell's view menu, which styles its own
      type="button" className={`view-tab ${selected ? 'selected' : ''}`.trim()} role="tab" aria-selected={selected} title={unread ? `${title}: ${unread} errors not read` : title} aria-label={title} onClick={onSelect}>
      <Icon aria-hidden="true" />
      {unread ? <span className="view-mark" aria-hidden="true" /> : null}
    </button>
  )
}

/** The views the left panel's tabs offer: the board profile mode has no program, so no Library, Code, Screens or Remote. */
export const leftViews = (profile: boolean) => LEFT_VIEWS.filter(({ name }) => !profile || !['Library', 'Code', 'Screens', 'Remote'].includes(name))

export function ViewTabs({ view, onView, profile }: { view: ViewName; onView: (view: ViewName) => void; profile: boolean }) {
  return (
    <div className="view-menu" role="tablist" aria-label="Current view">
      {leftViews(profile).map(({ name }) => <ViewButton key={name} name={name} selected={view === name} onSelect={() => onView(name)} />)}
    </div>
  )
}
