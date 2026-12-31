const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('syncdeckDesktop', {
  isDesktop: true,
  pickDirectory: (options = {}) => ipcRenderer.invoke('syncdeck:pick-directory', options),
});
