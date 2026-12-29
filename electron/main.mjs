import { app, BrowserWindow, ipcMain, screen, session } from 'electron'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { hostPages } from './pages.mjs'
import { createRestApi } from './restApi.mjs'
import { createSimBoard } from './simBoard.mjs'
import { minimumSize } from './windowSize.mjs'

/*
 * The desktop app: the same page as in the browser, in Electron's Chromium. What it adds is the board chooser. Electron has no
 * chooser of its own: `navigator.bluetooth.requestDevice()` fires `select-bluetooth-device` here, again with every new scan
 * result, until it is answered. The page decides: it names the board it wants (`ble:want`, picked as soon as the scan sees it)
 * or shows the scan as a list and answers with the user's choice (`ble:select`, '' cancels). `ble:gesture` lets the page call
 * `requestDevice()` with no click (a reconnect when the app starts): the call needs a user gesture, and `executeJavaScript`
 * with `userGesture` gives one.
 */

const at = (path) => fileURLToPath(new URL(path, import.meta.url))

// The link to the board runs on timers (the dead-man's heartbeat, reconnecting, command timeouts): a window in the background
// or behind another one must not have them slowed down, as Chromium does by default (to once a second, then once a minute).
app.commandLine.appendSwitch('disable-background-timer-throttling')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
// Allow Web Bluetooth's watchAdvertisements() and getDevices() so reconnecting after a board reset works cleanly.
app.commandLine.appendSwitch('enable-experimental-web-platform-features')

const START_ZOOM = 1.3
/** How long the page has to answer a REST request, ms: to load and run a program takes longer. */
const REST_ANSWER_MS = 10_000
const REST_RUN_MS = 60_000
/** The window's least size at this zoom: below it the page's toolbars are cut. */
const leastSize = (zoom, display = screen.getPrimaryDisplay()) => {
  const { width, height } = minimumSize(zoom, display.workAreaSize)
  return { minWidth: width, minHeight: height }
}

