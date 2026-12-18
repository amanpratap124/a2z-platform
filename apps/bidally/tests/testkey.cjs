// Test-only licence keys. The real public key in js/license_config.js only accepts keys A2Z signs
// with its private key, which is never in this repository. The tests make their own key pair, put
// its public half in place of the real one for the page under test (Playwright route), and sign
// test licences with it - the same format the License Admin tool issues.
const fs = require('fs');
const path = require('path');
const { webcrypto } = require('crypto');
const FILE = path.join(__dirname, '.testkey.json');

async function pair() {
  if (fs.existsSync(FILE)) return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const k = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const out = { priv: await webcrypto.subtle.exportKey('jwk', k.privateKey), pub: await webcrypto.subtle.exportKey('jwk', k.publicKey) };
  fs.writeFileSync(FILE, JSON.stringify(out));
  return out;
}
async function issue(fields = {}) {
  const { priv } = await pair();
  const key = await webcrypto.subtle.importKey('jwk', priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const payload = Object.assign({ v: 1, id: 'BD-TEST-' + Math.random().toString(36).slice(2, 8).toUpperCase(), name: 'Test Estimator', email: 'estimator@a2zmillwork.com', org: 'A2Z Millwork', device: '*', issued: '2026-11-25', expires: '2099-12-31' }, fields);
  const data = Buffer.from(JSON.stringify(payload));
  const sig = new Uint8Array(await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, data));
  return { key: 'GPL1.' + data.toString('base64url') + '.' + Buffer.from(sig).toString('base64url'), payload };
}
async function configScript() {
  const { pub } = await pair();
  return `window.GP_LICENSE_CONFIG = { publicKey: ${JSON.stringify({ kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y, kid: 'test' })}, revocationUrl: '', adminContact: 'the test suite' };`;
}
module.exports = { pair, issue, configScript };
