// Jembatan aman antara antarmuka (sandbox) dan proses utama.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const methods = ['state', 'pair', 'answerPairing', 'forget', 'wifiPair', 'wifiConnect', 'usbToWifi',
  'mirror', 'record', 'screenshot', 'listFiles', 'pushFiles', 'pullFile', 'openFolder',
  'scan', 'getSettings', 'setMuted', 'setSetting', 'screenshotToClipboard', 'copyLog', 'setTheme', 'windowAction', 'hotspot', 'pressKey', 'setConnectionMode', 'sendImageToPhone', 'health', 'connection', 'testConnection', 'listApps', 'usage', 'appIcon', 'openApp', 'closeApp', 'appAction', 'trimCaches', 'replyNotification', 'sendClipboard', 'smsList', 'smsSend', 'mediaControl', 'callAction', 'ring', 'albums', 'listGallery', 'galleryThumb', 'galleryPreview', 'saveMedia', 'openSaved', 'getEq', 'setEq', 'pickAndPush', 'showFile', 'lanAnswer', 'lanMirror', 'featureState', 'openShots', 'showCamera', 'bluetooth', 'bluetoothSet', 'cloud', 'ssh'];
const events = ['devices', 'sessions', 'code', 'notification', 'adb', 'clipboard', 'call', 'call-end', 'clip-sync', 'otp', 'eq', 'file', 'lan-code', 'lan-code-done', 'features', 'shot', 'battery-alert', 'window'];

const api = Object.fromEntries(
  methods.map((m) => [m, async (...args) => {
    const r = await ipcRenderer.invoke(m, ...args);
    if (r.error) throw new Error(r.error);
    return r.value;
  }]),
);
api.on = (name, fn) => {
  if (!events.includes(name)) return () => {};
  const listener = (_e, data) => fn(data);
  ipcRenderer.on(name, listener);
  return () => ipcRenderer.off(name, listener);
};
api.pathOf = (file) => webUtils.getPathForFile(file);

contextBridge.exposeInMainWorld('oneLink', api);
