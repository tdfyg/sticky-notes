const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('desktop', {
  notes: {
    list: (filters) => ipcRenderer.invoke('notes:list', filters),
    get: (id) => ipcRenderer.invoke('notes:get', id),
    save: (note) => ipcRenderer.invoke('notes:save', note),
    remove: (id) => ipcRenderer.invoke('notes:delete', id),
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
})
