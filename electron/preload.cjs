// The page's side of the board chooser (main.mjs): `window.runitDesktop`, read by src/app/desktop.ts. A sandboxed preload is CommonJS.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('runitDesktop', {
  want: (id) => ipcRenderer.send('ble:want', id ?? null),
  select: (id) => ipcRenderer.send('ble:select', id ?? ''),
  gesture: () => ipcRenderer.invoke('ble:gesture'),
  getZoom: () => ipcRenderer.invoke('zoom:get'),
  setZoom: (factor) => ipcRenderer.send('zoom:set', factor),
  onZoom: (handler) => {
    const listener = (_event, factor) => handler(factor)
    ipcRenderer.on('zoom:changed', listener)
    return () => ipcRenderer.removeListener('zoom:changed', listener)
  },
  onLeaving: (handler) => {
    const listener = () => Promise.resolve(handler()).finally(() => ipcRenderer.send('app:left'))
    ipcRenderer.on('app:leaving', listener)
    return () => ipcRenderer.removeListener('app:leaving', listener)
  },
  onDevices: (handler) => {
    const listener = (_event, devices) => handler(devices)
    ipcRenderer.on('ble:devices', listener)
    return () => ipcRenderer.removeListener('ble:devices', listener)
  },
  mqtt: {
    connect: (host, port) => ipcRenderer.invoke('mqtt:connect', host, port),
    write: (id, data) => ipcRenderer.invoke('mqtt:write', id, data),
    close: (id) => ipcRenderer.send('mqtt:close', id),
    onData: (handler) => {
      const listener = (_event, id, data) => handler(id, data)
      ipcRenderer.on('mqtt:data', listener)
      return () => ipcRenderer.removeListener('mqtt:data', listener)
    },
    onClosed: (handler) => {
      const listener = (_event, id) => handler(id)
      ipcRenderer.on('mqtt:closed', listener)
      return () => ipcRenderer.removeListener('mqtt:closed', listener)
    },
    onError: (handler) => {
      const listener = (_event, id, message) => handler(id, message)
      ipcRenderer.on('mqtt:error', listener)
      return () => ipcRenderer.removeListener('mqtt:error', listener)
    },
  },
  sim: {
    start: (chip) => ipcRenderer.invoke('sim:start', chip),
    stop: () => ipcRenderer.invoke('sim:stop'),
    write: (line, data) => ipcRenderer.invoke('sim:write', line, data),
    onData: (handler) => {
      const listener = (_event, line, data) => handler(line, data)
      ipcRenderer.on('sim:data', listener)
      return () => ipcRenderer.removeListener('sim:data', listener)
    },
    onClosed: (handler) => {
      const listener = (_event, reason) => handler(reason)
      ipcRenderer.on('sim:closed', listener)
      return () => ipcRenderer.removeListener('sim:closed', listener)
    },
  },
  descriptors: {
    load: () => ipcRenderer.invoke('descriptors:load'),
  },
  remoteWidgets: {
    load: () => ipcRenderer.invoke('remote-widgets:load'),
  },
  rest: {
    start: (port) => ipcRenderer.invoke('rest:start', port),
    stop: () => ipcRenderer.send('rest:stop'),
    changed: (values) => ipcRenderer.send('rest:changed', values),
    onAsk: (handler) => {
      const listener = (_event, id, op, args) => Promise.resolve(handler(op, args))
        .catch((failure) => ({ ok: false, status: 500, error: String(failure?.message ?? failure) }))
        .then((reply) => ipcRenderer.send('rest:answer', id, reply))
      ipcRenderer.on('rest:ask', listener)
      return () => ipcRenderer.removeListener('rest:ask', listener)
    },
  },
  pages: {
    outside: (url) => ipcRenderer.send('pages:outside', url),
    onOpen: (handler) => {
      const listener = (_event, url) => handler(url)
      ipcRenderer.on('pages:open', listener)
      return () => ipcRenderer.removeListener('pages:open', listener)
    },
    onClose: (handler) => {
      const listener = () => handler()
      ipcRenderer.on('pages:close', listener)
      return () => ipcRenderer.removeListener('pages:close', listener)
    },
  },
  window: {
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    onMaximized: (handler) => {
      const listener = (_event, maximized) => handler(maximized)
      ipcRenderer.on('window:maximized', listener)
      return () => ipcRenderer.removeListener('window:maximized', listener)
    },
  },
  serial: {
    select: (portId) => ipcRenderer.send('serial:select', portId ?? ''),
    onPorts: (handler) => {
      const listener = (_event, ports) => handler(ports)
      ipcRenderer.on('serial:ports', listener)
      return () => ipcRenderer.removeListener('serial:ports', listener)
    },
  },
})
