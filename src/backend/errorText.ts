/** Any caught failure as one line for the user; Electron puts the name of the call before the text of its main process: left out. */
export const errorText = (failure: unknown): string =>
  (failure instanceof Error ? failure.message : String(failure)).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')
