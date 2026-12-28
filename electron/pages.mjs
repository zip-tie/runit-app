import { ipcMain, session, shell } from 'electron'

/*
 * The pages of the web the app shows in its own tabs (src/app/pages/): a datasheet, a repository. Each is a <webview>, a page of its
 * own process with a session of its own, so it reaches neither the app's storage nor its bridge, and is given no device and no
 * permission.
 */

const SESSION = 'persist:pages'

export const isWebAddress = (url) => typeof url === 'string' && /^https?:\/\//i.test(url)

/** The headers of an answer with which a PDF is shown and not saved, as some makers' servers ask; undefined: they are as they should be. */
export const shownHeaders = (headers) => {
  const nameOf = (wanted) => Object.keys(headers).find((name) => name.toLowerCase() === wanted)
  const disposition = nameOf('content-disposition')
  const type = nameOf('content-type')
  if (!disposition || !type || !/^application\/pdf\b/i.test(headers[type][0] ?? '')) return undefined
  const { [disposition]: _, ...rest } = headers
  return rest
}

/** Lets `window` hold pages. `send(channel, ...)` tells its page; what a page opens in a window of its own becomes a tab. */
export const hostPages = (window, send) => {
  const pages = session.fromPartition(SESSION)
  // Some sites turn away a browser they do not know: the pages are shown by the Chromium this one is.
  pages.setUserAgent(pages.getUserAgent().replace(/ (?:runit-app|runIT|Electron)\/\S+/g, ''))
  pages.setPermissionRequestHandler((_page, _permission, answer) => answer(false))
  pages.setPermissionCheckHandler(() => false)
  pages.setDevicePermissionHandler(() => false)
  pages.webRequest.onHeadersReceived({ urls: ['<all_urls>'], types: ['mainFrame'] }, ({ responseHeaders }, answer) => {
    const shown = responseHeaders && shownHeaders(responseHeaders)
    answer(shown ? { responseHeaders: shown } : {})
  })

  window.webContents.on('will-attach-webview', (event, preferences, params) => {
    if (!isWebAddress(params.src)) return event.preventDefault()
    delete preferences.preload
    Object.assign(preferences, { partition: SESSION, nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, plugins: true, disablePopups: false })
    params.partition = SESSION
  })
  window.webContents.on('did-attach-webview', (_event, page) => {
    page.setWindowOpenHandler(({ url }) => {
      if (isWebAddress(url)) send('pages:open', url)
      return { action: 'deny' }
    })
    page.on('will-navigate', (event) => { if (!isWebAddress(event.url)) event.preventDefault() })
    // Ctrl+W closes the tab: left to the window's menu it would close the app.
    page.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || !(input.control || input.meta) || input.key.toLowerCase() !== 'w') return
      event.preventDefault()
      send('pages:close')
    })
  })

  const outside = (event, url) => { if (event.sender === window.webContents && isWebAddress(url)) void shell.openExternal(url) }
  ipcMain.on('pages:outside', outside)
  window.on('closed', () => ipcMain.removeListener('pages:outside', outside))
}
