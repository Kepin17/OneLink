// Jembatan jendela mirror mode Tanpa debug: terima paket video, kirim sentuhan.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mirror', {
  onPacket: (fn) => ipcRenderer.on('packet', (_e, p) => fn(p)),
  onStatus: (fn) => ipcRenderer.on('status', (_e, s) => fn(s)),
  input: (e) => ipcRenderer.send('lan-input', e),
});
