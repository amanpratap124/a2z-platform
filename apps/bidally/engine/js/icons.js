/* Guava PDF icons: a two-tone line set on a 24 px grid.
 *
 * The base drawing is in the text colour; an olive accent shows what the command works on or
 * makes - the grip squares of the points you pick, the part a command removes (dashed), the
 * direction of a move. Strokes are 1.5 units wide with round ends, so they stay crisp at 16, 20
 * and 24 px.
 *
 * Each icon is a list of path pieces separated by "|". A first character marks how a piece is
 * drawn: none = base line, * = accent line, ~ = accent dashed, - = base dashed, # = base filled,
 * % = accent filled, ^ = tinted area. */
(function () {
  'use strict';
  // ---- small helpers that write path data
  const f = n => +n.toFixed(2);
  const C = (x, y, r) => `M${f(x - r)} ${f(y)}a${r} ${r} 0 1 0 ${f(2 * r)} 0a${r} ${r} 0 1 0 ${f(-2 * r)} 0`;
  const R = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}z`;
  const RR = (x, y, w, h, r) => `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
  const G = (x, y) => `%M${f(x - 1.6)} ${f(y - 1.6)}h3.2v3.2h-3.2z`;          // a grip square
  const D = (x, y, r = 1.3) => '%' + C(x, y, r);                              // an accent dot
  const B = (x, y, r = 1.2) => '#' + C(x, y, r);                              // a base dot
  const J = (...p) => p.join('|');
  // shared pieces
  const PAGE = 'M6 3h8l4 4v14H6z|M14 3v4h4';
  const PAGE_S = (x = 0, y = 0) => `M${5 + x} ${3 + y}h9l4 4v13H${5 + x}z|M${14 + x} ${3 + y}v4h4`;
  const LAYER = 'M12 4l8 4-8 4-8-4z|M4 12l8 4 8-4|M4 16l8 4 8-4';
  const BLOCK = 'M4 9l8-4 8 4v8l-8 4-8-4z|M4 9l8 4 8-4|M12 13v8';
  const SHEETS = 'M3 6h10v13H3z|M8 3h10v4';
  const P = {
    // ================================================================ file and general
    new: J(PAGE, '*M12 11v6M9 14h6'),
    open: 'M3 7V5h6l2 2h9v3|M3 7v12h15l3-9H6l-3 9',
    save: 'M5 4h11l3 3v13H5z|M8 4v5h7V4|*M8 20v-6h8v6',
    save_as: J('M5 4h11l3 3v7|M8 4v5h7V4|M5 4v16h8', '*M15 20l1-3 4-4 2 2-4 4z'),
    print: 'M7 8V4h10v4|M5 8h14a1 1 0 0 1 1 1v7h-3|M7 16H4V9a1 1 0 0 1 1-1|*M7 13h10v7H7z',
    close: 'M6 6l12 12M18 6L6 18',
    export: J('M14 4h5v5|*M19 4l-8 8', 'M17 14v5H5V7h5'),
    import: J('M10 14H5V5h14v9h-5', '*M12 9v12M8 17l4 4 4-4'),
    undo: 'M9 15l-5-5 5-5|M4 10h11a5 5 0 0 1 0 10h-4',
    redo: 'M15 15l5-5-5-5|M20 10H9a5 5 0 0 0 0 10h4',
    search: J(C(10.5, 10.5, 6), '*M15 15l5 5'),
    replace: J(C(9, 9, 5), 'M12.6 12.6l3 3', '*M14 19h7M18.5 16.5L21 19l-2.5 2.5'),
    copy: J('M9 9h11v11H9z', '*M15 9V4H4v11h5'),
    cut: J(C(6.5, 17.5, 2.5), C(17.5, 17.5, 2.5), '*M8.5 16L18 4M15.5 16L6 4'),
    paste: J('M8 5H5v16h14V5h-3', 'M9 3h6v4H9z', '*M9 12h6M9 16h4'),
    duplicate: J(R(4, 4, 11, 11), '*' + R(9, 9, 11, 11)),
    select_all: J('-M4 4h16v16H4z', '*M8 12l3 3 5-6'),
    del: 'M4 7h16|M9 7V4h6v3|M6 7l1 13h10l1-13|*M10 11v6M14 11v6',
    props: 'M4 7h16M4 17h16|*M9 4v6M15 14v6',
    settings: J(C(12, 12, 3), 'M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8'),
    help: J(C(12, 12, 9), '*M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7v.5', '%' + C(12, 17, 1)),
    chest: 'M3 9h18v10H3z|M8 9V6a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v3|*M3 13h18M10 12v2h4v-2',
    list: J('M9 6h11M9 12h11M9 18h11', B(5, 6), B(5, 12), B(5, 18)),
    thumbs: J(R(4, 4, 7, 7), R(13, 4, 7, 7), R(4, 13, 7, 7), '*' + R(13, 13, 7, 7)),
    pages: J('M9 3h9l3 3v12H9z', '*M6 6H3v15h12v-3'),
    pdflayers: LAYER,
    bookmarks: 'M6 3h12v18l-6-4-6 4z',
    lock: J(RR(5, 10, 14, 10, 1.5), 'M8 10V7a4 4 0 0 1 8 0v3', D(12, 15)),
    unlock: J(RR(5, 10, 14, 10, 1.5), 'M8 10V7a4 4 0 0 1 7.5-2', D(12, 15)),
    folder: 'M3 6h6l2 2h10v11H3z|*M3 11h18',
    ai: J('M11 4l1.6 4.4L17 10l-4.4 1.6L11 16l-1.6-4.4L5 10l4.4-1.6z', '*M18 14l.8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8z'),
    mcp: J('M9 3v5M15 3v5|M6 8h12v3a6 6 0 0 1-12 0z', '*M12 17v4'),
    studio: J(C(9, 8, 3), 'M3 20a6 6 0 0 1 12 0', '*' + C(17, 9, 2.5), '*M15 14.5a5 5 0 0 1 6 5'),
    join: J('M14 4h5v16h-5', '*M3 12h11M10 8l4 4-4 4'),
    invite: J(R(3, 6, 18, 13), 'M3 7l9 6 9-6', '*M17 3v6M14 6h6'),
    checkin: J('M3 6h6l2 2h10v11H3z', '*M12 11v6M9 14l3 3 3-3'),
    xlsx: J(R(4, 4, 16, 16), 'M4 10h16M4 15h16M10 4v16', '*M13 12.5l4 5M17 12.5l-4 5'),
    night: 'M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z',
    sun: J(C(12, 12, 4), 'M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5'),
    grid: J(R(4, 4, 16, 16), '-M9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16'),
    popout: J('M13 4h7v7', '*M20 4l-9 9', 'M17 14v6H4V7h6'),
    splitv: J(RR(3, 4, 18, 16, 1.5), '*M12 4v16'),
    splith: J(RR(3, 4, 18, 16, 1.5), '*M3 12h18'),
    splitg: J(RR(3, 4, 18, 16, 1.5), '*M12 4v16M3 12h18'),
    single: J(PAGE),
    scroll: J('M7 2h10v8H7z|M7 14h10v8H7z', '*M12 11v2'),
    fitw: J(PAGE_S(), '*M3 14h18M6 12l-3 2 3 2M18 12l3 2-3 2'),
    fitp: J(RR(4, 3, 16, 18, 1), '*M8 7h8v10H8z'),
    zoomin: J(C(10.5, 10.5, 6), 'M15 15l5 5', '*M10.5 8v5M8 10.5h5'),
    zoomout: J(C(10.5, 10.5, 6), 'M15 15l5 5', '*M8 10.5h5'),
    zoomw: J('-M4 4h11v9H4z', C(15, 15, 4), 'M18 18l3 3'),
    actual: J(R(3, 5, 18, 14), '*M7 10l2-1v6M15 10l2-1v6', B(12, 10.5, .9), B(12, 13.5, .9)),
    hand: 'M8 12V6a1.5 1.5 0 0 1 3 0v5|M11 11V4.5a1.5 1.5 0 0 1 3 0V11|M14 11V6a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7 6.5 6.5 0 0 1-5.4-2.9L2.5 14.5a1.5 1.5 0 0 1 2.4-1.8L8 15',
    select: J('M5 3l14 8.5-6.2 1.6L9.6 19z', '*M13 13l5 6'),
    pg_first: 'M7 5v14|M18 5l-8 7 8 7', pg_prev: 'M15 5l-7 7 7 7', pg_next: 'M9 5l7 7-7 7', pg_last: 'M17 5v14|M6 5l8 7-8 7',
    v_back: J('M10 7l-5 5 5 5', '*M5 12h14'), v_fwd: J('M14 7l5 5-5 5', '*M19 12H5'),
    collapse: 'M6 15l6-6 6 6', expand: 'M6 9l6 6 6-6',
    workspace: J(RR(3, 3, 8, 8, 1.5), RR(13, 3, 8, 8, 1.5), RR(3, 13, 8, 8, 1.5), '*' + RR(13, 13, 8, 8, 1.5)),
    more: J(B(5, 12, 1.4), B(12, 12, 1.4), B(19, 12, 1.4)),
    launcher: 'M7 17L17 7|M10 7h7v7',

    // ================================================================ markup
    highlight: J('M14 4l6 6-8 8H6v-6z', '*M3 21h9'),
    underline: J('M7 4v7a5 5 0 0 0 10 0V4', '*M5 21h14'),
    strikeout: J('M16 7a4 3 0 0 0-8 0c0 3 8 2 8 6a4 3 0 0 1-8 0', '*M4 12h16'),
    comment: J('M4 5h16v11H10l-5 4v-4H4z', '*M8 9h8M8 12.5h5'),
    note: J('M5 4h14v11l-5 5H5z', 'M14 20v-5h5', '*M8 8h8M8 11.5h5'),
    textbox: J(R(3, 5, 18, 14), '*M8 9h8M12 9v7'),
    callout: J(R(10, 4, 11, 9), '*M10 13l-6 7', '*M13 7.5h5M13 10h3'),
    rect: R(4, 6, 16, 12),
    ellipse: 'M12 6c5 0 9 2.7 9 6s-4 6-9 6-9-2.7-9-6 4-6 9-6z',
    cloud: 'M6 18a3 3 0 0 1-.5-6 4 4 0 0 1 4-5 4.5 4.5 0 0 1 8.5 1.5A3.5 3.5 0 0 1 18 18z',
    circle: C(12, 12, 8),
    polygon: 'M12 3l8.5 6.2-3.2 10H6.7L3.5 9.2z',
    line: J('M5 19L19 5', G(5, 19), G(19, 5)),
    arrow: J('M5 19L19 5', '*M10 5h9v9'),
    polyline: J('M3 18l5-9 6 6 7-11', G(3, 18), G(8, 9), G(14, 15), G(21, 4)),
    arc: J('M4 18a10 10 0 0 1 16 0', G(4, 18), G(12, 8.1), G(20, 18)),
    curve: 'M3 17c3-9 6-9 9-4s6 5 9-4',
    ink: J('M4 20c2-1 3-3 2-5s1-4 3-3 2 3 4 2 3-4 2-6', '*M14 4l3 3-6 6-3 1 1-3z'),
    mask: J('-' + R(4, 5, 16, 14), '^' + R(7, 8, 10, 8), R(7, 8, 10, 8)),
    stamp: J('M9 3h6v4l-1 5h-4L9 7z', 'M4 12h16v4H4z', '*M5 20h14'),
    image: J(R(3, 5, 18, 14), '*M3 17l5-5 4 4 3-3 6 6', D(16, 9)),
    attach: 'M17 8l-7.5 7.5a2.5 2.5 0 0 1-3.5-3.5L14 4a4 4 0 0 1 6 6l-8 8a5.5 5.5 0 0 1-8-8l6-6',
    eraser: J('M4 16l9-9 6 6-6 6H8z', '*M8 19h12', 'M10 10l6 6'),
    signature: J('M3 17c3-1 4-9 6-9s0 9 2 9 2-4 4-4 2 2 3 2 2-1 3-1', '*M3 21h18'),
    initials: J('M5 16V7l4 9V7', 'M13 7h5M15.5 7v9', '*M4 20h16'),
    date: J(RR(4, 5, 16, 15, 1.5), 'M4 10h16M8 3v4M16 3v4', '*M8 14h3v3H8z'),
    placeholder: J('-' + R(3, 7, 18, 10), '*M6 14c2-1 2-4 4-4s1 4 3 4 2-2 3-2'),
    redact: J('M4 6h16', '#M4 10h16v4H4z', 'M4 18h10'),
    edittext: J('M4 7V5h11v2M9.5 5v13M7.5 18h4', '*M15 20l.8-2.8L20 13l2 2-4.2 4.2z'),
    addtext: J('M5 7V5h11v2M10.5 5v14M8.5 19h4', '*M19 14v6M16 17h6'),
    erasecontent: J('-' + R(3, 4, 18, 16), '*M8 9l8 6M16 9l-8 6'),
    capture: J('M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4', '*' + C(12, 12, 3)),
    snapshot: J('M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4', '*M8 15l3-5 2 3 1-1.5 2 3.5z'),
    link: J('M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5', '*M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5'),
    crop: J('M6 2v16h16', 'M2 6h16v16', '-M6 6l12 12'),
    uncrop: J(R(4, 4, 16, 16), '~M8 2v6H2M16 22v-6h6'),
    autolink: J(C(7, 8, 4), 'M3 8h8', '*M11 9l6 6', '*M14 15h6v6h-6z'),
    watermark: J(PAGE, '*M8.5 16l7-7'),
    header: J(PAGE, '*M9 6.5h3M9 18h6'),
    background: J('^M6 3h8l4 4v14H6z', PAGE),
    ocr: J('M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4', '*M8 15l2.5-6L13 15M9 13h3M15 9v6h2'),
    compare: J(R(3, 4, 9, 14), '*' + R(12, 6, 9, 14), '-M12 4v14'),
    changes: J(PAGE, '*M8 15a2 2 0 0 1 1-3.6 2.5 2.5 0 0 1 4.6-.8 2 2 0 0 1 2 3 1.8 1.8 0 0 1-1 1.4H9a1.4 1.4 0 0 1-1-.1z'),
    convert: J(R(3, 4, 8, 8), '*M15 14h6v6h-6z', 'M14 4h3a3 3 0 0 1 3 3v3M18 8l2 2 2-2', 'M10 20H7a3 3 0 0 1-3-3v-3M6 16l-2-2-2 2'),
    stitch: J(R(2, 6, 9, 12), R(13, 6, 9, 12), '*M9 10h6M9 14h6'),
    flatten: J('M4 9l8-4 8 4-8 4z', '*M4 15l8 4 8-4'),
    summary: J(PAGE, '*M9 11h6M9 14h6M9 17h4'),
    // ---- added with the Foxit catch-up round: reports, archiving, size, voice, batch
    review_log: J(PAGE, '*M8 11h8M8 14.5h8M8 18h8', '*M12 11v7'),
    file_size: J(PAGE, '*M9 18v-3M12 18v-6M15 18v-4'),
    pdfa: J(PAGE, '*M9.5 18l2.5-7 2.5 7', '*M10.6 15.6h2.8'),
    web_page: J(C(10, 10, 6.5), 'M3.5 10h13M10 3.5c3 3.8 3 9.2 0 13', '*M17 16v5', '*M14.6 18.6L17 21l2.4-2.4'),
    batch: J('M4 6h9v13H4z', 'M9 3h8v3', '*M15 13.5h5', '*M18 11.5l2 2-2 2'),
    translate: J('M3.5 16l3-8 3 8', 'M4.7 13.3h4.6', 'M13 7.5h7.5', 'M17 7.5v2c0 3.4-1.8 5.8-4.5 7.5', '*M14.5 12.5c1.2 2.6 3.2 4.3 6 5'),
    read_aloud: J('#M4 10h3l4-3.5v11L7 14H4z', '*M14.5 9.5a4.5 4.5 0 0 1 0 5', '*M17.5 7a8.5 8.5 0 0 1 0 10'),
    find_pii: J(C(9, 8, 3.2), 'M3.5 19.5c0-3 2.5-5.2 5.5-5.2 1 0 1.9.2 2.7.6', '*' + C(16.2, 14.2, 3.4), '*M18.7 16.7l2.8 2.8'),
    form_rules: J(RR(5, 3, 14, 18, 2), 'M5 9h14', '*M8.5 12.5h3M8.5 16.5h3', '*M14 12.5h2.5M14 16.5h2.5', '*M9.5 5.5h5'),
    form_check: J(RR(5, 3, 14, 18, 2), 'M5 9h14', '*M8.5 14.5l2.5 2.5 4.5-5'),
    viewports: J('M3 4h18v16H3z', '*M5 6h7v6H5z', 'M14 6h5v4h-5z', 'M5 14h14', 'M5 17h8'),
    page_groups: J('M3 5h7v6H3z', 'M14 5h7v6h-7z', 'M3 15h7v4H3z', '*M14 15h7v4h-7z'),
    sheet_index: J('M4 4h16v16H4z', 'M9 4v16', '*M11.5 8.5h6M11.5 12h6M11.5 15.5h3.5', B(6.5, 8.5), B(6.5, 12), B(6.5, 15.5)),
    // ---- batch A: scripts, spelling, preflight, field recognition, OCR review
    preflight: J(PAGE, '*M8.5 14.5l2 2 4-4.5', '*M9 10.5h6'),
    spell: J('M3.5 15l3.5-9 3.5 9', 'M4.9 12.2h4.2', '*M13.5 15.5l2 2 4.5-5'),
    rewrite: J('M4 18.5h9', '*M13.5 5.5l3.5 3.5-7 7H6.5v-3.5z', '*M16 3.5l1.6 1.6'),
    form_detect: J(RR(4, 4, 16, 16, 2), 'M4 10h16', '*M7.5 14h5', '*' + C(16, 15, 2.6), '*M17.9 16.9l2.1 2.1'),
    ocr_review: J(PAGE, '*M8.5 12.5h3.5M8.5 16h2', '*' + C(15.5, 14.5, 3), '*M17.6 16.6l2.4 2.4'),
    macro_record: J(C(12, 12, 7.5), '%' + C(12, 12, 3.4)),
    macros: J(C(12, 12, 8), '*M10 8.5l6 3.5-6 3.5z'),
    // ---- batch B: sets, VisualSearch, spaces, Quantity Link, site photos
    set_new: J('M4 7h11v13H4z', 'M7 4h11v13', '*M18.5 17.5v5M16 20h5'),
    set_slip: J('M4 6h11v14H4z', '*M9 3h11v14H9z', '*M12 9.5h5M12 12.5h5'),
    set_panel: J('M4 4h16v16H4z', 'M9 4v16', '*M11.5 8h6M11.5 11.5h6M11.5 15h6'),
    set_log: J('M5 3h14v18H5z', '*M8 8h8M8 11.5h8M8 15h5', '*M15.5 15l1.2 1.2 2.3-2.4'),
    set_combine: J('M4 5h7v9H4z', 'M13 5h7v9h-7z', '*M12 17v4M9.5 18.5L12 21l2.5-2.5'),
    vsearch: J('-M3.5 3.5h7v7h-7z', '*' + C(15.5, 15.5, 4.2), '*M18.5 18.5L21 21', B(7, 7, 1.6)),
    space_make: J('-M3.5 5.5h17v13h-17z', '*M8 12h8M12 8v8'),
    spaces: J('-M3.5 4h10v8h-10z', '-M10.5 12h10v8h-10z', '*M7 8h3M14 16h3'),
    qlink: J('M3.5 5h9v14h-9z', 'M3.5 9.5h9M3.5 14h9M8 5v14', '*M14.5 12h6', '*M18 9.5l2.5 2.5-2.5 2.5'),
    photo_add: J(RR(3, 6, 15, 12, 2), 'M8 6l1.5-2.5h4L15 6', C(10.5, 12, 3), '*M19.5 4v5M17 6.5h5'),
    status: J(C(12, 12, 8), '*M8 12l3 3 5-6'),
    next_mk: J('M6 5l7 7-7 7', '*M16 5v14'), prev_mk: J('M18 5l-7 7 7 7', '*M8 5v14'),

    // ================================================================ measuring
    scale: J('M3 17L17 3l4 4L7 21z', '*M7 13l2 2M10 10l1.5 1.5M13 7l2 2'),
    m_calibrate: J('M4 18h16', 'M4 15v6M20 15v6', '*M7 9l5-5 5 5M12 4v10'),
    precision: J('M4 18h.01', '*M8 18V9l-2 1|*M12 18V9l2 0 0 0|*M12 9h3a2 2 0 0 1 0 4h-1a2 2 0 0 0-2 2v3h5'),
    m_length: J('M4 10v8M20 10v8|M4 14h16', '*M7 12l-3 2 3 2M17 12l3 2-3 2', 'M9 7h6'),
    m_poly: J('M3 18l6-9 6 5 6-8', G(3, 18), G(9, 9), G(15, 14), G(21, 6)),
    m_area: J('M4 18l2-12 13 2-2 11z', '^M4 18l2-12 13 2-2 11z', G(4, 18), G(6, 6), G(19, 8), G(17, 19)),
    m_perimeter: J('~M4 18l2-12 13 2-2 11z', G(4, 18), G(6, 6), G(19, 8), G(17, 19)),
    m_volume: J('M4 8l8-4 8 4v9l-8 4-8-4z', 'M4 8l8 4 8-4M12 12v9', '*M20 8v9'),
    m_angle: J('M4 19h16M4 19L15 5', '*M10 19a6 6 0 0 0-2.3-4.7'),
    m_radius: J(C(12, 12, 8), B(12, 12, 1.1), '*M12 12l6-5'),
    m_diameter: J(C(12, 12, 8), '*M6.3 17.7L17.7 6.3'),
    m_between: J('M4 4v16M20 4v16', '*M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3'),
    m_count: J(C(7, 7, 2.5), C(17, 7, 2.5), C(7, 17, 2.5), '*' + C(17, 17, 2.5), '*M15.8 17l.9.9 1.6-1.8'),
    m_room: J('M3 3h18v18H3z|M3 14h7M14 3v6', '%M3.8 14.8h5.4v5.4H3.8zM14.8 3.8h5.4v5.4h-5.4z'),
    dfill: J('M3 3h18v18H3z|M3 12h9V3', '%M12.8 3.8h7.4v16.4H3.8v-7.4h9z'),
    legend: J('M3 4h18v16H3z|M3 8h18', '%M5.5 11h3v2h-3zM5.5 15h3v2h-3z', 'M10.5 12h8M10.5 16h8'),
    table: J('M3 4h18v16H3z', '*M3 8.5h18M3 13h18M3 17.5h18M9 8.5V20M15 8.5V20', '%M3.5 4.5h17v3.5h-17z'),
    seq: J('M4 6h3M5.5 4.5V9|M4 13h3l-3 4h3', 'M10 7h10M10 15h10', '%M18 19l2-2-2-2'),
    unflatten: J(PAGE, '*M8 15l4-4 4 4M12 11v7'),
    xhair: J('M12 3v18M3 12h18', '%M9 9h6v6H9z'),
    takeoff: J('M5 3h14v18H5z', 'M8 7.5h8', '*M8.2 11.8l1.3 1.3 2.4-2.7M8.2 16.3l1.3 1.3 2.4-2.7', '*M14 12.5h2.5M14 17h2.5'),
    symbols: J(C(7.5, 7.5, 3), 'M14 4.5h5.5V10H14z', '*M7.5 13.5l3.2 6h-6.4z', '*M14.2 14h5.5v5.5h-5.5z'),
    segs: J('M3 16h18', 'M3 12.5v7M9 12.5v7M15 12.5v7M21 12.5v7', '*M5 9h2M11 9h2M17 9h2'),
    count_group: J(C(7, 7, 2.5), C(7, 17, 2.5), C(17, 7, 2.5), '*M17 14.2v5.6M14.2 17h5.6'),
    lasso: J('M12 4c5 0 9 2.2 9 5s-4 5-9 5-9-2.2-9-5 4-5 9-5z', '*M7 13.5c-1 1.5-1 3.5 1 4.5s2 2.5 0 3'),
    ink_hl: J('M14 4l6 6-8 8H6v-6z', '%M4 20h16v1.5H4z'),
    cutout: J('M3 3h18v18H3z', '*M9 9h6v6H9z'),
    m_roomlf: J('M3 3h18v18H3z', '*M3 3h18v18H3z'),

    // ================================================================ forms
    field: J(RR(3, 7, 18, 10, 1.5), '*M7 10v4'),
    check: J(RR(4, 4, 16, 16, 2), '*M8 12l3 3 5-6'),
    radio: J(C(12, 12, 8), '%' + C(12, 12, 3.5)),
    combo: J(RR(3, 7, 18, 10, 1.5), 'M15 7v10', '*M17 11l1.5 1.5L20 11'),
    sign_field: J('-' + R(3, 7, 18, 10), '*M6 14c2-1 2-4 4-4s1 4 3 4 2-2 3-2'),
    init_field: J('-' + R(3, 7, 18, 10), '*M8 15V9l3 6V9M14 9h4M16 9v6'),
    hl_fields: J(RR(3, 5, 18, 6, 1), '^' + RR(3, 14, 18, 6, 1), '*' + RR(3, 14, 18, 6, 1)),
    next_field: J(RR(3, 7, 12, 10, 1.5), '*M17 9l3 3-3 3'),

    // ================================================================ pages
    rotl: J('M8 4L4 8l4 4', 'M4 8h9a7 7 0 1 1-7 7', '*M14 11v8M10 15h8'.slice(0, 0) || 'M4 8h0'),
    rotr: J('M16 4l4 4-4 4', 'M20 8h-9a7 7 0 1 0 7 7'),
    page_insert: J(PAGE, '*M12 11v6M9 14h6'),
    page_insert_pdf: J('M10 3h7l3 3v12H10z', '*M3 12h9M8 8l4 4-4 4'),
    page_delete: J(PAGE, '*M9 12l6 6M15 12l-6 6'),
    page_extract: J(PAGE, '*M12 18v-8M9 13l3-3 3 3'),
    combine: J('M3 4h7v9H3zM14 4h7v9h-7z', '*M6.5 13v3h11v-3M12 16v5'),
    from_images: J(R(3, 3, 12, 10), 'M3 11l3-3 3 3 2-2 4 4', '*M15 9h4l2 2v10H9v-5'),
    labels: J('M3 12V4h8l10 10-8 8z', '*' + C(7.5, 8.5, 1.5)),
    split_doc: J('M4 3h7v18H4zM13 3h7v18h-7z', '~M12 2v20'),
    move_up: J(PAGE, '*M12 18v-8M9 13l3-3 3 3'), move_down: J(PAGE, '*M12 10v8M9 15l3 3 3-3'),
    dup_pages: J('M9 3h9l3 3v12H9z', '*M6 6H3v15h12v-3'),

    // ================================================================ signing and security
    shield: J('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', '*M8.5 12l2.5 2.5 4.5-5'),
    sanitize: J('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', '*M9 9l6 6M15 9l-6 6'),
    digisign: J(R(3, 4, 18, 13), 'M7 9h7M7 12h4', '*' + C(16, 15, 2.5), '*M14.5 17l-1 4 2.5-1.2L18.5 21l-1-4'),
    search_redact: J(C(10, 10, 6), 'M14.5 14.5l5.5 5.5', '#M7 9h6v2H7z'),
    apply_redact: J('#M4 6h16v4H4z', '*M8 16l3 3 6-6'),
    multi_sign: J('M3 8c2-1 2-4 4-4s1 4 2 4 2-1 2-1', 'M3 15c2-1 2-4 4-4s1 4 2 4 2-1 2-1', '*M14 6h7M14 13h7M14 20h7'),

    // ================================================================ CAD: draw
    c_line: J('M5 19L19 5', G(5, 19), G(19, 5)),
    c_pline: J('M3 18l5-9 6 6 7-11', G(3, 18), G(8, 9), G(14, 15), G(21, 4)),
    c_rect: J(R(4, 6, 16, 12), G(4, 18), G(20, 6)),
    c_circle: J(C(12, 12, 8), G(12, 12), '*M12 12h8'),
    c_arc: J('M4 18a10 10 0 0 1 16 0', G(4, 18), G(12, 8.1), G(20, 18)),
    c_ellipse: J('M12 6c5 0 9 2.7 9 6s-4 6-9 6-9-2.7-9-6 4-6 9-6z', G(12, 12), '*M12 12h9'),
    c_ngon: J('M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z', G(12, 12), '*M12 12l7.8-4.5'),
    c_spline: J('M3 18c3-12 8-12 9-6s6 6 9-6', G(3, 18), G(12, 12), G(21, 6)),
    c_hatch: J(R(3, 4, 18, 16), '*M3 10l6-6M3 16l12-12M5 20L21 4M11 20l10-10M17 20l4-4'),
    c_xline: J('M2 20L22 4', G(9, 14.4), G(15, 9.6)),
    c_ray: J('*M5 17L22 5', 'M5 17L2 19', G(5, 17)),
    c_point: J(C(12, 12, 6), '*M12 3v4M12 17v4M3 12h4M17 12h4', '%' + C(12, 12, 1.6)),
    c_donut: J(C(12, 12, 8.5), '#' + 'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zm0 4.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'),
    c_cloud: J('M7 18a3 3 0 0 1-.5-6 4 4 0 0 1 4-5 4.5 4.5 0 0 1 8.5 1.5A3.5 3.5 0 0 1 19 18z', G(5, 20), G(21, 5)),
    // ================================================================ CAD: text and dimensions
    c_dtext: J('M5 7V5h12v2M11 5v13M9 18h4', G(5, 20)),
    c_mtext: J(R(3, 4, 18, 16), 'M7 9h10M7 13h10M7 17h6', G(3, 4), G(21, 20)),
    c_leader: J('M4 20l7-7h9', '%M4 20l1-4 3 3z', '*M12 10h8M12 7h5'),
    d_linear: J('M4 8v12M20 8v12', '*M4 12h16', '*M7 10l-3 2 3 2M17 10l3 2-3 2', 'M10 7h4'),
    d_aligned: J('M4 16L16 4M8 20L20 8', '*M5 13l9-9|*M7 6.5L5 13l6.5-2'.split('|')[0], '*M6 15L15 6', 'M3 14l4 4M14 3l4 4'),
    d_angular: J('M4 19h16M4 19L16 6', '*M13 19a9 9 0 0 0-3-6.8', '*M14 16l-1 3-2-2'),
    d_radius: J(C(12, 12, 8), B(12, 12, 1.1), '*M12 12l5.7-5.7', '*M15 7h3v3'),
    d_dia: J(C(12, 12, 8), '*M6.3 17.7L17.7 6.3', '*M15 6h3v3M9 18H6v-3'),
    d_cont: J('M3 7v13M11 9v11M20 9v11', '*M3 13h17', '*M5.5 11.5L3 13l2.5 1.5M8.5 11.5L11 13l-2.5 1.5M13.5 11.5L11 13l2.5 1.5M17.5 11.5L20 13l-2.5 1.5'),
    d_base: J('M3 5v16M11 10v11M20 14v7', '*M3 9h8M3 17h17', '*M5.5 7.5L3 9l2.5 1.5M5.5 15.5L3 17l2.5 1.5'),
    d_smart: J('M4 9v11M20 9v11', '*M4 13h16', 'M9 5h6M12 5v4'),
    // ================================================================ CAD: modify
    cm_move: J('-' + R(3, 3, 8, 8), R(13, 13, 8, 8), '*M7 7l10 10M12 17h5v-5'),
    cm_copy: J(R(3, 3, 8, 8), R(13, 13, 8, 8), '*M7 7l10 10M12 17h5v-5'),
    cm_rotate: J('-' + R(5, 9, 10, 10), 'M12 4l6 3-3 6-6-3z', '*M4 9a8 8 0 0 1 8-6M10 1.5L12 3l-2 1.8'),
    cm_scale: J(R(3, 13, 8, 8), '-' + R(3, 5, 16, 16), '*M11 13l8-8M14 5h5v5'),
    cm_mirror: J('M4 6v12l6-6z', '*M14 6v12l6-6z'.replace('l6-6', 'l6-6'), '-M12 3v18'),
    cm_offset: J('M3 20c4-9 9-14 18-16', '*M3 14c3-6 7-9.5 13-10.5'),
    cm_trim: J('M8 3v18', 'M3 12h5', '~M8 12h13', '*M14 9l-3 6'),
    cm_extend: J('M20 3v18', 'M3 12h8', '~M11 12h9', '*M15 9l3 3-3 3'),
    cm_fillet: J('M4 20V12', 'M12 4h8', '*M4 12a8 8 0 0 1 8-8', '-M4 12V4h8'),
    cm_chamfer: J('M4 20V11', 'M13 4h7', '*M4 11l9-7', '-M4 11V4h9'),
    cm_explode: J('M9 9h6v6H9z', '*M12 4V2M12 22v-2M4 12H2M22 12h-2M6 6L4.5 4.5M18 6l1.5-1.5M6 18l-1.5 1.5M18 18l1.5 1.5'),
    cm_join: J('M3 12h7', 'M14 12h7', '*M10 12h4', G(10, 12), G(14, 12)),
    cm_array: J(R(3, 3, 5, 5), '*' + R(10, 3, 5, 5), '*' + R(17, 3, 4, 5), '*' + R(3, 10, 5, 5), '*' + R(10, 10, 5, 5), '*' + R(17, 10, 4, 5), '*' + R(3, 17, 5, 4), '*' + R(10, 17, 5, 4), '*' + R(17, 17, 4, 4)),
    cm_arrayp: J('-' + C(12, 12, 7), R(10.5, 3, 3, 3), '*' + R(17.5, 10.5, 3, 3), '*' + R(10.5, 18, 3, 3), '*' + R(3.5, 10.5, 3, 3), B(12, 12, 1)),
    cm_arraypath: J('-M3 19c4-12 14-12 18 0', R(3, 14, 3, 3), '*' + R(10.5, 7.5, 3, 3), '*' + R(18, 14, 3, 3)),
    cm_stretch: J('M4 7h7v10H4z', '-M11 7h9v10h-9', '*' + R(10, 4, 11, 16).replace('z', 'z'), '*M14 12h5M17 10l2 2-2 2'),
    cm_break: J('M3 12h6M15 12h6', '~M9 12h6', G(9, 12), G(15, 12)),
    cm_brp: J('M3 12h8M13 12h8', G(12, 12), '*M12 6v3M12 15v3'),
    cm_erase: J('-' + R(4, 6, 16, 12), '*M9 9l6 6M15 9l-6 6'),
    cm_match: J('M14 4l6 6-8 8H6v-6z', '*M3 21l4-4', 'M10 8l6 6'),
    cm_lengthen: J('M3 12h12', '~M15 12h6', G(3, 12), '*M18 9l3 3-3 3'),
    cm_align: J('-' + R(3, 12, 7, 7), 'M14 3l7 4-4 7-7-4z', '*M6.5 12l7-6M10 15.5l7-4.5'),
    cm_blend: J('M3 18h5M16 6h5', '*M8 18c6 0 4-12 8-12', G(8, 18), G(16, 6)),
    cm_divide: J('M3 12h18', '%' + C(7.5, 12, 1.6), '%' + C(12, 12, 1.6), '%' + C(16.5, 12, 1.6), 'M3 9v6M21 9v6'),
    cm_measure: J('M3 16h18', 'M3 12v8', '*M8 16v-4M13 16v-4M18 16v-4', '%' + C(8, 16, 1.3), '%' + C(13, 16, 1.3), '%' + C(18, 16, 1.3)),
    cm_overkill: J('M4 8h12', '~M8 14h12', 'M4 14h4', '*M17 4l-3 16'),
    cm_pedit: J('M3 18l5-8 5 4 6-9', G(8, 10), G(13, 14), '*M15 18l4-4 2 2-4 4h-2z'),
    cm_reverse: J('M4 9h14', '*M15 6l3 3-3 3', 'M20 15H6', '*M9 12l-3 3 3 3'),
    cm_order: J(R(3, 3, 11, 11), '^' + R(10, 10, 11, 11), R(10, 10, 11, 11)),
    cm_group: J('-' + R(2, 2, 20, 20), R(5, 5, 6, 6), R(13, 13, 6, 6), '*' + C(16, 8, 3)),
    cm_ungroup: J(R(4, 4, 7, 7), R(13, 13, 7, 7), '~M2 2h20v20H2z'),
    cm_oops: J('M9 14l-5-5 5-5', 'M4 9h11a5 5 0 0 1 0 10h-4', '*M13 13l4 4M17 13l-4 4'.slice(0, 0) || 'M4 9h0'),
    cm_cmove: J('-' + R(3, 3, 9, 9), '#M4 4h7v2H4zM4 8h5v2H4z', '*M8 12l9 9M12 21h5v-5'),
    cm_ccopy: J(R(3, 3, 9, 9), '#M4 4h7v2H4zM4 8h5v2H4z', '*M8 12l9 9M12 21h5v-5'),
    cm_cmd: J(RR(2, 5, 20, 14, 2), '*M6 10l3 2-3 2', 'M11 15h6'),
    cad: J(R(3, 3, 7, 18), 'M6.5 7h.01M6.5 12h.01M6.5 17h.01', '*M14 6l7 0M14 12h7M14 18h4'),
    // ================================================================ CAD: inquiry
    c_dist: J('M4 18L18 6', G(4, 18), G(18, 6), '*M8 6h-3v3'),
    c_id: J('M4 12h16M12 4v16', '%' + C(12, 12, 2), '*M15 7h4'),
    c_list: J(R(4, 3, 16, 18), 'M8 8h8M8 12h8M8 16h5', '*M15 16l1.5 1.5L19 15'),
    // ================================================================ layers
    cm_layers: LAYER,
    lay_cur: J(LAYER.split('|')[0], 'M4 12l8 4 8-4|M4 16l8 4 8-4', '%M10 6.5l2-1 2 1-2 1z'),
    lay_mcur: J(LAYER, '*M18 2v5M15.5 4.5h5'),
    lay_match: J(LAYER, '*M16 3l5 0-2 2'),
    lay_off: J(LAYER, '*M3 3l18 18'),
    lay_on: J(LAYER, '%' + C(19, 5, 2.5)),
    lay_iso: J('-M12 4l8 4-8 4-8-4z', '-M4 16l8 4 8-4', '*M4 12l8 4 8-4'),
    lay_uniso: J(LAYER, '*M18 2a3 3 0 1 1-2 5'),
    lay_lock: J('M12 3l8 4-8 4-8-4z|M4 11l8 4 4-2', '*' + R(15, 15, 7, 6), '*M16.5 15v-2a2 2 0 0 1 4 0v2'),
    lay_unlock: J('M12 3l8 4-8 4-8-4z|M4 11l8 4 4-2', '*' + R(15, 15, 7, 6), '*M16.5 15v-2a2 2 0 0 1 3.8-.8'),
    // ================================================================ blocks and references
    cm_block: J(BLOCK, G(4, 17)),
    cm_insert: J(BLOCK, '*M21 3l-6 6M15 5v4h4'),
    cm_wblock: J('M4 9l8-4 8 4v4M4 9l8 4 8-4M12 13v8M4 9v8l8 4', '*M16 21h6M19 15v6M16.5 18.5L19 21l2.5-2.5'),
    cm_attdef: J(BLOCK.split('|')[0], '*M8 12h8M8 15h5'),
    cm_attedit: J(BLOCK.split('|')[0], '*M14 18l.6-2.4 4.5-4.6 1.8 1.8-4.5 4.6z'),
    cm_bcount: J(BLOCK, '%' + C(19, 5, 3.3), '#M18.4 3.6h1.2v2.8'),
    cm_dx: J(R(3, 4, 18, 16), 'M3 9h18M9 4v16', '*M12 13h6M12 16h4'),
    cm_xref: J(SHEETS, '*M14 10h7v11h-7z', '*M10 13h4'),
    xr_manage: J(SHEETS, '*M15 11h6M15 15h6M15 19h6'),
    xr_clip: J(SHEETS, '*M6 9h11v11H6z'.replace('h11v11H6z', 'v10h10'), '*M16 19V9H6'),
    xr_bind: J(SHEETS, '*M11 14l4 4 6-7'),
    // ================================================================ hatch
    c_hatchedit: J(R(3, 4, 14, 14), 'M3 10l6-6M3 16l12-12M9 18l8-8', '*M15 21l.6-2.6 4.6-4.6 2 2-4.6 4.6z'),
    // ================================================================ constraints
    cn_h: J('M3 12h18', G(3, 12), G(21, 12), '*M9 16h6'),
    cn_v: J('M12 3v18', G(12, 3), G(12, 21), '*M16 9v6'),
    cn_par: J('M4 18L14 4M10 20L20 6', '*M7 9l2 1.5M13 13l2 1.5'),
    cn_per: J('M4 20h16M10 20V4', '*M10 15h5v5'),
    cn_col: J('M2 16L10 8', 'M14 4L22 -4'.replace('-4', '0'), '~M10 8l4-4', G(10, 8), G(14, 4)),
    cn_coi: J('M3 20l9-8M12 12l9-7', '%' + C(12, 12, 2.4)),
    cn_eq: J('M4 6h10M10 18h10', '*M8 11h8M8 14h8'),
    cn_fix: J('M4 20l7-7', G(12, 12), '*M15 9l-3 3M17 3l4 4-6 6-4-4z'),
    cn_con: J(C(12, 12, 8.5), C(12, 12, 4), '%' + C(12, 12, 1.4)),
    cn_gc: J('M4 18L18 4', '*M14 4h4v4', G(4, 18), '*M4 13v5h5'),
    cn_auto: J('M4 19L12 5l8 14z', '*M17 3l1 2.3 2.3.7-2.3.7L17 9l-.7-2.3L14 6l2.3-.7z'),
    cn_dl: J('M4 10v10M20 10v10', '*M4 14h16', 'M8 4h8v4H8z', '*M10.5 6h3'),
    cn_dh: J('M4 9v11M20 9v11', '*M4 15h16M7 13l-3 2 3 2M17 13l3 2-3 2', 'M9 4h6v3H9z'),
    cn_dv: J('M9 4h11M9 20h11', '*M15 4v16M13 7l2-3 2 3M13 17l2 3 2-3', 'M3 9h3v6H3z'),
    cn_da: J('M3 15L15 3M9 21L21 9', '*M6 18L18 6', 'M15 14l3 3-2 2-3-3z'),
    cn_dr: J(C(12, 12, 8), '*M12 12l5.7-5.7', '%' + C(12, 12, 1.2), 'M4 21h5'),
    cn_dd: J(C(12, 12, 8), '*M6.3 17.7L17.7 6.3', 'M15 21h5'),
    cn_dan: J('M4 19h16M4 19L16 6', '*M12 19a8 8 0 0 0-2.4-5.8', 'M17 12h4'),
    cn_param: J('M4 6h16M4 12h16M4 18h16', '%' + C(8, 6, 1.8), '%' + C(15, 12, 1.8), '%' + C(10, 18, 1.8)),
    cn_del: J('M4 18L18 4', G(4, 18), G(18, 4), '*M13 13l6 6M19 13l-6 6'),
    cn_show: J('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z', '*' + C(12, 12, 3)),
    // ================================================================ drafting aids (status bar)
    osnap: J(R(7, 7, 10, 10), '*M2 12h5M17 12h5M12 2v5M12 17v5'),
    ortho: J('M5 4v15h15', '*M5 4l-2 3M5 4l2 3M20 19l-3-2M20 19l-3 2'),
    polar: J('M4 20h16', 'M4 20L18 6', '~M4 20L11 4', '*M10 20a6 6 0 0 0-1.8-4.2'),
    otrack: J('-M3 12h18M12 3v18', '%' + C(12, 12, 1.8), 'M16 6l2 2 3-3'),
    dyn: J(R(3, 8, 11, 8), '*M6 11h5M6 13.5h3', 'M17 5l4 4-6 6'),
    grips: J('M5 19L19 5', '%M3.4 17.4h3.2v3.2H3.4zM17.4 3.4h3.2v3.2h-3.2z', '*' + R(10.4, 10.4, 3.2, 3.2)),
    trim_mode: J('M8 3v18M3 12h5', '~M8 12h13', '*M16 6l2.5 2.5L21 4'),
    regen: J('M20 11a8 8 0 1 0-2.3 5.7', '*M20 4v7h-7'),
    // ================================================================ arrange
    front: J(R(3, 3, 11, 11), '%' + R(10, 10, 11, 11)),
    back: J('%M3 3h11v7h-4v4H3z', R(10, 10, 11, 11)),
    align_l: J('*M4 3v18', 'M7 6h10v4H7zM7 14h6v4H7z'), align_c: J('*M12 3v18', 'M6 6h12v4H6zM8 14h8v4H8z'), align_r: J('*M20 3v18', 'M7 6h10v4H7zM11 14h6v4h-6z'),
    align_t: J('*M3 4h18', 'M6 7h4v10H6zM14 7h4v6h-4z'), align_m: J('*M3 12h18', 'M6 6h4v12H6zM14 8h4v8h-4z'), align_b: J('*M3 20h18', 'M6 7h4v10H6zM14 11h4v6h-4z'),
    dist_h: J('M3 4v16M21 4v16', '*M8 8h3v8H8zM13 8h3v8h-3z'), dist_v: J('M4 3h16M4 21h16', '*M8 8h8v3H8zM8 13h8v3H8z'),
    group: J('-' + R(2, 2, 20, 20), R(5, 5, 6, 6), R(13, 13, 6, 6)),
  };
  // the names the app has always used for some of these
  Object.assign(P, {
    ellipse_t: P.ellipse, rotl: J('M8 4L4 8l4 4', 'M4 8h9a7 7 0 1 1-7 7'), cm_oops: J('M9 14l-5-5 5-5', 'M4 9h11a5 5 0 0 1 0 10h-4', '*M14 4l4 4M18 4l-4 4'),
    new_page: P.page_insert, insert_pdf: P.page_insert_pdf, page_del: P.page_delete, page_ext: P.page_extract,
    lockic: P.lock, security: P.shield, cn_par2: P.cn_param, cn_dim: P.cn_dl, d_aligned: J('M4 15L15 4M9 20L20 9', '*M6 18L18 6', '*M15 6h3v3M9 18H6v-3'),
    cm_unlock: P.lay_unlock, cm_layoff: P.lay_off, cm_layiso: P.lay_iso, cm_xclip: P.xr_clip,
    m_count2: P.m_count, f_sign: P.sign_field, f_initials: P.init_field, layers: P.pdflayers,
  });
  // rewrite the stray drafts above into their final form
  P.cm_mirror = J('M4 6v12l6-6z', '*M20 6v12l-6-6z', '-M12 3v18');
  P.cm_stretch = J('M3 7h8v10H3z', '-M11 7h4', '*M11 7h9v10h-9', '*M14 12h4M16.5 10l2 2-2 2');
  P.xr_clip = J(SHEETS, '*M7 10h10v10', '*M17 10H7v10');
  P.cn_col = J('M2 17l7-7', 'M15 7l7-7'.replace('7-7', '5-5'), '~M9 10l6-3', G(9, 10), G(15, 7));
  P.precision = J(R(3, 13, 18, 7), 'M6 13v3M9 13v2M12 13v3.5M15 13v2M18 13v3', '*M12 3v7M9.5 7.5L12 10l2.5-2.5');
  P.c_donut = J(C(12, 12, 8.5), C(12, 12, 4), '^M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zm0 4.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', G(12, 12));
  P.d_aligned = J('M3 13L13 3', '-M13 3l6 6M3 13l6 6', '*M8 17.5L17.5 8', '*M8 14v3.5h3.5M17.5 11.5V8H14');
  P.d_aligned = P.d_aligned;
  // cloud storage
  const CLOUD = 'M7 18.5h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9.8 4.4 4.4 0 0 0 7 18.5z';
  P.cloud_open = J(CLOUD, '*M12 17v-6M9.5 13.5L12 11l2.5 2.5');
  P.cloud_save = J(CLOUD, '*M12 10.5v6M9.5 14L12 16.5 14.5 14');
  P.cloud_accounts = J(CLOUD, '*' + C(12, 13.5, 1.8), '*M9 17.5a3 3 0 0 1 6 0');
  P.cloud_link = J(CLOUD, '*M10.5 14.5l3-3', '*M11.5 11.5l.8-.8a1.6 1.6 0 0 1 2.3 2.3l-.8.8', '*M12.5 14.5l-.8.8a1.6 1.6 0 0 1-2.3-2.3l.8-.8');
  P.file = PAGE;
  P.sync = J('M5 9a7 7 0 0 1 12.5-3.5L20 8M20 4v4h-4', 'M19 15a7 7 0 0 1-12.5 3.5L4 16M4 20v-4h4');
  P.clock = J(C(12, 12, 8.5), 'M12 7.5V12l3 2');
  P.shapes = J('M4 20l4.5-8 4.5 8z', C(16.5, 8, 4), '*M13 13h7v7h-7z');
  P.pen = J('M4 20c3-1 4-4 7-7l6-6 2 2-6 6c-3 3-6 4-7 7z');
  P.contrast = J(C(12, 12, 8), '*M12 4a8 8 0 0 1 0 16z');
  P.brightness = J(C(12, 12, 3.6), 'M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6');
  P.weights = J('M5 19L19 5', '*M5 14l9-9', 'M9.5 19.5L19.5 9.5');
  P.customize = J('M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1', '*' + C(15, 6, 2), '*' + C(9, 12, 2), '*' + C(17, 18, 2));
  P.tool_settings = J('M14.5 4.5l5 5-9.5 9.5H5v-5z M12.5 6.5l5 5', '*' + C(18, 18, 2.2));
  window.GP.ICONS = P;
  window.GP.icon = function (name, size = 18) {
    const d = P[name];
    if (!d) return `<span class="ic-txt">${(name || '?').slice(0, 2)}</span>`;
    let s = '';
    for (const piece of d.split('|')) {
      if (!piece || piece === 'M4 8h0' || piece === 'M4 9h0') continue;
      const k = piece[0];
      const cls = k === '*' ? 'a' : k === '~' ? 'a d' : k === '-' ? 'd' : k === '#' ? 'bf' : k === '%' ? 'af' : k === '^' ? 'tf' : '';
      const p = cls ? piece.slice(1) : piece;
      s += `<path${cls ? ` class="${cls}"` : ''} d="${p}"/>`;
    }
    return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${s}</svg>`;
  };
})();