const createWindow = () => {
  const window = new BrowserWindow({
    width: 1400,
    height: 900,
    ...leastSize(START_ZOOM),
    backgroundColor: '#1f1f1f',
    icon: at('./icon.png'),
    autoHideMenuBar: true,
    // No title bar: the page has one that comes when the pointer is at the top edge (src/ui/layout/WindowBar.tsx).
    titleBarStyle: 'hidden',
    webPreferences: { webviewTag: true, preload: at('./preload.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false, zoomFactor: START_ZOOM },
  })

  // Ctrl + / Ctrl = zoom in, Ctrl - out, Ctrl 0 back to the start scale (the default menu's zoom needs Shift for the plus).
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return
    const zoom = window.webContents.getZoomFactor()
    let next = null
    if (input.key === '+' || input.key === '=') next = zoom + 0.1
    else if (input.key === '-' || input.key === '_') next = zoom - 0.1
    else if (input.key === '0') next = START_ZOOM
    if (next === null) return
    event.preventDefault()
    setZoom(next)
  })
  // The page's settings tab shows the scale and sets it too (`zoom:get`, `zoom:set`); a change made here is sent to it (`zoom:changed`).
  const setZoom = (factor) => {
    if (typeof factor !== 'number' || !Number.isFinite(factor)) return
    const next = Math.min(3, Math.max(0.5, Math.round(factor * 100) / 100))
    window.webContents.setZoomFactor(next)
    const { minWidth, minHeight } = leastSize(next, screen.getDisplayMatching(window.getBounds()))
    window.setMinimumSize(minWidth, minHeight)
    window.webContents.send('zoom:changed', next)
  }

  let wanted = null // the board to pick as soon as the scan sees it: its address (the id the scan reports), upper case
  let answer = null // the pending `select-bluetooth-device` callback
  let serialAnswer = null // the pending `select-serial-port` callback

  // Allow Web Serial in the desktop app (used by First flash to flash firmware over USB).
  window.webContents.session.setPermissionCheckHandler((_wc, permission) => (permission === 'serial' ? true : true))
  window.webContents.session.setDevicePermissionHandler((details) => details.deviceType === 'serial')
  window.webContents.session.on('select-serial-port', (event, portList, _webContents, callback) => {
    event.preventDefault()
    if (serialAnswer) {
      const prev = serialAnswer
      serialAnswer = null
      prev('')
    }
    serialAnswer = callback
    const ports = portList.map((p) => ({
      portId: p.portId,
      portName: p.portName || p.portId,
      displayName: p.displayName || p.portName || p.portId,
      ...(p.vendorId ? { vendorId: p.vendorId } : {}),
      ...(p.productId ? { productId: p.productId } : {}),
    }))
    if (!window.isDestroyed()) window.webContents.send('serial:ports', ports)
  })

  window.webContents.on('select-bluetooth-device', (event, devices, callback) => {
    event.preventDefault()
    answer = callback
    const found = wanted && devices.find((device) => device.deviceId.toUpperCase() === wanted)
    if (found) {
      answer = null
      callback(found.deviceId)
      return
    }
    if (!wanted) window.webContents.send('ble:devices', devices.map((device) => ({ id: device.deviceId, name: device.deviceName })))
  })

  const own = (event) => event.sender === window.webContents
  ipcMain.on('ble:want', (event, id) => { if (own(event)) wanted = typeof id === 'string' && id ? id.toUpperCase() : null })
  ipcMain.on('ble:select', (event, id) => {
    if (!own(event) || !answer) return
    const callback = answer
    answer = null
    callback(typeof id === 'string' ? id : '')
  })
  ipcMain.on('serial:select', (event, portId) => {
    if (!own(event) || !serialAnswer) return
    const callback = serialAnswer
    serialAnswer = null
    callback(typeof portId === 'string' ? portId : '')
  })
  ipcMain.handle('zoom:get', (event) => (own(event) ? window.webContents.getZoomFactor() : 1))
  ipcMain.on('zoom:set', (event, factor) => { if (own(event)) setZoom(factor) })
  ipcMain.handle('ble:gesture', async (event) => {
    if (own(event)) await window.webContents.executeJavaScript('globalThis.__runitGesture?.()', true)
  })
  // The buttons of the page's window bar.
  ipcMain.handle('window:is-maximized', (event) => own(event) && window.isMaximized())
  ipcMain.on('window:minimize', (event) => { if (own(event)) window.minimize() })
  ipcMain.on('window:maximize', (event) => { if (own(event)) window.isMaximized() ? window.unmaximize() : window.maximize() })
  ipcMain.on('window:close', (event) => { if (own(event)) window.close() })
  window.on('maximize', () => sendToWindow('window:maximized', true))
  window.on('unmaximize', () => sendToWindow('window:maximized', false))
  // Raw TCP socket bridge for MQTT brokers (browsers only have WebSocket; the desktop app talks directly to port 1883).
  const mqttSockets = new Map()
  let nextMqttId = 1
  const sendToWindow = (channel, ...args) => { if (!window.isDestroyed()) window.webContents.send(channel, ...args) }
  ipcMain.handle('mqtt:connect', (event, host, port) => {
    if (!own(event)) return Promise.reject(new Error('Invalid sender'))
    if (typeof host !== 'string' || !host.trim()) return Promise.reject(new Error('Broker host is required'))
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return Promise.reject(new Error('Broker port must be 1..65535'))
    return new Promise((resolve, reject) => {
      const id = nextMqttId++
      let settled = false
      const socket = net.createConnection({ host: host.trim(), port })
      socket.setNoDelay(true)
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        socket.destroy()
        reject(new Error(`Timed out connecting to ${host.trim()}:${port}`))
      }, 10_000)
      socket.once('connect', () => {
        clearTimeout(timer)
        if (settled || window.isDestroyed()) {
          socket.destroy()
          if (!settled) {
            settled = true
            reject(new Error('Window closed'))
          }
          return
        }
        settled = true
        mqttSockets.set(id, socket)
        socket.on('data', (chunk) => sendToWindow('mqtt:data', id, new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)))
        socket.on('error', (err) => sendToWindow('mqtt:error', id, err.message))
        socket.on('close', () => {
          mqttSockets.delete(id)
          sendToWindow('mqtt:closed', id)
        })
        resolve(id)
      })
      socket.once('error', (err) => {
        clearTimeout(timer)
        if (!settled) {
          settled = true
          reject(err)
        }
      })
    })
  })
  ipcMain.handle('mqtt:write', (event, id, data) => {
    if (!own(event)) return Promise.reject(new Error('Invalid sender'))
    const socket = mqttSockets.get(id)
    if (!socket || socket.destroyed) return Promise.reject(new Error('MQTT socket is closed'))
    return new Promise((resolve, reject) => {
      socket.write(Buffer.from(data), (err) => (err ? reject(err) : resolve()))
    })
  })
  ipcMain.on('mqtt:close', (event, id) => {
    if (!own(event)) return
    const socket = mqttSockets.get(id)
    if (!socket) return
    mqttSockets.delete(id)
    socket.destroy()
  })
  // The simulated board (simBoard.mjs), from the build beside this repository: it is not packed into the installed app.
  const simBoard = createSimBoard({
    buildDir: (chip) => process.env.RUNIT_SIM_DIR ?? at(`../../runit-esp/build_qemu_${chip}`),
    flashFile: (chip) => path.join(app.getPath('userData'), 'simulated-board', `${chip}.bin`),
    onData: (line, bytes) => sendToWindow('sim:data', line, bytes),
    onClosed: (reason) => sendToWindow('sim:closed', reason),
  })
  ipcMain.handle('sim:start', (event, chip) => {
    if (!own(event)) throw new Error('Invalid sender')
    if (chip !== undefined && !/^esp32\w*$/.test(chip)) throw new Error('Invalid chip')
    return simBoard.start(chip)
  })
  ipcMain.handle('sim:stop', (event) => (own(event) ? simBoard.stop() : Promise.reject(new Error('Invalid sender'))))
  ipcMain.handle('sim:write', (event, line, data) => (own(event) ? simBoard.write(line, data) : Promise.reject(new Error('Invalid sender'))))
  process.once('exit', simBoard.kill)
  // Optional external descriptor bundle (`RUNIT_DESCRIPTORS_DIR` or `<app>/descriptors/bundle.json`), so JSON descriptors
  // can be updated without rebuilding the desktop app.
  const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined)
  const readFolder = (dir, prefix) => {
    if (!fs.existsSync(dir)) return undefined
    return fs.readdirSync(dir)
      .filter((name) => name.startsWith(prefix) && name.endsWith('.json'))
      .sort()
      .map((name) => ({ source: `external/${path.basename(dir)}/${name}`, json: JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) }))
  }
  const loadExternalDescriptors = () => {
    const candidates = [
      process.env.RUNIT_DESCRIPTORS_DIR,
      path.join(path.dirname(app.getPath('exe')), 'descriptors'),
      path.join(app.getPath('userData'), 'descriptors'),
    ].filter(Boolean)
    const dir = candidates.find((d) => fs.existsSync(path.join(d, 'bundle.json')))
    if (!dir) return null
    const common = path.join(dir, 'common')
    const boards = {}
    if (fs.existsSync(common)) {
      for (const name of fs.readdirSync(common).filter((n) => n.startsWith('board') && n.endsWith('.json')).sort()) {
        boards[name] = JSON.parse(fs.readFileSync(path.join(common, name), 'utf8'))
      }
    }
    return {
      source: dir,
      enums: readJson(path.join(common, 'enums.json')),
      limits: readJson(path.join(common, 'limits.json')),
      firmware: readJson(path.join(common, 'firmware.json')),
      errors: readJson(path.join(common, 'errors.json')),
      services: readFolder(path.join(dir, 'services'), 'contract_'),
      contracts: readFolder(path.join(dir, 'contracts'), 'contract_'),
      devices: readFolder(path.join(dir, 'devices'), 'device_'),
      providers: readFolder(path.join(dir, 'providers'), 'provider_'),
      blocks: readFolder(path.join(dir, 'blocks'), 'block_'),
      simulation: readFolder(path.join(dir, 'simulation'), 'sim_'),
      ...(Object.keys(boards).length > 0 ? { boards } : {}),
    }
  }
  ipcMain.handle('descriptors:load', (event) => (own(event) ? loadExternalDescriptors() : null))
  // The user's own widgets of the Remote view; a file that is not JSON goes to the page as none, which says so (widgetLibrary.ts).
  const loadRemoteWidgets = () => {
    const dir = path.join(app.getPath('userData'), 'remote-widgets')
    if (!fs.existsSync(dir)) return []
    return fs.readdirSync(dir).filter((name) => name.startsWith('widget_') && name.endsWith('.json')).sort().map((name) => {
      try {
        return { source: name, json: JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) }
      } catch {
        return { source: name, json: null }
      }
    })
  }
  ipcMain.handle('remote-widgets:load', (event) => (own(event) ? loadRemoteWidgets() : []))

  // The REST API (restApi.mjs): the page turns it on, and answers what it is asked; one that does not is not waited for.
  const restAsked = new Map()
  let nextAsk = 1
  const askPage = (op, args) => new Promise((resolve) => {
    const id = nextAsk++
    const answered = (reply) => {
      clearTimeout(timer)
      restAsked.delete(id)
      resolve(reply)
    }
    const timer = setTimeout(() => answered({ ok: false, status: 504, error: 'The app did not answer in time.' }), op === 'run' ? REST_RUN_MS : REST_ANSWER_MS)
    restAsked.set(id, answered)
    sendToWindow('rest:ask', id, op, args)
  })
  const restApi = createRestApi(askPage)
  ipcMain.handle('rest:start', (event, port) => {
    if (!own(event)) return Promise.reject(new Error('Invalid sender'))
    if (!Number.isInteger(port) || port < 1 || port > 65535) return Promise.reject(new Error('The port must be 1..65535'))
    return restApi.start(port)
  })
  ipcMain.on('rest:stop', (event) => { if (own(event)) restApi.stop() })
  ipcMain.on('rest:changed', (event, values) => { if (own(event)) restApi.changed(values) })
  ipcMain.on('rest:answer', (event, id, reply) => { if (own(event)) restAsked.get(id)?.(reply) })

  // Closing the window lets the page say goodbye to the board first (SYS BYE, then the link dropped: the board drops it
  // too and advertises at once); a page that does not answer in time is closed anyway.
  let leaving = false
  window.on('close', (event) => {
    if (leaving) return
    leaving = true
    event.preventDefault()
    let leaveTimer
    const done = () => {
      clearTimeout(leaveTimer)
      if (!window.isDestroyed()) window.destroy()
    }
    ipcMain.once('app:left', done)
    leaveTimer = setTimeout(done, 1500)
    window.webContents.send('app:leaving')
  })
  window.on('closed', () => {
    simBoard.kill()
    process.removeListener('exit', simBoard.kill)
    for (const socket of mqttSockets.values()) socket.destroy()
    mqttSockets.clear()
    ipcMain.removeAllListeners('app:left')
    ipcMain.removeAllListeners('ble:want')
    ipcMain.removeAllListeners('ble:select')
    ipcMain.removeAllListeners('serial:select')
    if (answer) {
      const cb = answer
      answer = null
      cb('')
    }
    if (serialAnswer) {
      const cb = serialAnswer
      serialAnswer = null
      cb('')
    }
    ipcMain.removeHandler('ble:gesture')
    ipcMain.removeHandler('zoom:get')
    ipcMain.removeAllListeners('zoom:set')
    ipcMain.removeHandler('mqtt:connect')
    ipcMain.removeHandler('mqtt:write')
    ipcMain.removeAllListeners('mqtt:close')
    ipcMain.removeHandler('descriptors:load')
    ipcMain.removeHandler('remote-widgets:load')
    restApi.stop()
    ipcMain.removeHandler('rest:start')
    for (const channel of ['rest:stop', 'rest:changed', 'rest:answer']) ipcMain.removeAllListeners(channel)
    for (const channel of ['sim:start', 'sim:stop', 'sim:write', 'window:is-maximized']) ipcMain.removeHandler(channel)
    for (const channel of ['window:minimize', 'window:maximize', 'window:close']) ipcMain.removeAllListeners(channel)
  })

  // The window shows the app's own page only: the preload's bridge (the board chooser, raw TCP for MQTT) must never reach
  // another page. A link opens in a tab (pages.mjs), so every navigation away and every new window is refused.
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== window.webContents.getURL()) event.preventDefault()
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // A frame is a guide of the library, a page the app wrote itself (guideDocument.ts): its scripts take it nowhere else.
  window.webContents.on('will-frame-navigate', (event) => {
    if (!event.isMainFrame && event.url !== 'about:srcdoc') event.preventDefault()
  })

  hostPages(window, sendToWindow)

  // `npm run app` serves the page with Vite; the packaged app loads the built page.
  if (process.env.RUNIT_DEV_URL) void window.loadURL(process.env.RUNIT_DEV_URL)
  else void window.loadFile(at('../dist/index.html'))
}

// One profile folder holds the page's storage (the remembered board): a second instance on it would get storage that only lives
// in memory. So one instance per profile: a second launch brings the open window forward. The dev app (`npm run app`) has a
// profile of its own, so it runs beside the installed one.
if (process.env.RUNIT_DEV_URL) app.setPath('userData', `${app.getPath('userData')}-dev`)
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows()
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.whenReady().then(createWindow)
}
app.on('window-all-closed', () => app.quit())
// The remembered board is in the page's localStorage, which Chromium writes to disk lazily.
app.on('before-quit', () => session.defaultSession.flushStorageData())
