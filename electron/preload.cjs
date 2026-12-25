const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('desktop', {
  notes: {
    list: (filters) => ipcRenderer.invoke('notes:list', filters),
    get: (id) => ipcRenderer.invoke('notes:get', id),
    save: (note) => ipcRenderer.invoke('notes:save', note),
    remove: (id) => ipcRenderer.invoke('notes:delete', id),
    onSaved: (callback) => {
      ipcRenderer.removeAllListeners('notes:saved')
      ipcRenderer.on('notes:saved', (_event, note) => callback(note))
    },
    onCreated: (callback) => {
      ipcRenderer.removeAllListeners('notes:created')
      ipcRenderer.on('notes:created', (_event, note) => callback(note))
    },
  },
  pin: {
    toggle: (id) => ipcRenderer.invoke('pin:toggle', id),
    onChanged: (callback) => {
      ipcRenderer.removeAllListeners('pin:changed')
      ipcRenderer.on('pin:changed', (_event, change) => callback(change))
    },
    create: () => ipcRenderer.send('pin:create'),
    showMain: () => ipcRenderer.send('main:show'),
  },
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
    close: () => ipcRenderer.send('window:close'),
    onMaximizeChange: (callback) => {
      ipcRenderer.removeAllListeners('window:maximized')
      ipcRenderer.on('window:maximized', (_event, maximized) =>
        callback(maximized),
      )
    },
  },
  update: {
    getState: () => ipcRenderer.invoke('update:get-state'),
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    dismiss: () => ipcRenderer.send('update:dismiss'),
    openRelease: () => ipcRenderer.send('update:open-release'),
    onState: (callback) => {
      ipcRenderer.removeAllListeners('update:state')
      ipcRenderer.on('update:state', (_event, state) => callback(state))
    },
  },
})
