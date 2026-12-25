const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  setIgnoreMouse: (ignore) => ipcRenderer.send('set-ignore-mouse', ignore),
  setFocusable: (focusable) => ipcRenderer.send('set-focusable', focusable),
  showContextMenu: () => ipcRenderer.send('show-context-menu'),
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (partial) => ipcRenderer.invoke('save-config', partial),
  aiChat: (payload) => ipcRenderer.invoke('ai-chat', payload),
  onCommand: (cb) => ipcRenderer.on('pet-command', (_e, cmd) => cb(cmd)),
  onConfigUpdated: (cb) => ipcRenderer.on('config-updated', (_e, cfg) => cb(cfg))
});
