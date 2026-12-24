import { useState } from 'react'
import type { ReactNode } from 'react'
import { Cpu, Download, FilePlus2, FileUp, FolderOpen, Trash2, X } from 'lucide-react'
import { ActionRow, Button, DisclosureSection, EditableField, FormGrid, FormRow, PageShell, ScreenNote, Switch, TreeSlab } from '@ui/components'
import { JsonLayoutRenderer } from '@ui/framework'
import type { LayoutNode } from '@ui/framework'
import workspaceSpec from '../ui-specs/workspace.json'
import { holdsPasswords, partCounts } from './projectFile'
import { projectBytes } from './projectStore'
import type { BoardProject } from './useProject'

const sizeLabel = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} kB`)
const changedLabel = (at: number): string => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** The open project's size as stored, and what this board's part of it holds. */
function Details({ project }: { project: BoardProject }) {
  const counts = partCounts(project.project)
  return (
    <FormGrid>
      <FormRow label="Project size"><span>{sizeLabel(projectBytes(project.whole.text))}</span></FormRow>
      <FormRow label="Variables"><span>{counts.variables}</span></FormRow>
      <FormRow label="Blocks"><span>{counts.blocks}</span></FormRow>
      <FormRow label="Devices"><span>{counts.devices}</span></FormRow>
      <FormRow label="Actions"><span>{counts.actions}</span></FormRow>
    </FormGrid>
  )
}

/**
 * The Project screen: the open project (its name, its boards, Export, the details of this board's part) and the
 * projects the app keeps (projectStore.ts): a click opens one, New makes one, Import adds one from a file. Deleting
 * asks for a second click without shifting row layout. The page is the same in the view of every board (`onOpenBoard`
 * shows the one clicked) but for what is this board's own. `notice`: what the page shows first (the board holds another
 * profile than the project's).
 */
export function ProjectScreen({ project, notice, onOpenBoard }: { project: BoardProject; notice?: ReactNode; onOpenBoard: (id: number) => void }) {
  const { whole } = project
  const { boards } = whole.project
  const [deleting, setDeleting] = useState<string>()
  const projects = [...whole.projects].sort((a, b) => b.changed - a.changed)
  return (
    <PageShell>
      <JsonLayoutRenderer
        nodes={workspaceSpec.screens.project as unknown as readonly LayoutNode[]}
        slots={{
          notice: () => notice ?? null,
          'project-actions': () => <Button size="sm" onClick={whole.exportFile}><Download aria-hidden="true" />Export</Button>,
          'project-body': () => (
            <>
              {holdsPasswords(whole.project) && <ScreenNote>Export writes the Wi-Fi and MQTT passwords into the file as plain text: whoever gets the file can read them.</ScreenNote>}
              <FormRow label="Name">
                <EditableField value={whole.project.name} maxLength={64} aria-label="Project name" onChange={(value) => whole.rename(value)} />
              </FormRow>
              <FormRow label="Boards" note="Each board has its own part of the project: its program, devices and settings.">
                <div className="project-list">
                  {boards.map((b) => (
                    <TreeSlab key={b.id} icon={<Cpu aria-hidden="true" />} label={b.name} selected={b.id === project.project.id} title={b.id === project.project.id ? 'The board shown' : `Show ${b.name}'s view`}
                      badges={<span className="project-changed">ID {b.id}</span>} onClick={() => onOpenBoard(b.id)} />
                  ))}
                </div>
              </FormRow>
              <FormRow label="Run at boot" note={`Start the program of ${project.project.name} automatically when that board powers on (saved by Write).`}>
                <Switch label={project.project.autorun !== false ? 'On' : 'Off'} checked={project.project.autorun !== false}
                  onChange={(checked) => project.edit((p) => ({ ...p, autorun: checked }))} />
              </FormRow>
              <DisclosureSection label={`Details of ${project.project.name}`}>
                <Details project={project} />
              </DisclosureSection>
            </>
          ),
          'projects-actions': () => (
            <ActionRow inline>
              <Button size="sm" onClick={whole.newProject}><FilePlus2 aria-hidden="true" />New</Button>
              <Button size="sm" onClick={whole.importFile}><FileUp aria-hidden="true" />Import…</Button>
            </ActionRow>
          ),
          'projects-list': () => (
            <div className="project-list">
              {projects.map((entry) => {
                const open = entry.id === whole.current
                return (
                  <TreeSlab key={entry.id} icon={<FolderOpen aria-hidden="true" />} label={entry.name} selected={open}
                    title={open ? 'Current project' : `Open ${entry.name}`} badges={<span className="project-changed">{changedLabel(entry.changed)}</span>}
                    onClick={() => { setDeleting(undefined); whole.switchTo(entry.id) }}
                    actions={deleting === entry.id
                      ? (
                        <ActionRow inline>
                          <Button size="sm" variant="danger" onClick={(e) => { e.stopPropagation(); setDeleting(undefined); whole.remove(entry.id) }}>Delete</Button>
                          <Button size="icon-sm" aria-label="Cancel delete" onClick={(e) => { e.stopPropagation(); setDeleting(undefined) }}><X aria-hidden="true" /></Button>
                        </ActionRow>
                      )
                      : <Button size="icon-sm" aria-label={`Delete ${entry.name}`} onClick={(e) => { e.stopPropagation(); setDeleting(entry.id) }}><Trash2 aria-hidden="true" /></Button>} />
                )
              })}
            </div>
          ),
        }}
      />
    </PageShell>
  )
}
