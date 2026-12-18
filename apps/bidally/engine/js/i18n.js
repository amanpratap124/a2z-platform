/* English and Spanish. The Spanish catalogue (i18n_es.js) is
 * is built in. */
(function () {
  'use strict';
  const GP = window.GP;
  function language() {
    const pref = GP.settings.get('language', 'auto');
    if (pref === 'en' || pref === 'es') return pref;
    return (navigator.language || 'en').toLowerCase().startsWith('es') ? 'es' : 'en';
  }
  GP.language = language;
  const lang = language();
  GP.tr = function (s) {
    if (lang !== 'es' || !window.GP_ES) return s;
    const k = String(s).replace(/&/g, '');
    return window.GP_ES[k] || window.GP_ES[s] || s;
  };
})();
