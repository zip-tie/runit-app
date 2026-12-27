import { restartBoard } from '@backend'
import type { RunitLink, ServiceCatalog } from '@backend'
import { sweepBoard } from '../devices/boardSync'
import type { PackageWork } from './boardPackages'

export interface ReplaceOptions {
  /** What is to be sent, looked up once nothing uses the packages. */
  readonly work: () => Promise<PackageWork | undefined>
  /** The board's profile, when its own devices use one of the packages: taken off the board for the time, and put back. */
  readonly profile?: { readonly erase: () => Promise<void>; readonly write: () => Promise<void> }
  readonly onProgress?: (share: number) => void
}

/**
 * Puts packages on a board whose devices use them: the board lets no driver go while a device is made of it. The project's devices are
 * removed and come back with the restart at the end; the board's own ones are only not there after a start without its profile. The
 * profile goes back also when the packages could not be sent; where the link is gone for good, the board gets it when it connects again.
 */
export const replacePackages = async (link: RunitLink, catalog: ServiceCatalog, { work, profile, onProgress }: ReplaceOptions): Promise<void> => {
  if (profile) {
    await profile.erase()
    await restartBoard(link)
  }
  try {
    await sweepBoard(link, catalog)
    await (await work())?.run(onProgress)
  } finally {
    if (link.state === 'connected') {
      await profile?.write()
      await restartBoard(link)
    }
  }
}
