// Jembatan jendela mikrofon tersembunyi (Windows): terima PCM dari proses utama, laporkan keadaan.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('micOut', {
  onPcm: (fn) => ipcRenderer.on('pcm', (_e, data) => fn(data)),
  status: (s) => ipcRenderer.send('mic-out-status', s),
});
