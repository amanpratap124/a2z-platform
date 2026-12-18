// Bidally desktop shell (Electron). Opens the app in a native window and serves its files over a
// private app:// scheme (so the Guava PDF engine's WebAssembly and workers load), and gives the page a
// few things a browser cannot: native Save dialogs, proposals printed straight to PDF, AI requests sent
// from the app itself (no browser CORS limits) and a stable Device ID for computer-bound licences
// (the same ID Guava PDF uses, so one licence key works in both). Windows and macOS.
// Proprietary: A2Z Millwork Design LLC.
const { app, BrowserWindow, dialog, ipcMain, protocol, net, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const MAC = process.platform === 'darwin';
const ICON = path.join(__dirname, 'icon.png');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
let win = null;

function deviceId() {
  const { execSync } = require('child_process'), os = require('os'), crypto = require('crypto');
  let raw = '';
  try {
    if (process.platform === 'win32') raw = execSync('reg query HKLM\\SOFTWARE\\Microsoft\\Cryptography /v MachineGuid', { encoding: 'utf8', windowsHide: true }).split(/\s+/).filter(Boolean).pop();
    else if (process.platform === 'darwin') raw = (execSync('ioreg -rd1 -c IOPlatformExpertDevice', { encoding: 'utf8' }).match(/IOPlatformUUID" = "([^"]+)/) || [])[1];
    else raw = fs.readFileSync('/etc/machine-id', 'utf8').trim();
  } catch (e) { raw = ''; }
  if (!raw) raw = [os.hostname(), os.userInfo().username, os.cpus()[0] && os.cpus()[0].model, os.totalmem()].join('|');
  // the same salt as Guava PDF: a key bound to this computer works in both apps
  return crypto.createHash('sha256').update('guava-pdf|' + raw).digest('hex').slice(0, 16).toUpperCase().match(/.{4}/g).join('-');
}

// ---- GStudio (Guava Studio): hosting live sessions from this computer, so people on the office
// network or VPN can join with nothing set up. A firm's own Studio server works the same way.
let studioHost = null;
async function studioStart(port) {
  if (studioHost) return studioInfo();
  try { studioHost = await require('./studio_server.cjs').start({ port: port || 37218, data: path.join(app.getPath('userData'), 'studio'), openList: true }); }
  catch (e) { studioHost = null; return { running: false, error: e.code === 'EADDRINUSE' ? `port ${port} is in use` : String(e.message || e) }; }
  return studioInfo();
}
function studioInfo() {
  const ips = [];
  for (const list of Object.values(require('os').networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) ips.push(a.address);
  return { running: !!studioHost, port: studioHost ? studioHost.port : 0, ips, host: require('os').hostname() };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 1000, minHeight: 620, show: false, title: 'Bidally', icon: ICON, backgroundColor: '#131c06',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: true },
  });
  win.loadURL('app://bidally/index.html');
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  // links to web pages open in the person's browser; mailto: opens their email app
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (/^(https?|mailto):/i.test(url)) { e.preventDefault(); shell.openExternal(url); } });
  // closing: let the page write the open takeoff into its drawing first (a few seconds at most). The
  // engine's own "unsaved changes" question is not shown - Bidally saves everything as it goes.
  let closing = false;
  win.on('close', e => {
    if (closing) return;
    e.preventDefault(); closing = true;
    const done = () => { if (win && !win.isDestroyed()) win.destroy(); };
    const t = setTimeout(done, 5000);
    win.webContents.executeJavaScript('window.BD && BD.engine && BD.engine.session ? BD.engine.persist().then(() => true) : true').catch(() => { }).then(() => { clearTimeout(t); done(); });
  });
  win.webContents.on('will-prevent-unload', e => e.preventDefault());
  win.on('closed', () => { win = null; });
}
function appMenu() {
  if (!MAC) return null;
  return Menu.buildFromTemplate([
    { label: 'Bidally', submenu: [{ role: 'about', label: 'About Bidally' }, { type: 'separator' }, { role: 'hide', label: 'Hide Bidally' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit', label: 'Quit Bidally' }] },
    { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    protocol.handle('app', req => {
      const rel = decodeURIComponent(new URL(req.url).pathname);
      const p = path.normalize(path.join(ROOT, rel));
      if (!p.startsWith(ROOT)) return new Response('forbidden', { status: 403 });
      if (!fs.existsSync(p)) return new Response('not found', { status: 404 });
      return net.fetch(pathToFileURL(p).toString());
    });
    ipcMain.handle('device-id', () => deviceId());
    ipcMain.handle('device-name', () => { const os = require('os'); const h = (os.hostname() || '').replace(/\.local$/i, ''); return (h || process.platform) + ' (' + (MAC ? 'Mac' : process.platform === 'win32' ? 'Windows' : 'Linux') + ')'; });
    ipcMain.handle('take-pending', () => []);
    ipcMain.handle('studio-host', (e, port) => studioStart(port));
    ipcMain.handle('studio-info', () => studioInfo());
    ipcMain.handle('studio-scan', (e, port) => require('./studio_server.cjs').scan({ port: +port || 37218 }));
    ipcMain.handle('studio-stop', async () => { if (studioHost) { await studioHost.close(); studioHost = null; } return studioInfo(); });
    ipcMain.handle('mcp-info', () => ({ running: false, port: 0, error: '', platform: process.platform }));
    ipcMain.handle('mcp-stop', () => ({ ok: true }));
    ipcMain.handle('ai-fetch', async (e, url, init) => {
      if (!/^https?:\/\//.test(String(url))) return { status: 400, text: '{"error":{"message":"bad address"}}' };
      try { const r = await net.fetch(url, { method: init.method || 'POST', headers: init.headers || {}, body: init.body }); return { status: r.status, text: await r.text() }; }
      catch (err) { return { status: 599, text: JSON.stringify({ error: { message: 'Could not reach ' + url + ': ' + (err.message || err) } }) }; }
    });
    // sign-in for Apps (Microsoft 365, QuickBooks): the provider's page in its own window; the redirect back
    // is caught before it loads, so the redirect address never needs a server
    ipcMain.handle('oauth-window', (e, url, redirect) => new Promise(resolve => {
      if (!/^https:\/\//.test(String(url))) return resolve(null);
      const w = new BrowserWindow({ parent: win, modal: true, width: 520, height: 720, title: 'Sign in', autoHideMenuBar: true, webPreferences: { partition: 'persist:bidally-signin', contextIsolation: true, nodeIntegration: false, sandbox: true } });
      let done = false;
      const fin = v => { if (done) return; done = true; resolve(v); if (!w.isDestroyed()) w.close(); };
      const hit = (ev, u) => { if (String(u).startsWith(redirect)) { if (ev && ev.preventDefault) ev.preventDefault(); fin(String(u)); } };
      w.webContents.on('will-redirect', hit);
      w.webContents.on('will-navigate', hit);
      w.webContents.on('did-start-navigation', (ev, u) => hit(null, u));
      w.webContents.setWindowOpenHandler(({ url: u }) => { if (/^https:/.test(u)) shell.openExternal(u); return { action: 'deny' }; });
      w.on('closed', () => fin(null));
      w.loadURL(url);
    }));
    ipcMain.handle('fetch-bytes', async (e, url, init = {}) => {
      if (!/^https?:\/\//.test(String(url))) return { error: 'bad address' };
      try {
        const r = await net.fetch(url, { method: init.method || 'GET', headers: init.headers || {}, body: init.body == null ? undefined : (typeof init.body === 'string' ? init.body : Buffer.from(init.body)), redirect: 'follow' });
        const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
        return { status: r.status, headers, url: r.url, bytes: new Uint8Array(await r.arrayBuffer()) };
      } catch (err) { return { error: String((err && err.message) || err) }; }
    });
    ipcMain.handle('save-file', async (e, bytes, filePath, suggested) => {
      let target = filePath;
      if (!target) {
        const ext = (/\.([a-z0-9]+)$/i.exec(suggested || '') || [, 'pdf'])[1].toLowerCase();
        const KIND = { pdf: 'PDF', xlsx: 'Excel workbook', docx: 'Word document', csv: 'CSV', ics: 'Calendar', bidally: 'Bidally backup', json: 'JSON', txt: 'Text', png: 'PNG', zip: 'ZIP' };
        const r = await dialog.showSaveDialog(win, { defaultPath: suggested || 'document.pdf', filters: [{ name: KIND[ext] || ext.toUpperCase(), extensions: [ext] }] });
        if (r.canceled || !r.filePath) return null;
        target = r.filePath;
      }
      const tmp = target + '.bdsave';
      fs.writeFileSync(tmp, Buffer.from(bytes));
      fs.renameSync(tmp, target);
      return target;
    });
    // a proposal straight to PDF: the page's own HTML in a hidden window, printed by Chromium
    ipcMain.handle('print-to-pdf', async (e, html) => {
      const w = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { contextIsolation: true, nodeIntegration: false, javascript: true } });
      try {
        await w.loadURL('app://bidally/print.html');
        await w.webContents.executeJavaScript(`document.open(); document.write(${JSON.stringify(String(html))}); document.close(); new Promise(r => { const go = () => document.fonts.ready.then(() => setTimeout(r, 250)); if (document.readyState === 'complete') go(); else addEventListener('load', go); })`);
        const pdf = await w.webContents.printToPDF({ pageSize: 'Letter', printBackground: true, margins: { marginType: 'custom', top: 0.55, bottom: 0.55, left: 0.6, right: 0.6 } });
        return new Uint8Array(pdf);
      } finally { w.destroy(); }
    });
    Menu.setApplicationMenu(appMenu());
    createWindow();
  });
  app.on('window-all-closed', () => { if (!MAC) app.quit(); });
  app.on('activate', () => { if (!win && app.isReady()) createWindow(); });
  if (MAC) app.setAboutPanelOptions({ applicationName: 'Bidally', applicationVersion: app.getVersion(), copyright: 'A2Z Millwork Design LLC', credits: 'Bid management, takeoff and estimating on the Guava PDF engine.' });
}
