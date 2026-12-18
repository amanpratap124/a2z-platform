// load the PDF engine (WebAssembly), then start the main window and
// open any files the desktop shell passed on the command line.
import * as engine from '../vendor/engine/engine.js';

const GP = window.GP;
GP.engine = engine;
GP.renderer && GP.renderer.init();        // pages are drawn in the background
const root = document.getElementById('app');
try {
  // only people A2Z Millwork has authorised get past this (license.js)
  await GP.license.ensure(root);
  const app = GP.app = new GP.MainWindow(root);
  GP.license.remind();
  GP.restore && GP.restore.announce();          // after Restore settings, say so
  GP.ai && GP.ai.startMcp().catch(e => console.warn('mcp', e));          // AI apps (MCP), if turned on
  if (GP.host && GP.host.onOpenFile) {
    GP.host.onOpenFile(async f => {
      if (f.url) { try { await GP.cloud.openLink(app, f.url); } catch (e) { app.error(e); } return; }       // a link given on the command line or from a guavapdf:// link
      await app.openBytes(f.bytes, f.name, f.path);
    });
  }
  const params = new URLSearchParams(location.search);
  if (params.get('demo')) {
    const r = await fetch(params.get('demo'));
    if (r.ok) await app.openBytes(new Uint8Array(await r.arrayBuffer()), params.get('demo').split('/').pop());
  }
} catch (e) {
  console.error(e);
  root.innerHTML = `<div class="loading"><b>Guava PDF could not start</b><pre>${String(e && e.stack || e)}</pre><p>If a setting is to blame, restoring the settings usually fixes it. Your documents, license, signatures and stamps are kept.</p><button class="primary gp-safe-reset">Restore settings and start again</button></div>`;
  const b = root.querySelector('.gp-safe-reset');
  if (b && GP.restore) b.onclick = () => { GP.restore.safeReset(); location.reload(); }; else if (b) b.remove();
}
