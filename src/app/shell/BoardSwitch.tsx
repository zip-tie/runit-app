import { useEffect, useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import type { LinkState } from '@backend'
import { MenuOption, OptionMenu } from '@ui/components'
import { ToolbarButton } from './ToolbarButton'

/** A board the app can show: its id, its name, whether its link is up. */
export interface BoardChoice {
  readonly id: number
  readonly name: string
  readonly ready: boolean
}

/**
 * Which board the app shows: with two boards the button switches between them, with more it lists them. Its colour: the shown
 * board's link (on the connected board, its links with every other one). The list opens under the button, fixed to the window:
 * the collapsed column clips what leaves it.
 */
export function BoardSwitch({ choices, shown, name, connected, state, onShow }: {
  choices: readonly BoardChoice[]
  shown: number
  /** The shown board's name. */
  name: string
  /** The board the app is connected to. */
  connected?: number
  state: LinkState
  onShow: (board: number) => void
}) {
  const [boardMenu, setBoardMenu] = useState<{ readonly top: number; readonly right: number } | undefined>()
  const otherBoards = choices.filter((c) => c.id !== shown)
  const ready = connected === shown ? otherBoards.every((c) => c.ready) : state === 'connected'
  const remoteTone = ready ? 'status-ok' : state === 'reconnecting' ? 'status-lost' : 'status-warn'
  useEffect(() => {
    if (!boardMenu) return
    const close = () => setBoardMenu(undefined)
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [boardMenu])
  return (
    <span className="board-switch">
      <ToolbarButton className={remoteTone} selected={connected !== undefined && connected !== shown} label="Boards" aria-haspopup={choices.length > 2 ? 'listbox' : undefined} aria-expanded={choices.length > 2 ? !!boardMenu : undefined}
        help="Switches the app between the project's boards: each has its own view of its part of the project."
        title={choices.length > 2 ? `Showing ${name}: choose a board` : `Showing ${name}: show ${otherBoards[0]!.name}${otherBoards[0]!.ready ? ' (its link is up)' : ''}`}
        onClick={(event) => {
          if (choices.length > 2) {
            event.stopPropagation()
            const at = event.currentTarget.getBoundingClientRect()
            setBoardMenu(boardMenu ? undefined : { top: at.bottom + 4, right: window.innerWidth - at.right })
            return
          }
          onShow(otherBoards[0]!.id)
        }}>
        <ArrowLeftRight aria-hidden="true" />
      </ToolbarButton>
      {boardMenu && (
        <OptionMenu className="board-switch-menu" style={{ top: boardMenu.top, right: boardMenu.right }} aria-label="Board to show" onCancel={() => setBoardMenu(undefined)}>
          {choices.map((c) => (
            <MenuOption key={c.id} selected={c.id === shown} title={c.id === connected ? 'The connected board' : c.ready ? undefined : 'Its link is not up'} onChoose={() => { setBoardMenu(undefined); onShow(c.id) }}>
              {c.name}
            </MenuOption>
          ))}
        </OptionMenu>
      )}
    </span>
  )
}
