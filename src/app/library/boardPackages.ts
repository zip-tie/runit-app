import { CommandError, getRuntimeBundle, installImage, installPlan, listPackages } from '@backend'
import type { InstallStep, PackageFile, PackageSlot, RunitLink } from '@backend'
import { library } from './libraryStore'

/*
 * The packages a board needs for the devices it is about to get: which ones, which of them it lacks, and putting those on it. A Write,
 * the profile and a single device all go through here.
 */

/** The packages these device types come from; none for those of the firmware. */
export const packagesOf = (types: Iterable<string>): string[] => {
  const wanted = new Set(types)
  return getRuntimeBundle().packages.filter((p) => p.devices.some((d) => wanted.has(d))).map((p) => p.name)
}

/** What there is to send, looked up already: `run` only sends it. */
export interface PackageWork {
  readonly steps: readonly InstallStep[]
  /** `onProgress`: the share that is there, 0 to 1. */
  readonly run: (onProgress?: (share: number) => void) => Promise<void>
}

export interface PackageNeeds {
  /** The names of the packages. */
  readonly names: readonly string[]
  /** The board's chip (`esp32s3`). */
  readonly chip: string
  /** The packages whose build on the board stays (devices use it, or any build will do); `all`: each that is there. */
  readonly keep?: ReadonlySet<string> | 'all'
  /** Where the files are; a test gives its own. */
  readonly file?: (name: string) => Promise<PackageFile>
}

/** The places of a board; throws, in words for the user, on a firmware that takes no packages. */
export const placesOf = async (link: RunitLink): Promise<readonly PackageSlot[]> => {
  try {
    return await listPackages(link)
  } catch (error) {
    if (error instanceof CommandError && error.record) throw new Error("The board's firmware takes no packages: update it on the Project page, Firmware.")
    throw error
  }
}

/** What has to go on the board so that it has these packages; undefined when it has them. The board is only asked, nothing is sent. */
export const packageWork = async (link: RunitLink, { names, chip, keep, file = library.file }: PackageNeeds): Promise<PackageWork | undefined> => {
  if (names.length === 0) return undefined
  const [slots, files] = await Promise.all([placesOf(link), Promise.all(names.map(file))])
  const steps = installPlan(slots, files, { chip, simulated: link.simulated, ...(keep ? { keep: keep === 'all' ? new Set(names) : keep } : {}) })
  if (steps.length === 0) return undefined
  return {
    steps,
    run: async (onProgress) => {
      const total = steps.reduce((sum, { image }) => sum + image.bytes.length, 0)
      let before = 0
      for (const { slot, image } of steps) {
        await installImage(link, slot, image, { onProgress: (sent) => onProgress?.((before + sent) / total) })
        before += image.bytes.length
      }
    },
  }
}
