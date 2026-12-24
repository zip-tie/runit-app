import { FilePlus2, FolderOpen, Unplug, X } from 'lucide-react'
import { ActionRow, Button, Card, Dialog } from '@ui/components'

/*
 * The board the app connects to runs another project than the open one (its tag, boardSync.ts), and that one cannot just be opened
 * (boards.ts `projectOfTag`): this app does not have it, or the open one was changed since it was opened. Asked before anything
 * is read from the board or written to it.
 */
export function OtherProject({ name, open, known, onOpen, onKeep, onDisconnect }: {
  /** The project the board runs, and the one open in the app. */
  name: string
  open: string
  /** The app has the board's project; else the board keeps no copy of it, only its name and its board profile. */
  known: boolean
  /** Opens the board's project, or starts a new one in its place. */
  onOpen: () => void
  onKeep: () => void
  onDisconnect: () => void
}) {
  return (
    <Dialog label="The board runs another project">
      <Card
        title="The board runs another project"
        subhead={known
          ? `It was written with "${name}", and you are working on "${open}". Both are kept, whichever you choose. Nothing is read from the board or written to it until then.`
          : `It was written with "${name}", which this app does not have. The board keeps no copy of it: only its name and board profile. Nothing is read from it or written to it until you choose. If you have the project's file, disconnect and import it.`}
        actions={(
          <ActionRow inline>
            <Button size="sm" variant="primary" onClick={onOpen}
              title={known ? `Open "${name}"; the Undo steps of "${open}" end here` : `A new, empty project "${name}" with the board's profile. The board is not changed until Write.`}>
              {known ? <FolderOpen aria-hidden="true" /> : <FilePlus2 aria-hidden="true" />}{known ? `Open "${name}"` : `Start "${name}" here`}
            </Button>
            <Button size="sm" title="Stay in the open project. Write would replace what the board runs." onClick={onKeep}>
              <X aria-hidden="true" />Keep "{open}"
            </Button>
            <Button size="sm" title="Leave the board as it is" onClick={onDisconnect}>
              <Unplug aria-hidden="true" />Disconnect
            </Button>
          </ActionRow>
        )}
      />
    </Dialog>
  )
}
