/* Guava PDF licensing settings (A2Z Millwork).
 *
 * publicKey      verifies the license keys A2Z issues with the License Admin tool. Only the
 *                matching private key (kept by A2Z, never shipped) can make keys this accepts.
 * revocationUrl  optional: a web address of a JSON file {"revoked": ["license id", ...]} made
 *                by the License Admin tool. When set, the app checks it at start-up when online
 *                and remembers the last list it saw, so a revoked user is locked out.
 * adminContact   optional: shown on the sign-in screen ("Ask ... for a license key"). */
window.GP_LICENSE_CONFIG = {
  publicKey: { kty: 'EC', crv: 'P-256', x: 't0ZIB9E0svihcM5WK7nmPQjEbrFWVKPKdkPoms0XLeo', y: 'Bwbfu_Wk25XpGz85L9IX5XJaRAfQv-X5zxdvNsSydJE', kid: 'a2z-guava-2026-1' },
  revocationUrl: '',
  adminContact: 'your A2Z Millwork administrator',
};
