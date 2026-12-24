import { Cpu, Folder } from 'lucide-react'
import { PanelHeader } from '@ui/components'

/**
 * One of the two sub-cards of the card at the top of the Project view's left panel: the project itself
 * (a click opens its page, the list of projects) and its board profile (a click enters the board profile mode, on the profile's
 * page: the profile as a file). `selected`: its page is the one shown. `board`: in the view of another board of the project, its
 * name, a second line under the project's.
 */
export function SummaryCard({ kind, name, board, selected, onOpen }: { kind: 'project' | 'profile'; name: string; board?: string; selected: boolean; onOpen: () => void }) {
  const profile = kind === 'profile'
  const Icon = profile ? Cpu : Folder
  return (
    <div className={`project-summary is-${kind} ${selected ? 'is-selected' : ''}`.trim()} role="button" tabIndex={0} aria-pressed={selected}
      aria-label={`${profile ? 'Board profile' : 'Project'}: ${name}${board ? `, ${board}` : ''}`} title={`${name}${board ? ` – ${board}` : ''}
${profile ? 'The board profile: what the board is (its devices, interfaces, display, power and connections)' : 'The project and the list of projects'}`}
      onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}>
      <PanelHeader icon={<Icon aria-hidden="true" />} title={board ? <span className="project-summary-two"><span>{name}</span><small>{board}</small></span> : name} />
    </div>
  )
}
