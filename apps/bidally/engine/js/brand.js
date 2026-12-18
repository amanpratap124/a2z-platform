/* Guava PDF brand: the logo mark and wordmark, in the A2Z Millwork palette
 * (dark olive #111b03, olive #8b9e35, bright olive #a8be40, deep olive #657326). */
(function () {
  'use strict';
  const GP = window.GP;
  GP.BRAND = {
    name: 'Guava PDF',
    maker: 'A2Z Millwork',
    tagline: 'Mark up. Measure. Deliver.',
    colors: { ink: '#0b1105', dark: '#111b03', olive: '#8b9e35', bright: '#a8be40', deep: '#657326', flesh: '#e86a7e' },
  };
  /** The mark: a guava cut in half (olive rind, pink flesh, seeds) with a leaf, on a dark tile. */
  GP.logoMark = function (size = 40, tile = true) {
    return `<svg class="gp-mark" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
      ${tile ? '<rect x="1" y="1" width="62" height="62" rx="14" fill="#111b03" stroke="#8b9e35" stroke-opacity=".55" stroke-width="1.5"/>' : ''}
      <path d="M33 13c5-6 13-7 17-5-2 5-8 9-15 9z" fill="#a8be40"/>
      <path d="M33 17c0-3 1-6 3-8" stroke="#657326" stroke-width="2" fill="none" stroke-linecap="round"/>
      <ellipse cx="32" cy="37" rx="19" ry="20" fill="#8b9e35"/>
      <ellipse cx="32" cy="37.5" rx="15.5" ry="16.5" fill="#f3e6c8"/>
      <ellipse cx="32" cy="38" rx="13" ry="14" fill="#e86a7e"/>
      <ellipse cx="32" cy="38.5" rx="6.5" ry="7.5" fill="#f08a9a"/>
      <g fill="#f8e7b0">
        <circle cx="32" cy="31" r="1.4"/><circle cx="26.5" cy="34" r="1.4"/><circle cx="37.5" cy="34" r="1.4"/>
        <circle cx="25.5" cy="40" r="1.4"/><circle cx="38.5" cy="40" r="1.4"/><circle cx="29" cy="45" r="1.4"/><circle cx="35" cy="45" r="1.4"/>
        <circle cx="32" cy="38.5" r="1.4"/>
      </g>
    </svg>`;
  };
  GP.wordmark = function () {
    return `<span class="gp-word"><b>GUAVA</b><span>PDF</span></span>`;
  };
})();
