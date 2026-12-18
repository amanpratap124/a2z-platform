/* Takeoff: the symbol library for counting, custom symbols of your own, per-segment lengths,
 * and the Takeoff panel that totals every group on the sheet or in the whole drawing.
 *
 * A count marker's shape is one of the basic markers ('check', 'dot', 'circle', 'square',
 * 'diamond', 'triangle', 'cross'), a symbol from the library ('sym:<id>'), or a letter or short
 * code of your own ('char:' with props.char). Symbols are drawn as real lines, so they are sharp
 * on screen, in the saved PDF and on paper - not pictures.
 *
 * A symbol is one short path string in a box from -1 to 1, y down:
 *   M x y   start a line        m x y   start a filled shape
 *   L x y   carry on to         Z       close it
 *   O x y r a circle            o x y r a filled circle
 *   A cx cy r a0 a1  an arc (degrees, y down), starting a new line
 *   a cx cy r a0 a1  the same arc, carrying on from the point before
 * Numbers are fractions of the marker's size, so one symbol draws at any size. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const T = GP.takeoff = {};
  const S = () => GP.settings;

  // ---------------------------------------------------------------- the path language
  const f2 = v => +(+v).toFixed(2);
  function circleSegs(x, y, r) {
    const k = 0.5523 * r;
    return [['M', x + r, y], ['C', x + r, y + k, x + k, y + r, x, y + r], ['C', x - k, y + r, x - r, y + k, x - r, y],
      ['C', x - r, y - k, x - k, y - r, x, y - r], ['C', x + k, y - r, x + r, y - k, x + r, y], ['Z']];
  }
  function arcSegs(x, y, r, a0, a1) {
    const out = [], n = Math.max(4, Math.min(48, Math.round(Math.abs(a1 - a0) / 9)));
    for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; out.push([i ? 'L' : 'M', x + r * Math.cos(a), y + r * Math.sin(a)]); }
    return out;
  }
  /** A symbol's path as the count marker wants it: {fill, fillAlpha, lines}, around c at size r. */
  T.parse = function (d, c, r) {
    const fill = [], lines = [];
    let cur = null, filled = false;
    const X = v => c[0] + v * r, Y = v => c[1] + v * r;
    const toks = String(d || '').match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)/g) || [];
    let i = 0;
    const n1 = () => { const v = parseFloat(toks[i++]); return isFinite(v) ? v : 0; };
    const flush = () => {
      if (cur && cur.length > 1) {
        if (filled) { if (cur[cur.length - 1][0] !== 'Z') cur.push(['Z']); fill.push(...cur); }
        else lines.push(cur);
      }
      cur = null;
    };
    while (i < toks.length) {
      const t = toks[i++];
      if (t === 'M' || t === 'm') { flush(); filled = t === 'm'; const x = n1(), y = n1(); cur = [['M', X(x), Y(y)]]; }
      else if (t === 'L' || t === 'l') { const x = n1(), y = n1(); if (cur) cur.push(['L', X(x), Y(y)]); }
      else if (t === 'Z' || t === 'z') { if (cur && cur[cur.length - 1][0] !== 'Z') cur.push(['Z']); }
      else if (t === 'O' || t === 'o') { flush(); filled = t === 'o'; const cx = n1(), cy = n1(), rr = n1(); cur = circleSegs(X(cx), Y(cy), Math.abs(rr) * r); flush(); }
      else if (t === 'A' || t === 'a') {
        const cx = n1(), cy = n1(), rr = n1(), a0 = n1(), a1 = n1();
        const sg = arcSegs(X(cx), Y(cy), Math.abs(rr) * r, a0, a1);
        if (t === 'a' && cur) { sg[0] = ['L', sg[0][1], sg[0][2]]; cur.push(...sg); }
        else { flush(); filled = false; cur = sg; }
      }
    }
    flush();
    return { fill: fill.length ? fill : null, fillAlpha: 1, lines };
  };

  // ---------------------------------------------------------------- the library
  T.CATS = () => [
    ['millwork', tr('Millwork and casework')],
    ['openings', tr('Doors, windows and openings')],
    ['electrical', tr('Electrical and lighting')],
    ['plumbing', tr('Plumbing')],
    ['equipment', tr('Fixtures, equipment and furniture')],
    ['general', tr('Structure and drawing symbols')],
  ];
  /** The built-in symbols. id, name, category, path. */
  const LIB = [
    // ---- millwork and casework
    ['base', 'Base cabinet', 'millwork', 'M-1 -.55L1 -.55L1 .55L-1 .55Z M-1 .25L1 .25'],
    ['upper', 'Wall (upper) cabinet', 'millwork', 'M-1 -.55L1 -.55L1 .55L-1 .55Z M-1 -.55L1 .55'],
    ['tall', 'Tall cabinet or pantry', 'millwork', 'M-.7 -1L.7 -1L.7 1L-.7 1Z M-.7 0L.7 0'],
    ['drawerbank', 'Drawer bank', 'millwork', 'M-1 -.7L1 -.7L1 .7L-1 .7Z M-1 -.23L1 -.23 M-1 .23L1 .23'],
    ['drawer', 'Drawer', 'millwork', 'M-1 -.4L1 -.4L1 .4L-1 .4Z M-.35 0L.35 0'],
    ['sinkbase', 'Sink base', 'millwork', 'M-1 -.6L1 -.6L1 .6L-1 .6Z O0 .05 .42'],
    ['cornercab', 'Corner cabinet', 'millwork', 'M-1 -.8L.2 -.8L.2 .2L1 .2L1 .8L-1 .8Z'],
    ['countertop', 'Countertop', 'millwork', 'M-1 -.35L1 -.35L1 .35L-1 .35Z M-1 -.12L1 -.12'],
    ['backsplash', 'Backsplash', 'millwork', 'M-1 -.22L1 -.22L1 .22L-1 .22Z M-.5 -.22L-.5 .22 M0 -.22L0 .22 M.5 -.22L.5 .22'],
    ['shelf', 'Shelf', 'millwork', 'M-1 -.15L1 -.15L1 .15L-1 .15Z M-.6 .15L-.6 .65 M.6 .15L.6 .65'],
    ['shelving', 'Shelving unit', 'millwork', 'M-1 -.8L1 -.8L1 .8L-1 .8Z M-1 -.27L1 -.27 M-1 .27L1 .27'],
    ['closetrod', 'Closet rod', 'millwork', 'o0 0 .3 M-1 -.5L-1 .5 M1 -.5L1 .5 M-1 0L-.3 0 M.3 0L1 0'],
    ['panel', 'Panel', 'millwork', 'M-1 -.8L1 -.8L1 .8L-1 .8Z M-.6 -.45L.6 -.45L.6 .45L-.6 .45Z'],
    ['filler', 'Filler', 'millwork', 'M-.3 -1L.3 -1L.3 1L-.3 1Z M-.3 -.45L.3 -.95 M-.3 .2L.3 -.3 M-.3 .85L.3 .35'],
    ['toekick', 'Toe kick', 'millwork', 'M-1 -.25L1 -.25 M-1 .5L1 .5 M-1 -.25L-1 .5 M1 -.25L1 .5'],
    ['crown', 'Crown moulding', 'millwork', 'M-1 1L-1 .2L1 -1L1 1Z M-.55 .6L.6 -.5'],
    ['basemould', 'Base moulding', 'millwork', 'M-1 1L-1 -.2L1 -.2L1 1Z M-1 .3L1 .3'],
    ['chairrail', 'Chair rail', 'millwork', 'M-1 -.3L1 -.3L1 .3L-1 .3Z M-1 0L1 0'],
    ['casing', 'Door or window casing', 'millwork', 'M-1 -1L1 -1L1 1L-1 1Z M-.55 -.55L.55 -.55L.55 1L-.55 1'],
    ['reveal', 'Reveal', 'millwork', 'M-1 -.6L1 -.6 M-1 .6L1 .6 M-1 -.2L1 -.2 M-1 .2L1 .2'],
    ['pull', 'Cabinet pull', 'millwork', 'm-.8 -.18L.8 -.18L.8 .18L-.8 .18Z o-.55 .5 .2 o.55 .5 .2'],
    ['knob', 'Knob', 'millwork', 'o0 0 .45 O0 0 .85'],
    ['hinge', 'Hinge', 'millwork', 'M-.8 -1L-.12 -1L-.12 1L-.8 1Z M.12 -1L.8 -1L.8 1L.12 1Z o0 0 .22'],
    ['slide', 'Drawer slide', 'millwork', 'M-1 -.45L1 -.45L1 -.12L-1 -.12Z M-1 .12L1 .12L1 .45L-1 .45Z'],
    ['shelfpin', 'Shelf pin', 'millwork', 'o0 -.15 .3 M-.8 .55L.8 .55'],
    ['leveler', 'Leg or leveler', 'millwork', 'M-.5 -1L.5 -1L.5 .4L-.5 .4Z M-.85 .4L.85 .4L.85 .85L-.85 .85Z'],
    ['grommet', 'Grommet', 'millwork', 'O0 0 .85 o0 0 .4'],
    ['locker', 'Locker', 'millwork', 'M-.6 -1L.6 -1L.6 1L-.6 1Z M-.6 -.15L.6 -.15 o.35 -.55 .12 o.35 .3 .12'],
    ['bench', 'Bench seat', 'millwork', 'M-1 -.45L1 -.45L1 .05L-1 .05Z M-.8 .05L-.8 .9 M.8 .05L.8 .9'],
    ['transaction', 'Transaction top', 'millwork', 'M-1 -.65L1 -.65L1 -.2L-1 -.2Z M-1 .2L1 .2L1 .65L-1 .65Z'],
    ['bracket', 'Shelf bracket', 'millwork', 'M-.9 -.9L-.9 .9L.9 -.9Z'],
    ['edgeband', 'Edge banding', 'millwork', 'M-1 .2L1 .2 M-1 -.2L1 -.2 M-1 -.2L-1 .2 M1 -.2L1 .2 M-.5 -.2L-.5 .2 M.5 -.2L.5 .2'],
    // ---- doors, windows and openings
    ['door', 'Door', 'openings', 'M-.9 .9L-.9 -.85 A-.9 .9 1.75 -90 0'],
    ['door2', 'Double door', 'openings', 'M-.95 .9L-.95 -.6 A-.95 .9 1.5 -90 0 M.95 .9L.95 -.6 A.95 .9 1.5 180 270'],
    ['bifold', 'Bi-fold door', 'openings', 'M-.95 .9L-.2 .1L-.95 -.7 M.95 .9L.2 .1L.95 -.7'],
    ['pocket', 'Pocket door', 'openings', 'M-.95 -.25L.95 -.25L.95 .25L-.95 .25Z M-.1 -.25L-.1 .25 M-.85 0L-.2 0'],
    ['slider', 'Sliding door', 'openings', 'M-.95 -.5L.05 -.5L.05 -.12L-.95 -.12Z M-.05 .12L.95 .12L.95 .5L-.05 .5Z'],
    ['window', 'Window', 'openings', 'M-.95 -.3L.95 -.3L.95 .3L-.95 .3Z M-.95 0L.95 0'],
    ['windowfix', 'Fixed window', 'openings', 'M-.95 -.35L.95 -.35L.95 .35L-.95 .35Z M-.95 -.35L.95 .35 M-.95 .35L.95 -.35'],
    ['storefront', 'Storefront or glazing', 'openings', 'M-.95 -.6L.95 -.6L.95 .6L-.95 .6Z M-.32 -.6L-.32 .6 M.32 -.6L.32 .6'],
    ['louver', 'Louver', 'openings', 'M-.9 -.85L.9 -.85L.9 .85L-.9 .85Z M-.9 -.35L.9 -.35 M-.9 .15L.9 .15 M-.9 .65L.9 .65'],
    ['access', 'Access panel', 'openings', 'M-.9 -.9L.9 -.9L.9 .9L-.9 .9Z M.25 .9L.9 .25 M-.9 -.25L-.25 -.9'],
    ['opening', 'Opening (no door)', 'openings', 'M-.95 -.3L-.3 -.3L-.3 .3L-.95 .3Z M.3 -.3L.95 -.3L.95 .3L.3 .3Z'],
    // ---- electrical and lighting
    ['recept', 'Duplex receptacle', 'electrical', 'O0 .1 .6 M-.26 -.42L-.26 -1 M.26 -.42L.26 -1'],
    ['recept4', 'Quad receptacle', 'electrical', 'O0 0 .6 M-.26 -.54L-.26 -1 M.26 -.54L.26 -1 M-.26 .54L-.26 1 M.26 .54L.26 1'],
    ['gfci', 'GFCI receptacle', 'electrical', 'O0 .1 .6 M-.26 -.42L-.26 -1 M.26 -.42L.26 -1 M-.45 .5L.45 -.3'],
    ['switch', 'Switch', 'electrical', 'M-.6 .85L-.6 -.1L.5 -.8 o-.6 .85 .16'],
    ['switch3', 'Three-way switch', 'electrical', 'M-.6 .85L-.6 -.1L.5 -.8 M-.6 -.1L.55 -.35 o-.6 .85 .16'],
    ['dimmer', 'Dimmer', 'electrical', 'M-.6 .85L-.6 -.1L.5 -.8 o-.6 .85 .16 M-.95 .3L-.2 .3'],
    ['data', 'Data or comm outlet', 'electrical', 'm-.7 .6L.7 .6L0 -.7Z'],
    ['light', 'Ceiling light', 'electrical', 'O0 0 .7 M-.5 -.5L.5 .5 M-.5 .5L.5 -.5'],
    ['can', 'Recessed downlight', 'electrical', 'O0 0 .72 o0 0 .26'],
    ['strip', 'Linear or strip light', 'electrical', 'M-1 -.3L1 -.3L1 .3L-1 .3Z M-.5 -.3L-.5 .3 M0 -.3L0 .3 M.5 -.3L.5 .3'],
    ['sconce', 'Wall sconce', 'electrical', 'M-.9 .9L.9 .9 O0 .1 .55'],
    ['undercab', 'Under-cabinet light', 'electrical', 'M-1 -.3L1 -.3L1 .1L-1 .1Z M-.6 .35L-.6 .75 M0 .35L0 .75 M.6 .35L.6 .75'],
    ['exit', 'Exit sign', 'electrical', 'M-.9 -.5L.9 -.5L.9 .5L-.9 .5Z M-.42 -.5L-.42 .5 M.42 -.5L.42 .5'],
    ['smoke', 'Smoke detector', 'electrical', 'O0 0 .78 o0 0 .26 M0 -.78L0 -.45 M0 .45L0 .78 M-.78 0L-.45 0 M.45 0L.78 0'],
    ['thermostat', 'Thermostat', 'electrical', 'O0 0 .75 M0 0L0 -.6 M0 0L.45 .32'],
    ['jbox', 'Junction box', 'electrical', 'M-.7 -.7L.7 -.7L.7 .7L-.7 .7Z M0 -.7L0 .7 M-.7 0L.7 0'],
    ['floorbox', 'Floor box', 'electrical', 'M-.85 -.85L.85 -.85L.85 .85L-.85 .85Z O0 0 .45'],
    ['fan', 'Ceiling fan', 'electrical', 'O0 0 .22 M.22 0L.95 -.45 M-.22 0L-.95 .45 M0 .22L.45 .95 M0 -.22L-.45 -.95'],
    ['speaker', 'Speaker', 'electrical', 'm-.85 -.35L-.3 -.35L.45 -.9L.45 .9L-.3 .35L-.85 .35Z'],
    ['panelbd', 'Electrical panel', 'electrical', 'M-.5 -.9L.5 -.9L.5 .9L-.5 .9Z M-.5 -.9L.5 .9'],
    // ---- plumbing
    ['sink', 'Sink', 'plumbing', 'M-.9 -.7L.9 -.7L.9 .7L-.9 .7Z O0 .12 .4 M0 -.7L0 -.42'],
    ['sink2', 'Double sink', 'plumbing', 'M-1 -.6L1 -.6L1 .6L-1 .6Z O-.48 .05 .32 O.48 .05 .32'],
    ['lav', 'Lavatory', 'plumbing', 'O0 .08 .7 M-.5 -.62L.5 -.62 o0 .45 .12'],
    ['wc', 'Water closet', 'plumbing', 'M-.45 -.95L.45 -.95L.45 -.42L-.45 -.42Z O0 .3 .56'],
    ['urinal', 'Urinal', 'plumbing', 'M-.5 -.95L.5 -.95L.5 -.05L-.5 -.05Z O0 .32 .45'],
    ['df', 'Drinking fountain', 'plumbing', 'M-.6 -.5L.6 -.5L.4 .55L-.4 .55Z o0 -.22 .15'],
    ['shower', 'Shower', 'plumbing', 'M-.85 -.85L.85 -.85L.85 .85L-.85 .85Z M-.85 -.85L.85 .85 M-.85 .85L.85 -.85'],
    ['tub', 'Bathtub', 'plumbing', 'M-1 -.55L1 -.55L1 .55L-1 .55Z M-.78 -.35L.6 -.35L.6 .35L-.78 .35Z o.82 0 .13'],
    ['fd', 'Floor drain', 'plumbing', 'M-.8 -.8L.8 -.8L.8 .8L-.8 .8Z M-.38 -.38L.38 -.38L.38 .38L-.38 .38Z M-.8 -.8L-.38 -.38 M.8 -.8L.38 -.38 M-.8 .8L-.38 .38 M.8 .8L.38 .38'],
    ['hb', 'Hose bibb', 'plumbing', 'M-.95 .15L.15 .15 o.5 .15 .3 M.5 -.15L.5 -.75 M.15 -.5L.85 -.5'],
    ['mopsink', 'Mop sink', 'plumbing', 'M-.8 -.8L.8 -.8L.8 .8L-.8 .8Z M-.8 -.8L.8 .8 o0 0 .18'],
    ['wh', 'Water heater', 'plumbing', 'O0 0 .8 M-.45 .35L-.15 -.35L.15 .35L.45 -.35'],
    ['cleanout', 'Cleanout', 'plumbing', 'O0 0 .7 M-.5 0L.5 0 M0 -.5L0 .5'],
    // ---- fixtures, equipment and furniture
    ['fridge', 'Refrigerator', 'equipment', 'M-.7 -.9L.7 -.9L.7 .9L-.7 .9Z M-.7 -.15L.7 -.15 M.45 -.6L.45 -.35 M.45 .15L.45 .4'],
    ['dw', 'Dishwasher', 'equipment', 'M-.8 -.8L.8 -.8L.8 .8L-.8 .8Z M-.8 -.4L.8 -.4 O0 .22 .35'],
    ['range', 'Range or cooktop', 'equipment', 'M-.9 -.9L.9 -.9L.9 .9L-.9 .9Z O-.42 -.42 .3 O.42 -.42 .3 O-.42 .42 .3 O.42 .42 .3'],
    ['oven', 'Oven', 'equipment', 'M-.8 -.9L.8 -.9L.8 .9L-.8 .9Z M-.8 -.35L.8 -.35 M-.5 -.62L.5 -.62'],
    ['hood', 'Range hood', 'equipment', 'M-.9 .6L-.5 -.6L.5 -.6L.9 .6Z M-.62 .2L.62 .2'],
    ['mw', 'Microwave', 'equipment', 'M-.9 -.6L.9 -.6L.9 .6L-.9 .6Z M.3 -.6L.3 .6 M-.75 -.38L.1 -.38'],
    ['tv', 'TV or display', 'equipment', 'M-.95 -.7L.95 -.7L.95 .45L-.95 .45Z M-.4 .85L.4 .85 M0 .45L0 .85'],
    ['wb', 'Markerboard', 'equipment', 'M-1 -.65L1 -.65L1 .65L-1 .65Z M-.6 .38L.2 .38'],
    ['tack', 'Tackboard', 'equipment', 'M-1 -.65L1 -.65L1 .65L-1 .65Z o-.45 -.2 .1 o.3 .15 .1 o.6 -.35 .1'],
    ['desk', 'Desk', 'equipment', 'M-1 -.5L1 -.5L1 .5L-1 .5Z M-.4 .5L-.4 .9 M.4 .5L.4 .9'],
    ['chair', 'Chair', 'equipment', 'M-.6 -.5L.6 -.5L.6 .5L-.6 .5Z M-.78 -.5L-.78 .35 M.78 -.5L.78 .35 M-.6 -.68L.6 -.68'],
    ['table', 'Table', 'equipment', 'O0 0 .85 o0 0 .1'],
    ['grabbar', 'Grab bar', 'equipment', 'M-.9 -.3L.9 -.3 o-.9 -.3 .19 o.9 -.3 .19 M-.9 -.11L-.9 .45 M.9 -.11L.9 .45'],
    ['tp', 'Toilet paper holder', 'equipment', 'O.1 0 .5 o.1 0 .15 M-.75 -.6L-.75 .6'],
    ['soap', 'Soap dispenser', 'equipment', 'M-.45 -.9L.45 -.9L.45 .45L-.45 .45Z M-.2 .45L.2 .45L.2 .9L-.2 .9Z'],
    ['towel', 'Towel dispenser', 'equipment', 'M-.7 -.8L.7 -.8L.7 .8L-.7 .8Z M-.4 .5L.4 .5'],
    ['mirror', 'Mirror', 'equipment', 'M-.7 -.9L.7 -.9L.7 .9L-.7 .9Z M-.7 .35L.7 -.62'],
    ['hook', 'Coat hook', 'equipment', 'M-.65 -.9L.45 -.9 M-.1 -.9L-.1 .3L.5 .3'],
    ['fe', 'Fire extinguisher', 'equipment', 'M-.35 -.7L.35 -.7L.35 .9L-.35 .9Z M-.15 -.95L.15 -.95L.15 -.7L-.15 -.7Z'],
    ['fec', 'Extinguisher cabinet', 'equipment', 'M-.6 -.9L.6 -.9L.6 .9L-.6 .9Z M-.25 -.5L.25 -.5L.25 .6L-.25 .6Z'],
    ['signage', 'Sign', 'equipment', 'M-.9 -.55L.9 -.55L.9 .25L-.9 .25Z M0 .25L0 .9 M-.5 .9L.5 .9'],
    // ---- structure and drawing symbols
    ['colround', 'Round column', 'general', 'o0 0 .72'],
    ['colsq', 'Square column', 'general', 'm-.68 -.68L.68 -.68L.68 .68L-.68 .68Z'],
    ['stud', 'Stud', 'general', 'M-.25 -.9L.25 -.9L.25 .9L-.25 .9Z'],
    ['blocking', 'Blocking', 'general', 'M-.9 -.4L.9 -.4L.9 .4L-.9 .4Z M-.9 -.4L-.3 .4 M-.3 -.4L.3 .4 M.3 -.4L.9 .4'],
    ['beam', 'Beam', 'general', 'M-.95 -.3L.95 -.3L.95 .3L-.95 .3Z M-.95 -.3L.95 .3'],
    ['anchor', 'Anchor', 'general', 'O0 -.25 .35 M0 .1L0 .9 M-.35 .9L.35 .9'],
    ['bolt', 'Bolt', 'general', 'M-.5 -.6L.5 -.6L.85 0L.5 .6L-.5 .6L-.85 0Z O0 0 .33'],
    ['weld', 'Weld', 'general', 'M-.9 .5L.9 .5 M-.3 .5L.1 -.45L.5 .5'],
    ['grid', 'Grid bubble', 'general', 'O0 0 .85'],
    ['keynote', 'Keynote hexagon', 'general', 'M-.5 -.85L.5 -.85L.9 0L.5 .85L-.5 .85L-.9 0Z'],
    ['detail', 'Detail bubble', 'general', 'O0 0 .85 M-.85 0L.85 0'],
    ['rev', 'Revision triangle', 'general', 'M0 -.9L.9 .7L-.9 .7Z'],
    ['north', 'North arrow', 'general', 'M0 -.95L.45 .9L0 .45L-.45 .9Z'],
    ['tag', 'Square tag', 'general', 'M-.85 -.6L.85 -.6L.85 .6L-.85 .6Z'],
    ['star', 'Star', 'general', 'm0 -1L.26 -.26L1 0L.26 .26L0 1L-.26 .26L-1 0L-.26 -.26Z'],
    ['flag', 'Flag', 'general', 'M-.6 -.9L-.6 .9 M-.6 -.9L.75 -.5L-.6 -.1Z'],
    ['arrowmk', 'Arrow', 'general', 'M-.85 0L.85 0 M.35 -.5L.85 0L.35 .5'],
    ['plus', 'Plus', 'general', 'M-.85 0L.85 0 M0 -.85L0 .85'],
    ['xmark', 'X', 'general', 'M-.8 -.8L.8 .8 M-.8 .8L.8 -.8'],
  ];
  T.SYMBOLS = LIB.map(([id, name, cat, d]) => ({ id, name, cat, d }));
  const NAME_TR = {};
  LIB.forEach(([id, name]) => { NAME_TR[id] = name; });
  T.nameOf = s => (s.cat === 'custom' ? s.name : tr(NAME_TR[s.id] || s.name));

  // ---- the basic markers, listed beside the symbols
  T.BASIC = () => [
    ['check', tr('Circle with a tick')], ['dot', tr('Dot')], ['circle', tr('Ring')], ['square', tr('Square')],
    ['diamond', tr('Diamond')], ['triangle', tr('Triangle')], ['cross', tr('Cross')],
  ];

  // ---------------------------------------------------------------- symbols of your own
  const CKEY = 'count_symbols';
  T.custom = () => (S().get(CKEY, []) || []).filter(x => x && x.id && x.d).map(x => Object.assign({ cat: 'custom' }, x));
  T.saveCustom = list => S().set(CKEY, list.map(x => ({ id: x.id, name: x.name, d: x.d })));
  T.all = () => T.SYMBOLS.concat(T.custom());
  T.find = id => T.all().find(s => s.id === id) || null;
  /** A free id for a new symbol of your own, from its name. */
  T.newId = function (name) {
    const base = 'u_' + (String(name || 'symbol').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'symbol');
    const taken = new Set(T.all().map(s => s.id));
    if (!taken.has(base)) return base;
    for (let i = 2; ; i++) if (!taken.has(base + i)) return base + i;
  };

  /** The drawing to keep with a count markup: symbols of your own travel inside the markup, so the
   *  mark keeps its look on a computer that has never seen that symbol. Built-in ones are everywhere. */
  T.symdFor = function (shape) {
    const id = String(shape || '').startsWith('sym:') ? String(shape).slice(4) : '';
    if (!id || !id.startsWith('u_')) return '';
    return (T.find(id) || {}).d || '';
  };

  /** The marker for a count markup's shape: handles 'sym:<id>' and falls back to the basic ones. */
  T.marker = function (shape, c, r) {
    const id = String(shape || '').slice(4), s = T.find(id);
    if (!s) return null;
    return T.parse(s.d, c, r);
  };

  /** A small preview, as inline SVG, of any marker value ('check', 'sym:door', 'char:A'). */
  T.preview = function (shape, px, color, char) {
    const c = [px / 2, px / 2], r = px * 0.36;
    const mk = GP.annotations.countMarker(shape, c, r);
    const sw = Math.max(0.7, r * 0.18);
    const d = segs => segs.map(sg => sg[0] + (sg[0] === 'Z' ? '' : sg.slice(1).map(v => f2(v)).join(' '))).join('');
    let s = `<svg class="tk-sym" width="${px}" height="${px}" viewBox="0 0 ${px} ${px}" aria-hidden="true">`;
    if (mk.fill) s += `<path d="${d(mk.fill)}" fill="${color || 'currentColor'}" fill-opacity="${mk.fillAlpha}" stroke="${color || 'currentColor'}" stroke-width="${f2(sw)}"/>`;
    for (const l of mk.lines) s += `<path d="${d(l)}" fill="none" stroke="${color || 'currentColor'}" stroke-width="${f2(sw)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    const ch = char || '';
    if (ch) s += `<text x="${f2(c[0])}" y="${f2(c[1] + r * 0.62)}" font-size="${f2(r * 1.5)}" text-anchor="middle" fill="${color || 'currentColor'}" font-family="Helvetica, Arial, sans-serif">${GP.esc(ch)}</text>`;
    return s + '</svg>';
  };

  // ---------------------------------------------------------------- picking a marker
  /** Pick a marker. Resolves {shape, char, size} or null. cur: {shape, char, color, size}. */
  T.pick = function (cur) {
    const D = GP.dialogs;
    const now = Object.assign({ shape: 'check', char: '', color: '#0050ff', size: 5 }, cur || {});
    let sized = false;          // the size is left alone once it has been typed in
    const box = document.createElement('div');
    box.className = 'tk-pick';
    const cats = [['basic', tr('Basic markers')]].concat(T.CATS()).concat([['custom', tr('Your own symbols')]]);
    const paint = () => {
      const q = (box._q || '').trim().toLowerCase();
      const groups = cats.map(([cat, title]) => {
        let items;
        if (cat === 'basic') items = T.BASIC().map(([id, name]) => ({ shape: id, name }));
        else items = T.all().filter(s => s.cat === cat).map(s => ({ shape: 'sym:' + s.id, name: T.nameOf(s) }));
        if (q) items = items.filter(x => x.name.toLowerCase().includes(q) || x.shape.toLowerCase().includes(q));
        if (!items.length) return '';
        return `<h5>${GP.esc(title)}</h5><div class="tk-grid">` + items.map(x =>
          `<button type="button" class="tk-cell${x.shape === now.shape ? ' on' : ''}" data-shape="${GP.esc(x.shape)}" title="${GP.esc(x.name)}">${T.preview(x.shape, 34, now.color, '')}<span>${GP.esc(x.name)}</span></button>`).join('') + '</div>';
      }).join('');
      box.querySelector('.tk-body').innerHTML = groups || `<p class="hint">${GP.esc(tr('No symbol matches that.'))}</p>`;
    };
    box.innerHTML = `<div class="tk-top">
        <input class="tk-search" type="search" placeholder="${GP.esc(tr('Search symbols...'))}">
        <label class="tk-ch">${GP.esc(tr('Letter or code inside it'))}<input class="tk-char" maxlength="4" value="${GP.esc(now.char || '')}"></label>
        <label class="tk-ch">${GP.esc(tr('Size'))}<input class="tk-size" type="number" min="2" max="24" step="1" value="${+now.size || 5}"></label>
      </div>
      <div class="tk-body"></div>
      <p class="hint">${GP.esc(tr('A letter or code is drawn inside the marker - leave it empty for the symbol on its own. "Letter only" draws just the code.'))}</p>`;
    paint();
    box.addEventListener('input', e => {
      if (e.target.classList.contains('tk-search')) { box._q = e.target.value; paint(); }
      if (e.target.classList.contains('tk-char')) now.char = e.target.value;
      if (e.target.classList.contains('tk-size')) sized = true;
    });
    box.addEventListener('click', e => {
      const c = e.target.closest('[data-shape]');
      if (!c) return;
      now.shape = c.dataset.shape;
      box.querySelectorAll('.tk-cell').forEach(b => b.classList.toggle('on', b.dataset.shape === now.shape));
      // a symbol needs more room than a dot: the size goes up once, unless it has been set by hand
      const sz = box.querySelector('.tk-size');
      if (!sized && String(now.shape).startsWith('sym:') && +sz.value <= 6) sz.value = 9;
    });
    const size = () => GP.clamp(parseFloat(box.querySelector('.tk-size').value) || 5, 2, 24);
    return D.modal(tr('Count marker'), box, [
      { label: tr('Letter only'), value: () => ({ shape: 'char', char: (box.querySelector('.tk-char').value || '1').slice(0, 4), size: size() }) },
      { label: tr('Cancel'), value: null },
      { label: tr('Use this marker'), value: () => ({ shape: now.shape, char: box.querySelector('.tk-char').value || '', size: size() }), primary: true },
    ], { wide: true, cls: 'tk-modal' });
  };

  /** Pick a marker and put it on the selected counts, or on the Count tool when nothing is selected. */
  T.pickCommand = async function (app) {
    const v = app.view(), sel = v ? v.selected().filter(m => m.kind === 'm_count') : [];
    const A = GP.annotations;
    const from = sel.length ? sel[0].props : A.style('m_count');
    const r = await T.pick({ shape: from.shape || 'check', char: from.char || '', color: from.stroke || '#0050ff', size: from.size || 5 });
    if (!r) return null;
    const set = { shape: r.shape, char: r.char, symd: T.symdFor(r.shape), size: r.size };
    if (sel.length) {
      v.doc.pushUndo(tr('Count marker'));
      sel.forEach(m => { Object.assign(m.props, set); m.modified = new Date().toISOString(); });
      v.doc.updateMarkups(sel);
      app.status(tr('Marker changed on {n} count marks').replace('{n}', sel.length));
    } else {
      A.saveStyle('m_count', Object.assign(A.style('m_count'), set));
      if (app.tool !== 'm_count') app.setTool('m_count');
      app.status(tr('The Count tool now draws that marker'));
    }
    app.refreshSide && app.refreshSide();
    app.redrawAll && app.redrawAll();
    return r;
  };

  // ---------------------------------------------------------------- symbols of your own
  /** A symbol path from markups: their lines, boxes and circles, fitted into the marker box. */
  T.dFromMarkups = function (list) {
    const subs = [];
    for (const m of list) {
      if (m.kind === 'ink' && m.strokes) { for (const st of m.strokes) if (st.length >= 2) subs.push({ pts: st }); continue; }
      if (m.kind === 'circle' && m.pts && m.pts.length >= 2) { subs.push({ circle: [m.pts[0].slice(), GP.dist(m.pts[0], m.pts[1])] }); continue; }
      if (m.pts && m.pts.length >= 2) { subs.push({ pts: m.pts.map(p => p.slice()), close: ['polygon', 'm_area', 'm_perimeter', 'm_volume'].includes(m.kind) }); continue; }
      if (m.rect) { const r = m.rect; subs.push({ pts: [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], close: true }); }
    }
    if (!subs.length) return null;
    const all = [];
    for (const s of subs) {
      if (s.circle) { const [c, r] = s.circle; all.push([c[0] - r, c[1] - r], [c[0] + r, c[1] + r]); }
      else all.push(...s.pts);
    }
    if (subs.reduce((n, s) => n + (s.pts ? s.pts.length : 1), 0) > 400) return null;
    const b = GP.bboxOf(all), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    const half = Math.max((b[2] - b[0]) / 2, (b[3] - b[1]) / 2) || 1;
    const X = x => f2((x - cx) / half), Y = y => f2((y - cy) / half);
    return subs.map(s => s.circle
      ? `O${X(s.circle[0][0])} ${Y(s.circle[0][1])} ${f2(s.circle[1] / half)}`
      : 'M' + s.pts.map(p => `${X(p[0])} ${Y(p[1])}`).join('L') + (s.close ? 'Z' : '')).join(' ');
  };

  /** Make a symbol of your own out of what is selected. */
  T.fromSelection = async function (app) {
    const v = app.view(), sel = v ? v.selected() : [];
    if (!sel.length) return GP.dialogs.alert(tr('Draw the symbol with lines, boxes or circles first, select those markups, then make a symbol from them.'), tr('New symbol'));
    const d = T.dFromMarkups(sel);
    if (!d) return GP.dialogs.alert(tr('That selection cannot become a symbol: it needs lines, boxes or circles, and no more than 400 points altogether.'), tr('New symbol'));
    const r = await GP.dialogs.form(tr('New count symbol'), [
      { key: 'name', label: tr('Name'), value: sel[0].subject || tr('My symbol') },
      { type: 'html', html: `<div class="tk-prev">${T.preview('sym:__new', 48, '#0050ff', '')}</div>` },
    ], { noCustom: true, ok: tr('Save symbol'), onOpen: el => {
      // the preview needs the symbol, so it is drawn straight from the path
      const mk = T.parse(d, [24, 24], 17), sw = 1.4;
      const pd = segs => segs.map(sg => sg[0] + (sg[0] === 'Z' ? '' : sg.slice(1).map(x => f2(x)).join(' '))).join('');
      el.querySelector('.tk-prev').innerHTML = `<svg width="48" height="48" viewBox="0 0 48 48">` +
        (mk.fill ? `<path d="${pd(mk.fill)}" fill="#0050ff" stroke="#0050ff" stroke-width="${sw}"/>` : '') +
        mk.lines.map(l => `<path d="${pd(l)}" fill="none" stroke="#0050ff" stroke-width="${sw}" stroke-linecap="round"/>`).join('') + '</svg>';
    } });
    if (!r || !String(r.name || '').trim()) return null;
    const name = String(r.name).trim(), id = T.newId(name), list = T.custom();
    list.push({ id, name, d });
    T.saveCustom(list);
    GP.dialogs.toast(tr('Symbol saved: {n}').replace('{n}', name));
    return id;
  };

  /** Your own symbols: make, rename, replace the drawing, delete. */
  T.manage = async function (app) {
    const D = GP.dialogs;
    for (;;) {
      const list = T.custom();
      const box = document.createElement('div');
      box.className = 'tk-lib';
      box.innerHTML = (list.length
        ? `<div class="tk-grid">` + list.map(s => `<div class="tk-cell lib" data-id="${GP.esc(s.id)}">${T.preview('sym:' + s.id, 40, 'currentColor', '')}<span>${GP.esc(s.name)}</span>
             <span class="tk-acts"><button type="button" data-do="rename" title="${GP.esc(tr('Rename'))}">${tr('Rename')}</button><button type="button" data-do="del" title="${GP.esc(tr('Delete'))}">${tr('Delete')}</button></span></div>`).join('') + '</div>'
        : `<p class="hint">${GP.esc(tr('No symbols of your own yet. Draw one with lines, boxes and circles on a page, select it, and choose "From the selection". Or type a path by hand.'))}</p>`) +
        `<div class="tk-libfoot"><button type="button" data-do="sel">${GP.esc(tr('From the selection...'))}</button><button type="button" data-do="path">${GP.esc(tr('From a path...'))}</button></div>
         <p class="hint">${GP.esc(tr('Built-in symbols cannot be changed, but a symbol of your own can be named anything and is kept on this computer.'))}</p>`;
      let act = null;
      await D.modal(tr('Your count symbols'), box, [{ label: tr('Close'), value: true, primary: true }], { wide: true, cls: 'tk-modal', onOpen: (el, close) => {
        el.addEventListener('click', e => {
          const b = e.target.closest('[data-do]');
          if (!b) return;
          const cell = b.closest('[data-id]');
          act = { do: b.dataset.do, id: cell ? cell.dataset.id : '' };
          close(true);
        });
      } });
      if (!act) return;
      if (act.do === 'sel') { await T.fromSelection(app); continue; }
      if (act.do === 'path') {
        const r = await D.form(tr('Symbol from a path'), [
          { key: 'name', label: tr('Name'), value: '' },
          { key: 'd', label: tr('Path'), type: 'textarea', rows: 3, value: 'M-.8 -.8L.8 -.8L.8 .8L-.8 .8Z', hint: tr('In a box from -1 to 1, y down: M x y start, L x y carry on, Z close, O x y r a circle. Lower case m and o fill the shape.') },
        ], { noCustom: true, ok: tr('Save symbol') });
        if (r && String(r.name || '').trim() && String(r.d || '').trim()) {
          const name = String(r.name).trim(), l2 = T.custom();
          l2.push({ id: T.newId(name), name, d: String(r.d).trim() });
          T.saveCustom(l2);
        }
        continue;
      }
      if (act.do === 'rename') {
        const s = T.custom().find(x => x.id === act.id);
        if (!s) continue;
        const n = await D.prompt(tr('Name'), s.name, tr('Rename symbol'));
        if (n && n.trim()) { const l2 = T.custom(); const t2 = l2.find(x => x.id === act.id); if (t2) { t2.name = n.trim(); T.saveCustom(l2); } }
        continue;
      }
      if (act.do === 'del') {
        const s = T.custom().find(x => x.id === act.id);
        if (s && await D.confirm(tr('Delete the symbol "{n}"? Count marks already drawn with it keep their drawing.').replace('{n}', s.name), tr('Delete symbol'), tr('Delete'))) {
          T.saveCustom(T.custom().filter(x => x.id !== act.id));
        }
        continue;
      }
    }
  };

  // ---------------------------------------------------------------- count groups
  /** Every count group in use, with how many marks and what they look like. */
  T.countGroups = function (doc, page) {
    const list = (page == null ? doc.allMarkups() : (doc.markups[page] || [])).filter(m => m.kind === 'm_count');
    const out = new Map();
    for (const m of list) {
      const key = m.props.group || tr('(no group)');
      let g = out.get(key);
      if (!g) out.set(key, g = { group: key, n: 0, marks: [], shape: m.props.shape || 'check', char: m.props.char || '', symd: m.props.symd || '', color: m.props.stroke || '#0050ff', size: m.props.size || 5 });
      g.n += m.pts ? m.pts.length : 1;
      g.marks.push(m);
    }
    return [...out.values()].sort((a, b) => a.group.localeCompare(b.group));
  };
  /** Start a new count group: the Count tool draws into it from now on. */
  T.newGroup = async function (app) {
    const A = GP.annotations, doc = app.doc();
    const used = doc ? new Set(T.countGroups(doc, null).map(g => g.group)) : new Set();
    let n = used.size + 1, name = tr('Count {n}').replace('{n}', n);
    while (used.has(name)) name = tr('Count {n}').replace('{n}', ++n);
    const r = await GP.dialogs.form(tr('New count group'), [
      { key: 'group', label: tr('Group name'), value: name, hint: tr('Every mark you click lands in this group, and the group is one line in the totals and the report.') },
    ], { noCustom: true, ok: tr('Start counting') });
    if (!r || !String(r.group || '').trim()) return null;
    A.saveStyle('m_count', Object.assign(A.style('m_count'), { group: String(r.group).trim() }));
    app.setTool('m_count');
    app.status(tr('Counting into "{g}"').replace('{g}', String(r.group).trim()));
    app.refreshSide && app.refreshSide();
    return String(r.group).trim();
  };

  // ---------------------------------------------------------------- totals
  /** Totals of everything measured: count groups and measured values, in display units. */
  T.totals = function (doc, page) {
    const M = GP.measure, A = GP.annotations;
    const list = (page == null ? doc.allMarkups() : (doc.markups[page] || [])).filter(m => A.isMeasure(m.kind));
    const counts = T.countGroups(doc, page);
    const vals = new Map();
    for (const m of list) {
      if (m.kind === 'm_count' || m.kind === 'm_angle') continue;
      const sc = doc.scaleFor ? doc.scaleFor(m) : doc.scale(m.page);
      const [val, unit] = M.rawValues(m.kind, m.pts, sc, m.props);
      const label = (A.LABELS[m.kind] || m.kind) + (m.props.group ? ' — ' + m.props.group : '');
      const key = label + '|' + unit;
      let g = vals.get(key);
      if (!g) vals.set(key, g = { label, unit, n: 0, total: 0, marks: [] });
      g.n++; g.total += val; g.marks.push(m);
    }
    return { counts, values: [...vals.values()].sort((a, b) => a.label.localeCompare(b.label)) };
  };

  // ---------------------------------------------------------------- per-segment lengths
  const SEG_KINDS = ['m_poly', 'm_area', 'm_perimeter', 'm_volume'];
  /** Is "label every segment" on - for what is selected, or for the tool in hand? */
  T.segsOn = function (app) {
    const v = app.view(), sel = v ? v.selected().filter(m => SEG_KINDS.includes(m.kind)) : [];
    if (sel.length) return sel.every(m => !!m.props.segs);
    const kinds = SEG_KINDS.includes(app.tool) ? [app.tool] : SEG_KINDS;
    return kinds.every(k => !!GP.annotations.style(k).segs);
  };
  /** Turn per-segment lengths on or off: on the selection, or on the measuring tools. */
  T.toggleSegments = function (app) {
    const A = GP.annotations, v = app.view();
    const sel = v ? v.selected().filter(m => SEG_KINDS.includes(m.kind)) : [];
    const on = !T.segsOn(app);
    if (sel.length) {
      v.doc.pushUndo(tr('Segment lengths'));
      sel.forEach(m => { m.props.segs = on; m.modified = new Date().toISOString(); });
      v.doc.updateMarkups(sel);
      app.status(on ? tr('Every segment is labelled with its own length') : tr('Segment lengths hidden'));
    } else {
      const kinds = SEG_KINDS.includes(app.tool) ? [app.tool] : SEG_KINDS;
      kinds.forEach(k => A.saveStyle(k, Object.assign(A.style(k), { segs: on })));
      app.status(on ? tr('New polylengths, perimeters, areas and volumes label every segment') : tr('New measurements do not label their segments'));
    }
    app.refreshSide && app.refreshSide();
    app.refreshChecks && app.refreshChecks();
    return on;
  };

  /** The legs of the selected measurements (or of every one on this page), as a list to read or copy. */
  T.segmentReport = async function (app) {
    const v = app.view(), doc = app.doc();
    if (!doc) return;
    const A = GP.annotations;
    let list = v.selected().filter(m => SEG_KINDS.includes(m.kind) || m.kind === 'm_length');
    const page = v.currentPage();
    const whole = !list.length;
    if (whole) list = (doc.markups[page] || []).filter(m => SEG_KINDS.includes(m.kind) || m.kind === 'm_length');
    if (!list.length) return GP.dialogs.alert(tr('Measure a polylength, a perimeter, an area or a volume first - then this lists the length of every leg.'), tr('Segment lengths'));
    const rows = [];
    for (const m of list) {
      const sc = doc.scaleFor ? doc.scaleFor(m) : doc.scale(m.page);
      const name = (A.LABELS[m.kind] || m.kind) + (m.props.group ? ' \u2014 ' + m.props.group : '') + (m.text ? ' (' + m.text.split('\n')[0] + ')' : '');
      const legs = m.kind === 'm_length'
        ? [{ i: 1, text: GP.measure.fmtLength(GP.dist(m.pts[0], m.pts[1]) * sc.f, sc.unit) }]
        : GP.measure.segments(m.kind, m.pts, sc, m.props);
      legs.forEach(sg => rows.push([name, sg.i, sg.text]));
      if (legs.length > 1) rows.push([name, tr('Total'), GP.measure.fmtLength(legs.reduce((t, sg) => t + (sg.m || 0), 0), sc.unit)]);
    }
    const tsv = [[tr('Measurement'), tr('Leg'), tr('Length')]].concat(rows).map(r => r.join('\t')).join('\n');
    const html = `<div class="tk-segs"><table><thead><tr><th>${GP.esc(tr('Measurement'))}</th><th>${GP.esc(tr('Leg'))}</th><th>${GP.esc(tr('Length'))}</th></tr></thead><tbody>` +
      rows.map(r => `<tr><td>${GP.esc(r[0])}</td><td>${GP.esc(String(r[1]))}</td><td>${GP.esc(r[2])}</td></tr>`).join('') +
      `</tbody></table></div><p class="hint">${GP.esc(whole ? tr('Every measurement on page {p}. Select measurements first to list only those.').replace('{p}', page + 1) : tr('The measurements you selected.'))}</p>`;
    return GP.dialogs.modal(tr('Segment lengths'), html, [
      { label: tr('Copy'), value: () => { try { navigator.clipboard.writeText(tsv); GP.dialogs.toast(tr('Copied - paste it into Excel')); } catch (e) { } return undefined; }, keepOpen: true },
      { label: tr('Close'), value: true, primary: true },
    ], { wide: true });
  };

  // ---------------------------------------------------------------- the Takeoff panel
  T.panel = function (app, el) {
    const doc = app.doc(), v = app.view();
    el.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'tk-panel';
    if (!doc) { box.innerHTML = `<p class="hint">${GP.esc(tr('Open a drawing to take off quantities.'))}</p>`; el.appendChild(box); return; }
    const scope = S().get('takeoff_scope', 'page');
    const page = scope === 'page' ? (v ? v.currentPage() : 0) : null;
    const sc = doc.scale(v ? v.currentPage() : 0);
    const t = T.totals(doc, page);
    const nf = n => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(n);
    const total = t.counts.reduce((s, g) => s + g.n, 0);
    /* The side panel is too narrow for a firm's whole table, so it shows the quantity and the last
     * column that totals - which is nearly always the money - and the costed takeoff opens beside
     * it for the rest. Nothing here is editable: a rate is typed where there is room to see it. */
    const C = GP.columns;
    let last = null, byGroup = new Map();
    try {
      const ct = C.table(doc, page);
      const summing = ct.cols.filter(c => c.total === 'sum' && c.kind !== 'measured');
      last = summing.length ? summing[summing.length - 1] : null;
      for (const r of ct.rows) byGroup.set(r.group, r.values);
    } catch (e) { last = null; }
    box.innerHTML = `
      <div class="tk-scope">
        <button data-scope="page" class="${scope === 'page' ? 'on' : ''}">${GP.esc(tr('This page'))}</button>
        <button data-scope="doc" class="${scope === 'doc' ? 'on' : ''}">${GP.esc(tr('Whole drawing'))}</button>
      </div>
      <button class="tk-scale" data-a="set_scale">${GP.esc(sc.ok ? tr('Scale: {label}').replace('{label}', sc.label) : tr('Set the scale of this page'))}</button>
      <h5>${GP.esc(tr('Counts'))}${total ? ` <em>${total}</em>` : ''}</h5>
      ${t.counts.length ? `<div class="tk-rows">` + t.counts.map((g, i) => `<div class="tk-row" data-ci="${i}">
          <span class="tk-sw" style="color:${GP.esc(g.color)}">${T.preview(g.shape, 22, g.color, g.char)}</span>
          <span class="tk-nm" title="${GP.esc(tr('Click to select every mark in this group'))}">${GP.esc(g.group)}</span>
          <span class="tk-n">${g.n}</span>
          <button class="tk-mk" data-mk="${i}" title="${GP.esc(tr('Change the marker and colour of this group'))}">${GP.icon('symbols', 14)}</button>
        </div>`).join('') + '</div>'
        : `<p class="hint">${GP.esc(tr('Nothing counted yet. Pick Count, choose a symbol, and click each item.'))}</p>`}
      <h5>${GP.esc(tr('Measured'))}</h5>
      ${t.values.length ? `<div class="tk-rows">` + t.values.map((g, i) => `<div class="tk-row" data-vi="${i}">
          <span class="tk-nm" title="${GP.esc(tr('Click to select these measurements'))}">${GP.esc(g.label)}</span>
          <span class="tk-n">${GP.esc(nf(g.total))} <small>${GP.esc(g.unit)}</small></span>
          ${last ? `<span class="tk-x" title="${GP.esc(last.name)}">${GP.esc(C.show((byGroup.get(g.label) || {})[last.id], last.decimals))}</span>` : `<span class="tk-cnt">${g.n}</span>`}
        </div>`).join('') + '</div>'
        : `<p class="hint">${GP.esc(tr('No lengths, areas or volumes measured yet.'))}</p>`}
      <div class="tk-foot">
        <button data-a="count_symbol">${GP.esc(tr('Count symbol...'))}</button>
        <button data-a="count_group">${GP.esc(tr('New count group...'))}</button>
        <button data-a="costed_takeoff">${GP.esc(tr('Costed takeoff...'))}</button>
        <button data-a="measure_summary">${GP.esc(tr('Summary...'))}</button>
        <button data-a="review_log">${GP.esc(tr('Report...'))}</button>
        <button data-a="qlink">${GP.esc(tr('Quantity Link...'))}</button>
        <button data-a="tool_legend">${GP.esc(tr('Legend on the sheet'))}</button>
      </div>`;
    box.addEventListener('click', async e => {
      const sb = e.target.closest('[data-scope]');
      if (sb) { S().set('takeoff_scope', sb.dataset.scope); return T.panel(app, el); }
      const a = e.target.closest('[data-a]');
      if (a) { app.run(a.dataset.a); return; }
      const mk = e.target.closest('[data-mk]');
      if (mk) {
        const g = t.counts[+mk.dataset.mk];
        if (!g) return;
        const r = await T.pick({ shape: g.shape, char: g.char, color: g.color, size: g.size });
        if (!r) return;
        const set = { shape: r.shape, char: r.char, symd: T.symdFor(r.shape), size: r.size };
        doc.pushUndo(tr('Count marker'));
        g.marks.forEach(m => { Object.assign(m.props, set); m.modified = new Date().toISOString(); });
        doc.updateMarkups(g.marks);
        T.panel(app, el);
        return;
      }
      const row = e.target.closest('[data-ci],[data-vi]');
      if (row && v) {
        const g = row.dataset.ci != null ? t.counts[+row.dataset.ci] : t.values[+row.dataset.vi];
        if (!g || !g.marks.length) return;
        const same = g.marks.filter(m => m.page === g.marks[0].page);
        if (same[0].page !== v.currentPage()) v.gotoPage(same[0].page);
        v.select(same.map(m => m.id));
        app.status(tr('{n} selected').replace('{n}', same.length));
      }
    });
    el.appendChild(box);
  };
})();
