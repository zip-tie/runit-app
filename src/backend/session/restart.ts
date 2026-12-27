import type { RunitLink } from './link'
import { whenLink } from './parts'
import { Services } from './services'

const RESTART_MS = 90_000 // the start, and finding the board again over BLE

/** Restarts the board and resolves once the link is up with the board started anew; `lost`: what to say when it does not come back. */
export const restartBoard = async (link: RunitLink, lost = 'The board did not come back after its restart. Switch it off and on.'): Promise<void> => {
  const boot = link.session?.bootId
  await new Services(link).call('SYS', 'RESTART')
  await whenLink(link, () => link.session !== undefined && link.session.bootId !== boot, RESTART_MS, lost)
}
