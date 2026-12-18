// Bridge between the Bidally page and the desktop shell. The same object name Guava PDF uses
// (gpHost), so the Guava engine running inside Bidally finds the shell's services too.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gpHost', {
  platform: process.platform,
  isDesktop: true,
  saveFile: (bytes, filePath, suggested) => ipcRenderer.invoke('save-file', bytes, filePath, suggested),
  printToPdf: html => ipcRenderer.invoke('print-to-pdf', html).then(b => new Uint8Array(b)),
  deviceId: () => ipcRenderer.invoke('device-id'),
  deviceName: () => ipcRenderer.invoke('device-name'),
  aiFetch: (url, init) => ipcRenderer.invoke('ai-fetch', url, init),
  fetchBytes: (url, init) => ipcRenderer.invoke('fetch-bytes', url, init).then(r => r && r.bytes ? Object.assign(r, { bytes: new Uint8Array(r.bytes) }) : r),
  studioHost: port => ipcRenderer.invoke('studio-host', port),
  studioInfo: () => ipcRenderer.invoke('studio-info'),
  studioScan: port => ipcRenderer.invoke('studio-scan', port),
  studioStop: () => ipcRenderer.invoke('studio-stop'),
  oauthWindow: (url, redirect) => ipcRenderer.invoke('oauth-window', url, redirect),
  mcpInfo: () => ipcRenderer.invoke('mcp-info'),
  mcpStop: () => ipcRenderer.invoke('mcp-stop'),
});
