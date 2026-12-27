import { errorText } from '@backend'
import { library } from './libraryStore'
import type { LibraryState } from './useLibrary'

/* A package file from the user, chosen or dropped on the view: into the app, then its page. */

export const PACKAGE_FILE = '.runitpkg'

export const takePackageFile = async (file: File, state: Pick<LibraryState, 'open'>, onError: (text: string) => void): Promise<void> => {
  try {
    const { about } = await library.add(new Uint8Array(await file.arrayBuffer()))
    state.open({ kind: 'element', id: about.devices[0]! })
  } catch (error) {
    onError(`${file.name}: ${errorText(error)}`)
  }
}

export const addPackageFile = async (state: Pick<LibraryState, 'open'>, onError: (text: string) => void): Promise<void> => {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = PACKAGE_FILE
  input.onchange = () => { const file = input.files?.[0]; if (file) void takePackageFile(file, state, onError) }
  input.click()
}
