/* The application window:
 * menu bar, ribbon, document tabs, side panels, status bar, tools and keyboard shortcuts. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;

  const TOOLS = [
    ['select', tr('Select'), 'V', tr('Select: drag across text to select it (Ctrl+C copies); click an annotation to move, resize or restyle it (V)')],
    ['hand', tr('Hand'), 'H', tr('Pan the page (H)')],
    ['edittext', tr('Edit text'), 'Ctrl+E', tr('Edit existing text: click a line of text (Ctrl+E)')],
    ['highlight', tr('Highlight'), 'Ctrl+Shift+H', tr('Highlight text')],
    ['underline', tr('Underline'), 'Ctrl+Shift+U', tr('Underline text')],
    ['strikeout', tr('Strike'), 'Ctrl+Shift+X', tr('Strike out text (Ctrl+Shift+X)')],
    ['comment', tr('Comment'), 'C', tr("Comment on text: select text, it's highlighted with a note (C)")],
    ['note', tr('Note'), 'N', tr('Sticky note: click where it should go (N)')],
    ['textbox', tr('Text box'), 'T', tr('Text box: drag a box or click (T)')],
    ['callout', tr('Callout'), 'K', tr('Callout: press on the point, drag to where the text goes (K)')],
    ['rect', tr('Rectangle'), 'R', tr('Rectangle (R)')],
    ['ellipse', tr('Ellipse'), 'E', tr('Ellipse (E)')],
    ['cloud', tr('Cloud'), 'D', tr('Revision cloud: drag a box (D)')],
    ['circle', tr('Circle'), 'O', tr('Circle: from the center to a point on it (O)')],
    ['mask', tr('Mask'), '', tr("Mask: a white box that hides what's under it on screen and in print; the content stays in the file (Redact removes it)")],
    ['polygon', tr('Polygon'), 'Y', tr('Polygon: click each corner, double-click or Enter to finish (Y)')],
    ['line', tr('Line'), 'L', tr('Line (L)')],
    ['arrow', tr('Arrow'), 'A', tr('Arrow (A)')],
    ['polyline', tr('Polyline'), 'Shift+L', tr('Polyline: click each point, double-click or Enter to finish')],
    ['arc', tr('Arc'), '', tr('Arc: click the start, a point it passes through, then the end')],
    ['curve', tr('Curve'), '', tr('Curve: click the start, the end, then where it bends to')],
    ['ink', tr('Pen'), 'P', tr('Freehand pen (P)')],
    ['ink_hl', tr('Highlighter'), 'Shift+H', tr('Highlighter: drag across the PDF text to highlight exactly that text; anywhere else (or with Alt held) it draws a wide see-through stroke (Shift+H)')],
    ['lasso', tr('Lasso select'), 'Shift+O', tr('Lasso: draw round the markups to select them, however oddly they are placed; Shift adds to the selection (Shift+O)')],
    ['stamp', tr('Stamp'), 'M', tr('Stamp (Approved, Draft, ... or your own image): click to place (M)')],
    ['image', tr('Image'), '', tr('Image: drag a box (or click) and pick a picture')],
    ['legend', tr('Legend'), '', tr('Legend: drag a box; it lists the markups on the page (a sample of each, how many, and the measured totals) and keeps itself up to date')],
    ['table', tr('Table'), '', tr('Table: drag a box for a table on the sheet - the markups, the measurements, the counts, the segment lengths, or rows you type. A table that reads the drawing keeps itself up to date')],
    ['attach', tr('Attach file'), '', tr("Attach file: click where its icon goes and pick any file; it's embedded in the PDF. Double-click to open")],
    ['eraser', tr('Eraser'), 'X', tr('Eraser: click a markup to delete it, or drag a box to delete every markup inside it (X)')],
    ['signature', tr('Sign'), 'G', tr('Place your saved signature: click where it goes, or drag a box to size it (G)')],
    ['initials', tr('Initials'), 'I', tr('Place your saved initials: click where they go, or drag a box to size them (I)')],
    ['date', tr('Date'), 'Ctrl+;', tr("Place today's date: click where it goes (Ctrl+;)")],
  ];
  const FORM_TOOLS = [
    ['f_text', tr('Text field'), '', tr('Text field: drag a box')], ['f_check', tr('Checkbox'), '', tr('Checkbox: click or drag')],
    ['f_radio', tr('Option button'), '', tr('Option (radio) button: click; same group name = pick one')], ['f_combo', tr('Dropdown'), '', tr('Dropdown list: drag a box, then enter the choices')],
    ['f_sign', tr('Signature field'), '', tr('Signature field: others click it to sign')], ['f_initials', tr('Initials field'), '', tr('Initials field: others click it to put their initials')],
  ];
  const MEASURE_TOOLS = [
    ['m_length', tr('Length'), 'Shift+M', tr('Measure length: drag from point to point (Shift+M)')],
    ['m_poly', tr('Polylength'), '', tr('Measure along a path: click points, double-click or Enter to finish')],
    ['m_area', tr('Area'), 'Shift+A', tr('Measure area and perimeter: click corners, double-click or Enter (Shift+A)')],
    ['m_room', tr('Room area (one click)'), 'Shift+Q', tr('Room area in one click: click inside a room; its area, perimeter and linear feet are measured from the walls (Shift+Q)')],
    ['dfill', tr('Dynamic Fill'), 'Shift+F', tr('Dynamic Fill: click inside areas to fill them up to the lines (Shift+click takes an area away), then make an Area, Perimeter or Polygon from the fill, with cutouts (Shift+F)')],
    ['m_between', tr('Distance between lines'), 'Shift+D', tr('Distance between lines: click one line of the drawing, then the other; measures the gap square to the lines (Shift+D)')],
    ['m_angle', tr('Angle'), '', tr('Measure an angle: click one end, the corner, then the other end')],
    ['m_radius', tr('Radius'), '', tr('Measure a radius and diameter: drag from the center to the edge')],
    ['m_diameter', tr('Diameter'), '', tr('Measure a diameter: drag across the circle from one side to the other; the circle, its diameter, radius and (in Properties) area are shown')],
    ['m_perimeter', tr('Perimeter'), '', tr('Measure a perimeter: click corners, double-click or Enter to finish')],
    ['m_volume', tr('Volume'), '', tr('Measure volume: click the corners of the area, double-click or Enter; set the depth in Properties')],
    ['m_count', tr('Count'), 'Shift+C', tr('Count: click each item; set the group name in Properties (Shift+C)')],
    ['m_calibrate', tr('Calibrate Tape Measure'), '', tr('Calibrate Tape Measure: drag along a known dimension, then type its real length')],
    ['vsearch', tr('VisualSearch'), 'Shift+V', tr('VisualSearch: drag a box round one symbol; every one like it is found and counted (Shift+V)')],
  ];
  const EXTRA_TOOLS = [
    ['erasecontent', tr('Erase content'), 'Shift+E', tr("Erase content: drag a box; everything inside it is deleted - the page's own text, pictures and lines, and the markups, links and form fields")],
    ['addtext', tr('Add text'), 'Shift+T', tr("Add text: click where it goes and type; it's written into the page itself")],
    ['capture', tr('Capture area'), 'Shift+P', tr('Capture: drag a box to copy that area; Ctrl+V pastes it here, or as a picture into Word or email')],
    ['link', tr('Links'), '', tr('Links: drag a box over what should be clickable, then type a web address or choose a page')],
    ['crop', tr('Crop pages'), '', tr('Crop: drag a box around what to keep, then choose this page or all pages')],
    ['redact', tr('Redact (mark text or area)'), 'Shift+R', tr('Redact: drag across text, or drag a box over any area; then Apply redactions')],
    ['placeholder', tr('Add signature placeholder'), '', tr('Placeholder: drag a box where a signature or initials go (choose which in Properties)')],
  ];
  GP.TOOLS = { TOOLS, FORM_TOOLS, MEASURE_TOOLS, EXTRA_TOOLS };
  const ALL_TOOLS = [].concat(TOOLS, FORM_TOOLS, MEASURE_TOOLS, EXTRA_TOOLS);
  GP.ALL_TOOLS = ALL_TOOLS;

  class MainWindow {
    constructor(root) {
      this.root = root;
      this.docs = [];             // [{doc, view, tab, handle, splitView}]
      this.active = -1;
      this.tool = 'select';
      this.mouseMode = GP.settings.get('mouse_mode', 'standard');
      this.snapGrid = GP.settings.get('snap_grid', false);
      this.snapObjects = GP.settings.get('snap_objects', true);
      this.snapPage = GP.settings.get('snap_page', false);
      this.snapModes = Object.assign({ end: true, mid: true, int: true, cen: true, perp: true, near: true }, GP.settings.get('snap_modes', {}));
      this.ortho = GP.settings.get('ortho', false);
      this.polar = GP.settings.get('polar', true);           // guide lines at polar angles from the last point
      this.otrack = GP.settings.get('otrack', true);         // guide lines from snap points the cursor rests on
      this.showGrid = GP.settings.get('show_grid', false);
      this.gridStep = GP.settings.get('grid_step', 18);
      this.pageWheel = GP.settings.get('page_wheel', false);
      this.pageLayout = GP.settings.get('page_layout', 'continuous');
      this.freePan = GP.settings.get('free_pan', false);
      this.forms = GP.forms;
      this.actions = {};
      this.shortcuts = Object.assign({}, GP.settings.get('shortcuts', {}));
      this.workspace = GP.settings.get('workspace', 'all');
      this.buildActions();
      if (GP.skills) { GP.skills.ensureActions(this); GP.skills.syncChest(); }   // one command per skill
      this.buildUI();
      this.root.dataset.ws = this.workspace;
      this.applyTheme(GP.settings.get('theme', 'system'));
      this.bindKeys();
      this.bindDrop();
      GP.on('doc-changed', (d, what) => this.onDocChanged(d, what));
      GP.on('selection-changed', () => this.refreshSide(true));
      GP.on('markup-adding', (doc, m) => { if (this.cutoutAdding(doc, m)) return; if (GP.chest) GP.chest.onAdding(this, doc, m); if (GP.custom) GP.custom.afterDraw(this, doc, m); });
      this.syncPanes = GP.settings.get('sync_panes', false);
      GP.on('view-scrolled', v => { if (this.syncPanes) this.syncFrom(v); });
      GP.on('zoom-changed', v => { if (this.syncPanes) this.syncFrom(v); });
      GP.on('page-changed', v => { if (v === this.view()) this.updateStatus(); this.thumbs && this.thumbs.highlightCurrent(); if (v === this.view() && this.rightTab === 'takeoff' && !this.right.hidden) this.refreshSide(); });
      GP.on('zoom-changed', v => { if (v === this.view()) this.updateStatus(); });
      GP.on('cursor', (v, i, p) => this.cursorStatus(v, i, p));
      GP.on('layers-changed', () => this.updateToggles && this.updateToggles());
      window.addEventListener('beforeunload', e => { if (this.docs.some(d => d.doc.dirty)) { e.preventDefault(); e.returnValue = ''; } });
      this.quick = new GP.QuickBar(this);           // the Quick Access bar (your own commands)
      this.cadBar = new GP.QuickBar(this, { key: 'cadbar', name: tr('CAD toolbar'), cls: 'cadbar', pos: 'left', show: true,
        defaults: GP.Cad.TOOLBAR.map(c => c === '|' ? '|' : 'cmd_' + c).concat(['|', 'cmd_room', 'cmd_dist', 'cmd_dimlinear']) });
      this.setTool('select');
      this.updateStatus();
      this.showWelcome();
    }

    // ---------------------------------------------------------------- state
    cur() { const f = this.focusView(); if (f) { const e = this.docs.find(d => d.doc === f.doc); if (e) return e; } return this.docs[this.active] || null; }
    /** The view being worked in when it isn't the main one: a split pane or a page window. */
    focusView() { const f = this.focusExtra; return f && !f._dead && this.docs.some(d => d.doc === f.doc) ? f : null; }
    view() { const f = this.focusView(); if (f) return f; const c = this.docs[this.active]; return c ? c.view : null; }
    /** Every page view: the documents' own, the split panes' and the page windows'. */
    allViews() { return this.docs.map(d => d.view).concat(this.panes ? this.panes.views() : []); }
    setFocusView(v) {
      if (v === this.focusExtra) return;
      this.focusExtra = v || null;
      this.panes && this.panes.markFocus();
      this.thumbs && this.thumbs.refresh && this.thumbs.refresh();
      this.refreshSide(); this.updateStatus();
    }
    doc() { const c = this.cur(); return c ? c.doc : null; }
    status(msg) { this.statusMsg.textContent = msg; clearTimeout(this._st); this._st = setTimeout(() => { this.statusMsg.textContent = ''; }, 6000); }
    toolLabel(t) { const x = ALL_TOOLS.find(a => a[0] === t); return x ? x[1] : t; }

    // ---------------------------------------------------------------- actions
    act(id, label, fn, shortcut, opts = {}) {
      this.actions[id] = Object.assign({ id, label, fn, shortcut: this.shortcuts[id] !== undefined ? this.shortcuts[id] : (shortcut || ''), defaultShortcut: shortcut || '' }, opts);
    }
    run(id) {
      const a = this.actions[id];
      if (!a) return;
      if (a.needsDoc !== false && !this.doc() && !a.noDoc) { this.status(tr('Open a PDF first')); return; }
      // a button keeps the keyboard otherwise, and Space or Enter would press it again
      const ae = document.activeElement;
      if (ae && ae.tagName === 'BUTTON' && !ae.closest('.modal-back')) { const v = this.view(); if (v) v.el.focus({ preventScroll: true }); else ae.blur(); }
      // the command's dialogs know which command they belong to (its kept settings and presets)
      const end = GP.custom ? GP.custom.begin(id) : () => { };
      try { const r = a.fn(); if (r && r.then) r.then(end, end); else end(); if (r && r.catch) r.catch(e => this.error(e)); } catch (e) { end(); this.error(e); }
      this.refreshChecks();
    }
    /** Like run(), but you can wait for the command to finish and see what it returned. */
    runP(id) {
      const a = this.actions[id];
      if (!a) return Promise.reject(new Error(tr('There is no command "{id}".').replace('{id}', id)));
      if (a.needsDoc !== false && !this.doc() && !a.noDoc) return Promise.reject(new Error(tr('Open a PDF first')));
      const end = GP.custom ? GP.custom.begin(id) : () => { };
      const done = () => { try { end(); } catch (e) { } this.refreshChecks(); };
      return Promise.resolve().then(() => a.fn()).then(r => { done(); return r; }, e => { done(); throw e; });
    }
    error(e) { console.error(e); GP.dialogs.alert(String(e && e.message || e), tr('Something went wrong')); }

    buildActions() {
      const C = GP.commands, v = () => this.view(), d = () => this.doc(), a = (...x) => this.act(...x);
      const nd = { noDoc: true };
      // File
      a('new', tr('New PDF...'), () => C.newPdf(this), 'Ctrl+N', nd);
      a('open', tr('Open...'), () => this.openDialog(), 'Ctrl+O', nd);
      a('save', tr('Save'), () => this.save(), 'Ctrl+S');
      a('cloud_open', tr('Open from cloud...'), () => GP.cloud.openDialog(this), 'Ctrl+Shift+O', Object.assign({ short: tr('From cloud'), tip: tr('Open a PDF from Dropbox, Box, Google Drive or OneDrive') }, nd));
      a('cloud_save', tr('Save to cloud...'), () => GP.cloud.saveDialog(this), '', { short: tr('To cloud'), tip: tr('Save this drawing into a folder of a connected cloud account') });
      a('cloud_link', tr('Open from link...'), () => GP.cloud.linkDialog(this), '', Object.assign({ short: tr('From link'), tip: tr('Open a PDF from a share link (Dropbox, Google Drive, OneDrive, SharePoint, Box) or any web address') }, nd));
      a('cloud_accounts', tr('Cloud accounts...'), () => GP.cloud.manage(this), '', Object.assign({ short: tr('Accounts'), tip: tr('Connect your Dropbox, Box, Google Drive and OneDrive accounts') }, nd));
      a('save_as', tr('Save As...'), () => this.save(true), 'Ctrl+Shift+S');
      a('print', tr('Print...'), () => C.print(this), 'Ctrl+P');
      a('compare_batch', tr('Batch compare...'), () => GP.planTools.batchChanges(this), '', { tip: tr('Compare several old documents with their new versions in one go; the changes are clouded on each new version') });
      a('sign_batch', tr('Batch sign and seal...'), () => GP.batch.signOpen(this), '', { tip: tr('Put your signature, initials or a seal on chosen pages of several open documents, with the date') });
      a('print_batch', tr('Batch print...'), () => GP.print.batch(this), '', { tip: tr('Print several open documents in one go, with the same paper, size and scale') });
      a('close', tr('Close tab'), () => this.closeTab(this.active), 'Ctrl+W');
      a('prefs', tr('Preferences...'), () => C.preferences(this), 'Ctrl+K', nd);
      a('compare', tr('Compare documents...'), () => C.compare(this), '', nd);
      for (const [fmt, label] of GP.exporter.FORMATS) a('export_' + fmt, label, () => C.exportAs(this, fmt));
      // Edit
      a('undo', tr('Undo'), () => v().undo(), 'Ctrl+Z');
      a('redo', tr('Redo'), () => v().redo(), 'Ctrl+Y');
      a('find', tr('Find...'), () => GP.findReplace.open(this, 'find'), 'Ctrl+F', { short: tr('Find'), tip: tr('Find words in the document: every match is highlighted; Enter goes to the next (Ctrl+F)') });
      a('find_next', tr('Find next'), () => {
        const fp = this.root.querySelector('.fr-panel');
        if (fp && !fp.hidden) GP.findReplace.step(this, 'next');
        else if (this.searchBox.value.trim()) this.find(false);
        else this.toggleOsnap();                  // F3 with nothing being found: object snaps on/off (as in CAD)
      }, 'F3');
      a('find_prev', tr('Find previous'), () => { const fp = this.root.querySelector('.fr-panel'); if (fp && !fp.hidden) GP.findReplace.step(this, 'prev'); else this.find(true); }, 'Shift+F3');
      a('edit_here', tr('Edit the selected text'), () => { const v = this.view(), t = v && v.tools.textSel; if (!t) return this.status(tr('Select text first (double-click a word), or use the Edit text tool (Ctrl+E)')); v.tools.editPageText(t.page, t.a, t.run || v.tools.runAt(t.page, t.a)); }, 'F2');
      a('replace', tr('Find and replace...'), () => C.replaceText(this), 'Ctrl+H', { short: tr('Replace') });
      a('copy', tr('Copy'), () => this.clipboard('copy'), 'Ctrl+C');
      a('cut', tr('Cut'), () => this.clipboard('cut'), 'Ctrl+X');
      // (waits a moment for the system's paste: a picture copied in another program comes first)
      // something copied here since this window last had the focus: pasted straight away; otherwise
      // wait a moment for the system's paste (a picture copied in another program comes first)
      a('paste', tr('Paste'), () => {
        if (this.clip && this._clipFresh) { this._justPasted = performance.now(); return this.clipboard('paste'); }
        clearTimeout(this._pasteWait); this._pasteWait = setTimeout(() => { this._pasteWait = null; this.clipboard('paste'); }, 120);
      }, 'Ctrl+V');
      a('duplicate', tr('Duplicate'), () => this.clipboard('dup'), 'Ctrl+D');
      a('select_all', tr('Select all markups on this page'), () => { const vv = v(); vv.select((vv.doc.markups[vv.currentPage()] || []).map(m => m.id)); }, 'Ctrl+A');
      a('delete_annot', tr('Delete selected annotation'), () => v().deleteSelected(), 'Delete');
      // View
      a('zoom_in', tr('Zoom in'), () => v().zoomIn(), 'Ctrl+=');
      a('rotate_view_r', tr('Rotate view clockwise'), () => { v().rotateView(1); this.status(tr('View turned {d}° (the document is not changed)').replace('{d}', v().rot)); }, 'Alt+Shift+=', { tip: tr('Turn the view a quarter turn, to read a drawing that runs up the sheet; the document itself is not turned') });
      a('rotate_view_l', tr('Rotate view counterclockwise'), () => { v().rotateView(-1); this.status(tr('View turned {d}° (the document is not changed)').replace('{d}', v().rot)); }, 'Alt+Shift+-');
      a('rotate_view_0', tr('Rotate view back'), () => v().rotateView(0), '', { check: () => !!(v() && !v().rot) });
      a('zoom_out', tr('Zoom out'), () => v().zoomOut(), 'Ctrl+-');
      a('fit_width', tr('Fit width'), () => v().fitWidth(), 'Ctrl+2');
      a('fit_page', tr('Fit page'), () => v().fitPage(), 'Ctrl+0');
      a('actual', tr('Actual size'), () => v().setZoom(1), 'Ctrl+1');
      a('layout_single', tr('Single page (sheet by sheet)'), () => this.setPageLayout('single'), 'Ctrl+Shift+1', Object.assign({ check: () => this.pageLayout === 'single', short: tr('Single page'), tip: tr('Show one sheet at a time; Page Down / Page Up or the wheel at the sheet edge turn the page') }, nd));
      a('layout_continuous', tr('Continuous (scroll through pages)'), () => this.setPageLayout('continuous'), 'Ctrl+Shift+2', Object.assign({ check: () => this.pageLayout !== 'single', short: tr('Continuous'), tip: tr('Show all pages one below the other and scroll through them') }, nd));
      a('next_page', tr('Next page'), () => v().gotoPage(v().currentPage() + 1), 'PageDown');
      a('prev_page', tr('Previous page'), () => v().gotoPage(v().currentPage() - 1), 'PageUp');
      a('first_page', tr('First page'), () => v().gotoPage(0), 'Home');
      a('last_page', tr('Last page'), () => v().gotoPage(1e9), 'End');
      a('goto_page', tr('Go to page...'), async () => { const n = await GP.dialogs.prompt(tr('Page number'), v().currentPage() + 1); if (n) v().gotoPage(parseInt(n) - 1); }, 'Ctrl+G');
      a('sidebar', tr('Page thumbnails'), () => this.toggleLeft('thumbs'), 'F4', Object.assign({ check: () => this.leftTab === 'thumbs' && !this.left.hidden }, nd));
      a('bookmarks', tr('Bookmarks'), () => this.toggleLeft('bookmarks'), 'F9', Object.assign({ check: () => this.leftTab === 'bookmarks' && !this.left.hidden }, nd));
      a('layers', tr('Layers'), () => this.toggleLeft('layers'), '', nd);
      a('attachments', tr('Attachments...'), () => this.toggleLeft('attachments'), '', nd);
      a('props', tr('Properties panel'), () => this.toggleRight('props'), 'F6', Object.assign({ check: () => this.rightTab === 'props' && !this.right.hidden }, nd));
      a('markups', tr('Markups list'), () => this.toggleBottom(), 'F7', Object.assign({ check: () => !this.bottom.hidden }, nd));
      a('chest', tr('Tool chest'), () => this.toggleRight('chest'), 'Ctrl+F8', Object.assign({ check: () => this.rightTab === 'chest' && !this.right.hidden }, nd));
      a('split', tr('Split view'), () => this.panes.toggle('v'), 'F10', Object.assign({ check: () => this.panes.mode !== 'single' }, nd));
      a('split_v', tr('Split vertically (side by side)'), () => this.panes.set('v'), 'Ctrl+Alt+V', Object.assign({ short: tr('Side by side'), check: () => this.panes.mode === 'v', tip: tr('Two panes side by side; each can show any page of any open document') }, nd));
      a('split_h', tr('Split horizontally (one above the other)'), () => this.panes.set('h'), 'Ctrl+Alt+H', Object.assign({ short: tr('Top and bottom'), check: () => this.panes.mode === 'h', tip: tr('Two panes, one above the other') }, nd));
      a('split_grid', tr('Split both ways (four panes)'), () => this.panes.set('grid'), 'Ctrl+Alt+G', Object.assign({ short: tr('Four panes'), check: () => this.panes.mode === 'grid', tip: tr('Four panes: split vertically and horizontally at the same time') }, nd));
      a('split_off', tr('One pane (no split)'), () => this.panes.set('single'), 'Ctrl+Alt+1', Object.assign({ short: tr('One pane'), check: () => this.panes.mode === 'single' }, nd));
      a('popout', tr('Open in a new window'), () => this.panes.popout(), 'Ctrl+Alt+N', Object.assign({ short: tr('New window'), tip: tr('Open this document in its own window, which you can drag to another screen') }, nd));
      a('night', tr('Night mode (white lines on black)'), () => { this.night = !this.night; this.allViews().forEach(v => v.setNight(this.night)); }, 'F12', { check: () => !!this.night });
      a('contrast_up', tr('More contrast'), () => this.setDisplay({ contrast: this.display.contrast + 0.2 }), '', nd);
      a('contrast_down', tr('Less contrast'), () => this.setDisplay({ contrast: this.display.contrast - 0.2 }), '', nd);
      a('lines_heavier', tr('Heavier lines'), () => this.setDisplay({ weight: this.display.weight + 1 }), '', nd);
      a('lines_thinner', tr('Thinner lines'), () => this.setDisplay({ weight: this.display.weight - 1 }), '', nd);
      a('split_sync', tr('Sync the split panes'), () => { this.syncPanes = !this.syncPanes; GP.settings.set('sync_panes', this.syncPanes); if (this.syncPanes) this.syncFrom(this.view()); this.paintViewBar(); }, '', Object.assign({ check: () => !!this.syncPanes }, nd));
      a('display_reset', tr('Normal display (contrast, brightness, lines)'), () => this.setDisplay({ contrast: 1, brightness: 1, weight: 0 }), '', nd);
      a('cursor_settings', tr('Cursor and crosshair...'), () => GP.cursorFx.settings(this), '', Object.assign({ tip: tr('A crosshair that follows the pointer, and the size, thickness and color of the crosshair, the pickbox, the snap markers and the selection handles') }, nd));
      a('thin_lines', tr('Enhance thin lines'), () => { this.thinLines = !this.thinLines; this.allViews().forEach(v => v.setNight(v.nightMode)); }, '', { check: () => !!this.thinLines });
      a('hl_fields', tr('Highlight form fields'), () => { this.hlFields = !this.hlFields; this.redrawAll(); }, '', { check: () => !!this.hlFields });
      a('show_markups', tr('Show markups'), () => { { const on = !(this.view() || {}).showMarkups; this.allViews().forEach(v => { v.showMarkups = on; v.layout(); }); } }, '', { check: () => !this.view() || this.view().showMarkups });
      a('grid', tr('Show grid'), () => { this.showGrid = !this.showGrid; GP.settings.set('show_grid', this.showGrid); this.redrawAll(); }, '', Object.assign({ check: () => this.showGrid }, nd));
      a('snap_grid', tr('Snap to grid'), () => { this.snapGrid = !this.snapGrid; GP.settings.set('snap_grid', this.snapGrid); }, '', Object.assign({ check: () => this.snapGrid }, nd));
      a('snap_objects', tr('Snap to objects'), () => this.toggleOsnap(), '', Object.assign({ check: () => this.snapObjects }, nd));
      a('snap_page', tr('Snap to page'), () => { this.snapPage = !this.snapPage; GP.settings.set('snap_page', this.snapPage); }, '', Object.assign({ check: () => this.snapPage }, nd));
      a('osnap', tr('Object snap (snap points) on/off'), () => this.toggleOsnap(), 'F3', Object.assign({ short: tr('Snap'), check: () => this.snapObjects, tip: tr('Snap points on or off: endpoints, midpoints, intersections, centers, perpendicular and nearest (F3)') }, nd));
      a('cad_trim_mode', tr('Quick trim mode'), () => { const q = GP.settings.get('cad_trim_mode', 'standard') !== 'quick'; GP.settings.set('cad_trim_mode', q ? 'quick' : 'standard'); this.status(q ? tr('Trim and Extend: Quick mode - every line cuts, no edge selection') : tr('Trim and Extend: Standard mode - choose cutting edges first (Enter for all)')); this.refreshChecks(); }, '', Object.assign({ short: tr('Quick trim'), check: () => GP.settings.get('cad_trim_mode', 'standard') === 'quick', tip: tr('Off (Standard): TR, then pick cutting edges or press Enter for all. On (Quick): TR and click right away') }, nd));
      a('cad_grips', tr('Hot grips'), () => { GP.settings.set('cad_grips', !GP.settings.get('cad_grips', true)); this.refreshChecks(); }, '', Object.assign({ short: tr('Grips'), check: () => GP.settings.get('cad_grips', true), tip: tr('Click a grip of the selected object to Stretch, Move, Rotate, Scale or Mirror with it (Space changes mode)') }, nd));
      a('osnap_settings', tr('Snap points...'), () => this.snapMenu(), '', Object.assign({ short: tr('Snap points'), tip: tr('Choose which snap points are used') }, nd));
      a('ortho', tr('Ortho (horizontal and vertical only)'), () => { this.ortho = !this.ortho; GP.settings.set('ortho', this.ortho); this.updateToggles(); this.status(this.ortho ? tr('Ortho on: lines go straight across or straight up and down (hold Shift for 15° steps)') : tr('Ortho off')); }, 'F8', Object.assign({ short: tr('Ortho'), check: () => this.ortho }, nd));
      a('polar', tr('Polar tracking'), () => { this.polar = !this.polar; GP.settings.set('polar', this.polar); this.updateToggles(); this.status(this.polar ? tr('Polar tracking on: guide lines every {a}\u00b0 from the last point').replace('{a}', GP.settings.get('polar_inc', 90)) : tr('Polar tracking off')); }, 'Ctrl+U', Object.assign({ short: tr('Polar'), check: () => this.polar, tip: tr('Guide lines at set angles from the last point (right-click the button for the angle)') }, nd));
      a('otrack', tr('Object snap tracking'), () => { this.otrack = !this.otrack; GP.settings.set('otrack', this.otrack); if (!this.otrack) this.allViews().forEach(v => v.tools.clearTracks()); this.updateToggles(); this.status(this.otrack ? tr('Tracking on: rest the cursor on a snap point, then move straight across or up and down from it') : tr('Tracking off')); }, 'F11', Object.assign({ short: tr('Tracking'), check: () => this.otrack, tip: tr('Rest the cursor on a snap point for a moment: guide lines then run straight across and up and down from it (F11)') }, nd));
      a('dyn', tr('Dynamic input'), () => this.cad.toggleDyn(), 'Ctrl+Shift+D', Object.assign({ short: tr('Dyn'), check: () => !!(this.cad && this.cad.dynOn), tip: tr('Type lengths, angles, sizes and coordinates in fields beside the cursor') }, nd));
      a('prev_view', tr('Previous view'), () => { const vv = v(); if (!vv.stepView(-1)) this.status(tr('No previous view')); }, 'Alt+Left', { short: tr('Back') });
      a('next_view', tr('Next view'), () => { const vv = v(); if (!vv.stepView(1)) this.status(tr('No next view')); }, 'Alt+Right', { short: tr('Forward') });
      a('arrow_pages', tr('Arrow keys turn sheets (single page view)'), () => { const on = !GP.settings.get('arrow_pages', true); GP.settings.set('arrow_pages', on); }, '', Object.assign({ check: () => GP.settings.get('arrow_pages', true) }, nd));
      a('grid_settings', tr('Grid settings...'), async () => { const r = await GP.dialogs.form(tr('Grid settings'), [{ key: 's', label: tr('Grid spacing (points; 72 = 1 inch)'), type: 'number', value: this.gridStep, min: 2, step: 1 }]); if (r && r.s) { this.gridStep = r.s; GP.settings.set('grid_step', r.s); this.redrawAll(); } }, '', nd);
      a('page_wheel', tr('Scroll one page per wheel step'), () => { this.pageWheel = !this.pageWheel; GP.settings.set('page_wheel', this.pageWheel); }, '', Object.assign({ check: () => this.pageWheel }, nd));
      a('free_pan', tr('Free page movement (drag the page past its edges)'), () => { this.freePan = !this.freePan; GP.settings.set('free_pan', this.freePan); this.allViews().forEach(v => v.layout()); }, '', Object.assign({ check: () => this.freePan }, nd));
      a('mouse_standard', tr('Mouse: Standard (arrow, the wheel scrolls)'), () => this.setMouse('standard'), '', Object.assign({ check: () => this.mouseMode === 'standard' }, nd));
      a('mouse_hand', tr('Mouse: Hand (drag the page)'), () => { this.setMouse('hand'); this.setTool('hand'); }, '', Object.assign({ check: () => this.mouseMode === 'hand' }, nd));
      a('mouse_cad', tr('Mouse: CAD (wheel zooms, hold wheel to pan)'), () => this.setMouse('cad'), '', Object.assign({ check: () => this.mouseMode === 'cad' }, nd));
      for (const [t, l] of [['light', tr('Light')], ['dark', tr('Dark')], ['system', tr('Match the system')]])
        a('theme_' + t, l, () => this.applyTheme(t), '', Object.assign({ check: () => this.theme === t }, nd));
      a('ribbon', tr('Ribbon (instead of toolbars)'), () => { this.ribbonMode = !this.ribbonMode; GP.settings.set('ribbon', this.ribbonMode); this.buildRibbon(); }, '', Object.assign({ check: () => this.ribbonMode }, nd));
      GP.ribbon.ensureActions(this);
      a('workspace_customize', tr('Customize this workspace...'), () => GP.wsEditor.open(this, 'edit'), '', nd);
      a('workspace_new', tr('New workspace from this layout...'), () => GP.wsEditor.open(this, 'new'), '', nd);
      a('settings_restore', tr('Restore settings...'), () => GP.restore.dialog(this), '', Object.assign({ tip: tr('Put the app back the way it came, all of it or part') }, nd));
      a('settings_undo', tr('Undo last restore'), () => GP.restore.undoDialog(this), '', nd);
      a('settings_export', tr('Save settings to a file...'), () => GP.restore.exportDialog(this), '', nd);
      a('settings_import', tr('Load settings from a file...'), () => GP.restore.importDialog(this), '', nd);
      a('workspace', tr('Workspace...'), () => GP.ribbon.menu(this, this.root.querySelector('.ws-switch')), '', nd);
      a('collapse', tr('Collapse ribbon'), () => { this.ribbonEl.classList.toggle('collapsed'); }, 'Ctrl+F1', nd);
      a('qat', tr('Quick Access bar'), () => this.quick.toggle(), '', Object.assign({ check: () => !!(this.quick && this.quick.shown) }, nd));
      a('qat_custom', tr('Customize Quick Access bar...'), () => this.quick.customize(), '', nd);
      a('labels', tr('Show text labels on toolbars'), () => { this.labels = !this.labels; GP.settings.set('labels', this.labels); this.buildRibbon(); }, '', Object.assign({ check: () => this.labels }, nd));
      a('shortcuts', tr('Keyboard shortcuts...'), () => GP.commands.editShortcuts(this), '', nd);
      a('customize', tr('Customize commands and tools...'), () => GP.custom.manage(this), '', Object.assign({ tip: tr('Settings and presets of every command, tool settings, and profiles to share them') }, nd));
      a('tool_settings', tr('Tool settings...'), () => GP.custom.toolSettings(this, this.tool && this.tool !== 'select' ? this.tool : 'rect'), '', Object.assign({ tip: tr('The look of the tool in hand and what it does after drawing') }, nd));
      // Arrange
      a('bring_front', tr('Bring to front'), () => C.arrange(this, 'front'), 'Ctrl+]');
      a('send_back', tr('Send to back'), () => C.arrange(this, 'back'), 'Ctrl+[');
      for (const [k, l] of [['left', tr('Align left')], ['center', tr('Align center')], ['right', tr('Align right')], ['top', tr('Align top')], ['middle', tr('Align middle')], ['bottom', tr('Align bottom')], ['dist_h', tr('Distribute horizontally')], ['dist_v', tr('Distribute vertically')]])
        a('align_' + k, l, () => C.align(this, k));
      a('lock', tr('Lock selected'), () => C.lock(this, true), 'Ctrl+L');
      a('unlock_all', tr('Unlock all markups'), () => C.lock(this, false));
      a('group', tr('Group'), () => C.group(this, true), 'Ctrl+Shift+G');
      a('ungroup', tr('Ungroup'), () => C.group(this, false));
      // CAD commands (command line, toolbar and menu)
      for (const [id, l, al, , tip] of GP.Cad.COMMANDS) a('cmd_' + id, l, () => { this.cad.start(id); }, '', { short: l.replace(/ \(.*\)$/, ''), tip: (tip ? tip + '  ' : '') + '[' + al.split(' ')[0] + ']', icon: GP.Cad.ICONS[id] });
      a('cad_bar', tr('CAD toolbar'), () => this.cadBar.toggle(), 'Ctrl+Shift+F9', Object.assign({ check: () => !!(this.cadBar && this.cadBar.shown), tip: tr('The CAD draw and modify toolbar; drag its grip to move it') }, nd));
      a('cmdline', tr('Command line'), () => this.cad.showLine(), 'Ctrl+9', Object.assign({ check: () => !!(this.cad && this.cad.shown), tip: tr('Type commands and values, as in a CAD program (Ctrl+9)') }, nd));
      a('cad_help', tr('CAD commands list...'), () => this.cad.help(), '', nd);
      for (const [k, l, sc] of [['move', tr('Move...'), ''], ['copy', tr('Copy (by distance)...'), ''], ['rotate', tr('Rotate...'), ''], ['scale', tr('Scale...'), ''], ['mirror_h', tr('Mirror horizontally'), ''], ['mirror_v', tr('Mirror vertically'), ''], ['array', tr('Array...'), ''], ['offset', tr('Offset...'), '']])
        a('cad_' + k, l, () => C.cad(this, k), sc);
      // Tools
      for (const [t, l, sc, tip] of ALL_TOOLS) a('tool_' + t, l, () => this.pickTool(t), sc, { tip, check: () => this.tool === t, tool: t });
      a('setup_sig', tr('Set up my signature...'), () => C.setupSignature(this, 'signature'), '', nd);
      a('setup_init', tr('Set up my initials...'), () => C.setupSignature(this, 'initials'), '', nd);
      a('stamps', tr('Manage stamps...'), () => C.manageStamps(this), '', nd);
      a('author', tr('Author name for markups...'), async () => { const n = await GP.dialogs.prompt(tr('Your name (shown on markups and stamps)'), GP.settings.get('author', '')); if (n != null) GP.settings.set('author', n); }, '', nd);
      a('ocr_review', tr('Review the words OCR was unsure of...'), () => GP.ocr.review(this), '', { short: tr('Review OCR'), tip: tr('The words the engine was not sure about, over the page where they sit, to correct or throw out') });
      a('ocr', tr('Recognize text (OCR)...'), () => C.ocr(this));
      // Document
      a('header', tr('Header & footer, page numbers, Bates...'), () => C.headerFooter(this));
      a('watermark', tr('Watermark...'), () => C.watermark(this));
      a('background', tr('Background...'), () => C.background(this));
      a('remove_bg', tr('Remove background...'), () => C.removeTagged(this, 'bg'));
      a('remove_wm', tr('Remove watermarks...'), () => C.removeTagged(this, 'wm'));
      a('remove_hf', tr('Remove header & footer...'), () => C.removeTagged(this, 'hf'));
      a('compress', tr('Compress (save a smaller copy)...'), () => C.compress(this));
      a('file_size', tr('File size: what is taking the room...'), () => GP.optimize.open(this), '', { short: tr('File size'), tip: tr('Shows how much of the file is pictures, fonts, drawing and attachments, the heaviest sheets and pictures, and then shrinks only what you tick') });
      a('pdfa', tr('Save for archiving (PDF/A)...'), () => GP.pdfa.open(this), '', { short: tr('PDF/A'), tip: tr('Converts to PDF/A and lists honestly whatever it could not fix, page by page') });
      a('preflight', tr('Preflight: check before plotting or issuing...'), () => GP.preflight.open(this), '', { short: tr('Preflight'), tip: tr('Fonts not embedded, scans too coarse to plot, hairlines, mixed sheet sizes, markups still on the drawing, redactions never applied - each against its page') });
      a('web_page', tr('A web page as a sheet...'), () => GP.web.open(this), '', Object.assign({ short: tr('Web page'), tip: tr('Loads a web address and turns it into a sheet: text stays text and links stay links') }, nd));
      a('set_new', tr('New drawing set...'), () => GP.sets.create(this), '', Object.assign({ short: tr('New set'), tip: tr('Open a folder of sheets as one set: sorted by sheet number, grouped by discipline, with revisions slipped in behind the sheets they replace') }, nd));
      a('set_panel', tr('Drawing set panel'), () => this.toggleLeft('sets'), '', Object.assign({ short: tr('Set'), tip: tr('The sheets of the drawing set, in sheet-number order'), check: () => this.leftTab === 'sets' && !this.left.hidden }, nd));
      a('set_slip', tr('Slip sheet revisions...'), () => GP.sets.addRevisions(this), '', Object.assign({ short: tr('Slip sheet'), tip: tr('Bring in new revisions: matched by sheet number, markups carried across, old sheets stamped SUPERSEDED and kept behind the new ones') }, nd));
      a('set_log', tr('Drawing log...'), () => GP.sets.log(this), '', Object.assign({ short: tr('Drawing log'), tip: tr('Every sheet in the set with its title, current revision and the revisions before it, as Excel, Word or CSV') }, nd));
      a('set_combine', tr('One PDF of the set...'), () => GP.sets.combine(this), '', Object.assign({ short: tr('Set as one PDF'), tip: tr('The current revisions, every revision or only the earlier ones, as one PDF in set order with a bookmark per sheet') }, nd));
      a('set_next', tr('Next sheet in the set'), () => GP.sets.step(this, 1), 'Ctrl+Alt+PageDown', nd);
      a('set_prev', tr('Previous sheet in the set'), () => GP.sets.step(this, -1), 'Ctrl+Alt+PageUp', nd);
      a('space_make', tr('Make a space...'), () => GP.spaces.makeCommand(this), '', { short: tr('Make space'), tip: tr('Name a room from its outline; every measurement inside it is totalled under that room') });
      a('spaces', tr('Spaces...'), () => GP.spaces.open(this), '', { short: tr('Spaces'), tip: tr('Every space with its area and what is measured inside it') });
      a('qlink', tr('Quantity Link to Excel...'), () => GP.quantityLink.open(this), '', { short: tr('Quantity Link'), tip: tr('Keep a takeoff workbook up to date on disk, a moment after every change, for your estimate to refer to') });
      a('photo_add', tr('Add photos to the markup...'), () => GP.photos.pick(this), '', { short: tr('Add photos'), tip: tr('Site photos, 360 photos or video inside the selected markup; they travel inside the PDF') });
      a('macro_record', tr('Record a macro'), () => GP.macros.toggleRecord(this), '', Object.assign({ short: tr('Record'), tip: tr('Do the job once and Guava writes down the commands and your answers, so it can be replayed over a folder'), check: () => GP.macros.recording() }, nd));
      a('macros', tr('Macros...'), () => GP.macros.open(this), '', Object.assign({ short: tr('Macros'), tip: tr('Replay a recorded job on this drawing, every drawing open, or a whole folder') }, nd));
      a('batch', tr('Batch processing...'), () => GP.batch.open(this), '', Object.assign({ short: tr('Batch'), tip: tr('Run the same steps over a whole folder of drawings: stamp, number, redact, flatten, export, takeoff') }, nd));
      a('doc_props', tr('Document properties...'), () => C.docProperties(this));
      a('flatten', tr('Flatten...'), () => C.flatten(this));
      // Measure
      a('set_scale', tr('Set scale...'), () => C.setScale(this));
      a('viewports', tr('Drawings at their own scale on this sheet...'), () => GP.views.open(this), '', { short: tr('Viewports'), tip: tr('Finds the drawings on this sheet that have their own scale written under their title (an enlarged plan at 1/2" = 1\'-0" on a 1/4" sheet); measurements inside each use its scale') });
      a('sheet_scales', tr('Read scales from title blocks'), () => C.readSheetScales(this));
      a('measure_summary', tr('Measurement summary...'), () => this.measureSummary());
      a('status_sets', tr('Status sets...'), () => GP.review.manageSets(this), '', Object.assign({ tip: tr('Lists of statuses of your own (Open, In progress, Closed ...) with colors; pick the one in use') }, nd));
      a('sequences', tr('Sequences...'), () => GP.seq.manage(this), '', Object.assign({ tip: tr('Numbering that goes up by itself as markups are drawn (P-01, P-02 ...): set them up here, pick one in a tool\'s Tool settings') }, nd));
      a('renumber', tr('Renumber selected...'), () => GP.seq.renumber(this), '', { tip: tr('Number the selected markups in order with a sequence') });
      a('measure_cutout', tr('Add cutout'), () => this.startCutout(), '', { tip: tr('Cut a hole out of the selected area: click the corners of the cutout, double-click to finish; its area is taken off (a column, an opening, a stair)') });
      a('measure_cutout_clear', tr('Remove cutouts'), () => this.clearCutouts(), '', { tip: tr('Take the cutouts out of the selected areas') });
      a('room_settings', tr('Room area settings...'), () => GP.room.settings(), '', Object.assign({ short: tr('Room settings'), tip: tr('How one-click room areas find walls: gaps closed, lines ignored, fill color') }, nd));
      // Takeoff
      a('takeoff_panel', tr('Takeoff panel'), () => this.toggleRight('takeoff'), 'Ctrl+F9', Object.assign({ short: tr('Takeoff'), tip: tr('Every count group and every measured total on this page or in the whole drawing, with the symbol and colour of each group (Ctrl+F9)'), check: () => this.rightTab === 'takeoff' && !this.right.hidden }, nd));
      a('costed_takeoff', tr('Costed takeoff...'), () => GP.columnsUI.open(this), '', Object.assign({ short: tr('Costed takeoff'), tip: tr('Every quantity with your own columns beside it: waste, rates, cost - whatever your firm works out') }, nd));
      a('takeoff_columns', tr('Columns of your own...'), () => GP.columnsUI.manage(this), '', Object.assign({ short: tr('Columns'), tip: tr('Add columns to a takeoff: a figure, a rate per group, or a formula worked out from the others') }, nd));
      a('count_symbol', tr('Count symbol...'), () => GP.takeoff.pickCommand(this), '', { short: tr('Count symbol'), tip: tr('Choose what a count mark looks like: a symbol from the construction and millwork library, a basic marker, or a letter of your own') });
      a('count_symbols', tr('Your own count symbols...'), () => GP.takeoff.manage(this), '', Object.assign({ short: tr('My symbols'), tip: tr('Make count symbols of your own: draw one on a page and turn the selection into a symbol, or type its path') }, nd));
      a('count_group', tr('New count group...'), () => GP.takeoff.newGroup(this), '', { short: tr('Count group'), tip: tr('Start counting a new kind of item: every mark lands in the group and the group is one line in the totals and the report') });
      a('measure_segments', tr('Label every segment'), () => GP.takeoff.toggleSegments(this), '', { short: tr('Segment lengths'), tip: tr('Write the length of every leg along a polylength, perimeter, area or volume - on the selection, or on the measuring tools when nothing is selected'), check: () => GP.takeoff.segsOn(this) });
      a('segment_list', tr('Segment lengths...'), () => GP.takeoff.segmentReport(this), '', { short: tr('Segment list'), tip: tr('Every leg of the selected measurements with its own length, ready to copy into Excel') });
      // Review
      a('next_markup', tr('Next comment'), () => v().gotoMarkup(1), 'Ctrl+Alt+Right');
      a('prev_markup', tr('Previous comment'), () => v().gotoMarkup(-1), 'Ctrl+Alt+Left');
      a('delete_markups', tr('Delete comments...'), () => C.deleteComments(this));
      a('flatten_markups', tr('Flatten comments...'), () => C.flatten(this));
      a('unflatten', tr('Unflatten'), () => GP.flat.unflattenCommand(this), '', { tip: tr('Give back, editable, the markups that Guava PDF flattened into the pages') });
      a('summary', tr('Comment summary (report)...'), () => C.commentSummary(this));
      a('review_log', tr('Review log and takeoff report (Word, Excel, CSV)...'), () => GP.reports.open(this), '', { short: tr('Log and report'), tip: tr('Every comment and every measurement as a Word, Excel or CSV file, with totals') });
      a('spell', tr('Check spelling...'), () => GP.spell.open(this), '', { short: tr('Spelling'), tip: tr('Checks every comment, and the sheets if you want, against an English word list with the millwork trade\'s own words in it - on this computer') });
      a('rewrite', tr('Tidy up the wording...'), () => GP.spell.rewrite(this), '', { short: tr('Tidy wording'), tip: tr('Fix the grammar, make it clearer, shorter, or fit to send a customer - you see every change before it is kept') });
      a('translate', tr('Translate markups or a sheet...'), () => GP.translate.open(this), '', { short: tr('Translate'), tip: tr('Translates comments into Spanish, Hindi, Punjabi and more, keeping the original underneath') });
      a('read_aloud', tr('Read aloud'), () => GP.readAloud.open(this), '', { short: tr('Read aloud'), tip: tr('Reads the selected text, the sheet or the comments out loud using this computer\'s voices'), check: () => GP.readAloud.speaking() });
      // Protect
      a('search_redact', tr('Search & redact...'), () => C.searchRedact(this));
      a('apply_redact', tr('Apply redactions...'), () => C.applyRedactions(this, false));
      a('apply_sel_redact', tr('Apply selected redactions'), () => C.applyRedactions(this, true));
      a('security', tr('Security properties (passwords & permissions)...'), () => C.security(this));
      a('remove_security', tr('Remove security'), () => C.removeSecurity(this));
      a('sanitize', tr('Sanitize document...'), () => C.sanitize(this));
      a('find_pii', tr('Find personal information...'), () => GP.pii.open(this), '', { short: tr('Find personal info'), tip: tr('Finds names, phone numbers, emails, card and account numbers on every page, shows them for review, then redacts what you keep ticked') });
      a('multi_sign', tr('Multi-place signature or initials...'), () => C.multiPlace(this));
      a('apply_placeholders', tr('Apply all signature placeholders'), () => C.applyPlaceholders(this));
      a('digisign', tr('Digitally sign with certificate...'), () => C.digitalSign(this));
      a('unlock', tr('Unlock with password...'), () => this.openDialog(), '', nd);
      // Forms
      a('next_field', tr('Next form field'), () => GP.forms.nextField(v(), v().currentPage(), null, 1));
      a('prev_field', tr('Previous form field'), () => GP.forms.nextField(v(), v().currentPage(), null, -1));
      a('reset_form', tr('Reset form'), () => C.resetForm(this));
      a('export_form', tr('Export form data (.json)...'), () => C.exportForm(this));
      a('form_rules', tr('Calculations and checks...'), () => GP.formCalc.open(this), '', { short: tr('Calculations'), tip: tr('Add up fields, work out a formula, require a field or limit it to a range - in Guava and in Acrobat and Foxit too') });
      a('form_check', tr('Check the form'), () => GP.formCalc.checkCommand(this), '', { short: tr('Check form'), tip: tr('Works out every calculated field and lists what is missing or out of range') });
      a('form_detect', tr('Find the fields on this form...'), () => GP.formDetect.open(this), '', { short: tr('Find fields'), tip: tr('Reads the boxes, ruled lines and tick boxes drawn on the page and turns them into fields you can fill in') });
      // Pages
      a('rot_l', tr('Rotate page left'), () => this.pageOp('rot', -90), 'Ctrl+Shift+-');
      a('rot_r', tr('Rotate page right'), () => this.pageOp('rot', 90), 'Ctrl+Shift+=');
      a('del_page', tr('Delete pages'), () => this.pageOp('del'));
      a('move_up', tr('Move page up'), () => this.pageOp('move', -1));
      a('move_down', tr('Move page down'), () => this.pageOp('move', 1));
      a('insert_pdf', tr('Insert pages from file...'), () => C.insertFromFile(this));
      a('combine', tr('Combine files...'), () => C.combine(this), '', nd);
      a('from_images', tr('Create PDF from images...'), () => C.fromImages(this), '', nd);
      a('insert_blank', tr('Insert blank page after current'), () => this.pageOp('blank'));
      a('extract', tr('Extract pages to new file...'), () => C.extract(this));
      a('dup_pages', tr('Duplicate pages'), () => this.pageOp('dup'));
      a('split_doc', tr('Split document...'), () => C.splitDoc(this));
      a('uncrop', tr('Remove crop...'), () => C.uncrop(this));
      a('sheet_links', tr('Auto-link sheet tags (plans, sections, elevations)...'), () => GP.sheetLinks.run(this), 'Ctrl+Shift+K', { short: tr('Auto-link tags'), tip: tr('One command: links every detail, section and elevation tag to its sheet and to the drawing on it') });
      a('page_labels', tr('Page labels (numbering)...'), () => C.pageLabels(this));
      a('page_groups', tr('Group pages by sheet type and trade...'), () => GP.pageGroups.open(this), '', { short: tr('Group pages'), tip: tr('Sorts the sheets into plans, ceiling plans, exterior and interior elevations, sections, details... and into the trades each concerns - millwork, tile and stone, masonry, painting, mechanical, electrical, plumbing - as bookmarks, PDFs or a list') });
      a('sheet_index', tr('Sheet index and bookmarks...'), () => GP.sheetIndex.open(this), '', { short: tr('Sheet index'), tip: tr('Reads the sheet number and title out of every title block, then makes bookmarks, page labels and an index sheet') });
      a('stitch', tr('Stitch sheets...'), () => GP.planTools.stitch(this), '', { short: tr('Stitch sheets'), tip: tr('Join sheets of a plan split over several sheets into one sheet, side by side or one above the other, with borders trimmed') });
      a('changes', tr('Find changes (cloud them)...'), () => GP.planTools.changes(this), '', { short: tr('Find changes'), tip: tr('Compare the old and new version of a drawing set and cloud every changed area on the new one, with a list') });
      for (const [k, l] of Object.entries(GP.planTools.TARGETS)) a('convert_' + k, tr('Convert to: {t}').replace('{t}', l), () => GP.planTools.convert(this, k), '', { short: l });
      a('reverse', tr('Reverse page order'), () => C.reverse(this));
      a('precision', tr('Precision...'), () => C.precision(this), '', { short: tr('Precision'), tip: tr('How precisely measurements are shown: to 1/16", 1/32", 1/64"... or to 0.01, 0.001...') });
      // AI
      a('ai_panel', tr('AI assistant'), () => this.toggleRight('ai'), 'Ctrl+Alt+I', Object.assign({ check: () => this.rightTab === 'ai' && !this.right.hidden, tip: tr('Ask an AI about the open drawings; it can read, measure and mark up (Ctrl+Alt+I)') }, nd));
      a('ai_review', tr('AI review of this sheet'), () => GP.skills.run(this, 'review'), '', { short: tr('AI review'), tip: tr('The AI looks over the current sheet for issues and clouds each one with a comment') });
      a('ai_rooms', tr('AI: measure every room on this sheet'), () => GP.skills.run(this, 'rooms'), '', { short: tr('AI rooms') });
      a('skills', tr('AI skills...'), () => GP.skills.manage(this), '', Object.assign({ short: tr('Skills'), tip: tr('Jobs you have taught the assistant: make, change and share them. Each one becomes a button, a tool in the Tool Chest and a command of its own') }, nd));
      a('skill_new', tr('Teach the assistant a skill...'), () => GP.skills.editor(this), '', Object.assign({ short: tr('New skill'), tip: tr('Write down a job in your own words so you can ask for it by name from now on') }, nd));
      a('studio_panel', tr('Room panel'), () => this.toggleLeft('room'), 'Ctrl+Alt+S', Object.assign({ short: tr('Room'), check: () => this.leftTab === 'room' && !this.left.hidden, tip: tr('The room you are in - who is here, the chat, and the places people point at - beside the drawing, with Properties and the tools on the other side') }, nd));
      a('studio_start', tr('Start a session...'), () => GP.studio.start(this), '', Object.assign({ short: tr('Start session'), tip: tr('Share the open drawings so others can mark them up with you at the same time') }, nd));
      a('studio_join', tr('Join a session...'), () => GP.studio.join(this), '', Object.assign({ short: tr('Join session') }, nd));
      a('studio_invite', tr('Invite people...'), () => GP.studio.link ? GP.studio.showInvite(GP.studio.link) : this.status(tr('Start or join a session first')), '', Object.assign({ short: tr('Invite') }, nd));
      a('studio_rooms', tr('Rooms'), () => this.toggleLeft('room'), '', Object.assign({ short: tr('Rooms'), tip: tr('The rooms you can walk into: click one to join. No addresses, no links') }, nd));
      a('studio_accounts', tr('Accounts and licences...'), () => GP.studioRooms.accounts(this), '', Object.assign({ short: tr('Accounts'), tip: tr('Who can sign in, which computer each licence is on, and freeing one so it can move') }, nd));
      a('studio_people', tr('People and groups...'), () => GP.studioRooms.directory(this), '', Object.assign({ short: tr('People'), tip: tr('Your firm, your groups, and the guests from other firms: who may open rooms, and who has been taken off') }, nd));
      a('studio_setup', tr('Paste a setup code...'), () => GP.studio.applySetup(this), '', Object.assign({ short: tr('Set up'), tip: tr('One line from your administrator sets up every Studio server your firm runs') }, nd));
      a('studio_setup_copy', tr('Copy the setup code for my team'), () => GP.studioRooms.copySetup(this), '', Object.assign({ short: tr('Setup code') }, nd));
      a('studio_servers', tr('Studio servers...'), () => GP.studio.serverManager(this), '', Object.assign({ short: tr('Servers'), tip: tr('The Studio servers your firm runs, one per country or office: picked by name when starting or joining a session') }, nd));
      a('studio_add_doc', tr('Add a document to the session...'), () => GP.studioLive.addDocs(this), '', Object.assign({ short: tr('Add document'), tip: tr('Put another PDF that is open here into the session, so everyone gets it and its markups are shared too') }, nd));
      a('studio_cursors', tr('Show everyone\'s cursors'), () => GP.studioLive.setOn(!GP.studioLive.on()), '', Object.assign({ short: tr('Cursors'), check: () => GP.studioLive.on(), tip: tr('Each person\'s pointer on the sheet with their name beside it, and what they have picked') }, nd));
      a('studio_follow', tr('Follow someone...'), () => GP.studioLive.followPick(this), '', Object.assign({ short: tr('Follow'), tip: tr('Your view goes where theirs goes: the same sheet, page and part of the drawing') }, nd));
      a('studio_record', tr('Session record...'), () => GP.studio.link ? GP.studio.record() : this.status(tr('Start or join a session first')), '', Object.assign({ short: tr('Record') }, nd));
      a('studio_leave', tr('Leave session'), () => GP.studio.leave(false), '', Object.assign({ short: tr('Leave') }, nd));
      a('project_open', tr('Open a project folder...'), async () => { if (!(GP.host && GP.host.projPick)) return GP.dialogs.alert(tr('Project folders need the Guava PDF desktop app.')); const f = await GP.host.projPick(); if (f) { GP.settings.set('studio_project', f); this.showLeft('room'); } }, '', Object.assign({ short: tr('Project') }, nd));
      a('project_checkin', tr('Check in'), () => { const d = this.doc(); if (d && d._proj && d._proj.out) GP.studio.checkin(this, d); else this.status(tr('This document is not checked out from a project')); }, '', { short: tr('Check in') });
      a('ai_settings', tr('AI settings...'), () => GP.ai.settings().then(() => this.assistant && this.assistant.who()), '', Object.assign({ short: tr('AI settings') }, nd));
      a('ai_connect', tr('Connect AI apps (MCP)...'), () => GP.ai.connect(this), '', Object.assign({ short: tr('Connect AI apps'), tip: tr('Let Claude Desktop, Claude Code, ChatGPT, Gemini, Copilot and other MCP apps use Guava PDF') }, nd));
      // Help
      a('manual', tr('User manual'), () => GP.manual.show(), 'F1', nd);
      a('palette', tr('Command palette...'), () => this.palette(), 'Ctrl+Shift+P', nd);
      a('license', tr('License...'), () => GP.license.showInfo(), '', nd);
      a('account', tr('Your account'), () => (GP.account && GP.account.signedIn() ? GP.account.showInfo() : GP.license.showInfo()), '', Object.assign({ tip: tr('Who is signed in on this computer, and signing out') }, nd));
      // Exchange: the job as data, out and back in
      a('xch_out', tr('Send out as data...'), () => GP.exchangeUI.sendOut(this), '', Object.assign({ short: tr('Send out'), tip: tr('Sheets, markups, a takeoff, a standards check, a submittal package or a set to take onto site - as data any program can read') }, nd));
      a('xch_in', tr('Bring in data...'), () => GP.exchangeUI.bringInFile(this), '', Object.assign({ short: tr('Bring in'), tip: tr('Markups, a takeoff or a set coming back from site') }, nd));
      a('xch_rev', tr('What changed, and what it costs...'), () => GP.exchangeUI.revision(this), '', Object.assign({ short: tr('What changed'), tip: tr('Takes the quantities off two revisions and subtracts') }, nd));
      a('xch_check', tr('Check against our standard...'), () => GP.exchangeUI.check(this, this.doc(), null), '', Object.assign({ short: tr('Standards check'), tip: tr('Run the office checklist over the sheets before they go out') }, nd));
      a('updates', tr('Check for updates...'), () => GP.updates.dialog(this), '', Object.assign({ tip: tr('Guava PDF keeps itself up to date from your Studio server; this asks now') }, nd));
      a('about', tr('About'), () => C.about(this), '', nd);
      a('esc', tr('Cancel'), () => this.escape(), 'Escape', nd);
    }

    menus() {
      const exp = GP.exporter.FORMATS.map(f => 'export_' + f[0]);
      return [
        [tr('File'), ['new', 'open', 'save', 'save_as', '-', [tr('Cloud storage'), ['cloud_open', 'cloud_save', 'cloud_link', '-', 'cloud_accounts']], '-', [tr('Export to'), exp], [tr('Exchange'), ['xch_out', 'xch_in', '-', 'xch_rev', 'xch_check']], 'compare', '-', 'print', 'print_batch', '-', 'prefs', [tr('Settings'), ['settings_restore', 'settings_undo', '-', 'settings_export', 'settings_import']], '-', 'close']],
        [tr('Edit'), ['undo', 'redo', '-', 'cut', 'copy', 'paste', 'duplicate', 'delete_annot', 'select_all', '-', 'find', 'find_next', 'find_prev', 'replace', 'edit_here']],
        [tr('View'), ['zoom_in', 'zoom_out', 'fit_width', 'fit_page', 'actual', '-', 'layout_single', 'layout_continuous', [tr('Go to'), ['next_page', 'prev_page', 'first_page', 'last_page', 'goto_page', '-', 'prev_view', 'next_view']], [tr('Split screen'), ['split_v', 'split_h', 'split_grid', 'split_off', '-', 'split_sync', 'popout']], '-', [tr('Panels'), ['sidebar', 'set_panel', 'bookmarks', 'layers', 'props', 'markups', 'chest']], [tr('Display'), ['night', 'thin_lines', 'contrast_up', 'contrast_down', 'lines_heavier', 'lines_thinner', 'display_reset', 'hl_fields', 'show_markups', '-', 'grid', 'grid_settings', '-', 'cursor_settings']], [tr('Drawing aids'), ['snap_grid', 'osnap', 'osnap_settings', 'ortho', 'snap_page']], [tr('Mouse and scrolling'), ['mouse_standard', 'mouse_hand', 'mouse_cad', '-', 'free_pan', 'page_wheel', 'arrow_pages']], '-', [tr('Workspace'), GP.ribbon.list().map(w => 'ws_' + w.id).concat(['-', 'workspace_customize', 'workspace_new'])], [tr('Theme'), ['theme_light', 'theme_dark', 'theme_system']], [tr('Toolbars'), ['ribbon', 'labels', 'collapse', 'qat', 'qat_custom']], '-', 'shortcuts', 'customize', 'tool_settings']],
        [tr('Arrange'), [[tr('Convert to'), Object.keys(GP.planTools.TARGETS).map(k => 'convert_' + k)], '-', 'bring_front', 'send_back', '-', 'align_left', 'align_center', 'align_right', 'align_top', 'align_middle', 'align_bottom', 'align_dist_h', 'align_dist_v', '-', 'group', 'ungroup', 'lock', 'unlock_all']],
        [tr('CAD'), [[tr('Draw'), GP.Cad.DRAW.map(c => 'cmd_' + c)], [tr('Text and dimensions'), GP.Cad.ANNOTATE.map(c => 'cmd_' + c)], [tr('Modify'), GP.Cad.MODIFY.slice(0, 16).map(c => 'cmd_' + c)], [tr('Modify: more'), GP.Cad.MODIFY.slice(16).map(c => 'cmd_' + c).concat(['cmd_arrayrect', 'cmd_arraypolar', 'cmd_arraypath', 'cmd_oops'])], [tr('Inquiry'), GP.Cad.INQUIRY.map(c => 'cmd_' + c)], [tr('Layers'), GP.Cad.LAYERS.map(c => 'cmd_' + c)], [tr('Blocks'), GP.Cad.BLOCKS.map(c => 'cmd_' + c)], [tr('External references'), GP.Cad.XREFS.map(c => 'cmd_' + c)], [tr('Constraints'), GP.Cad.CONSTRAINTS.map(c => c === '|' ? '-' : 'cmd_' + c)], [tr('Zoom and view'), ['cmd_zoom', 'cmd_pan', 'cmd_regen']], 'cad_trim_mode', '-', 'osnap', 'osnap_settings', 'ortho', '-', [tr('By typed values'), ['cad_move', 'cad_copy', 'cad_rotate', 'cad_scale', 'cad_mirror_h', 'cad_mirror_v', 'cad_array', 'cad_offset']], 'tool_editobjects', '-', 'cad_bar', 'cmdline', 'cad_help'].filter(x => Array.isArray(x) || x === '-' || this.actions[x])],
        [tr('Tools'), (() => {
          const ids = TOOLS.map(t => t[0]), pick = l => l.filter(x => ids.includes(x)).map(x => 'tool_' + x);
          const groups = [[tr('Text review'), ['highlight', 'underline', 'strikeout', 'squiggly', 'comment', 'note']], [tr('Text'), ['textbox', 'callout', 'date']], [tr('Shapes'), ['rect', 'ellipse', 'cloud', 'circle', 'polygon', 'mask']], [tr('Lines'), ['line', 'arrow', 'polyline', 'arc', 'curve', 'ink']], [tr('Insert'), ['stamp', 'image', 'attach', 'signature', 'initials', 'placeholder', 'redact']]];
          const used = new Set([].concat(...groups.map(g => g[1])));
          const top = ['select', 'hand', 'edittext', 'eraser'].filter(x => ids.includes(x)).map(x => 'tool_' + x);
          const rest = ids.filter(x => !used.has(x) && !['select', 'hand', 'edittext', 'eraser'].includes(x)).map(x => 'tool_' + x);
          return top.concat(['-'], groups.map(([t, l]) => [t, pick(l)]).filter(g => g[1].length), rest.length ? [[tr('More'), rest]] : [], ['-', [tr('Edit content'), ['tool_addtext', 'tool_erasecontent', 'cmd_cmove', 'cmd_ccopy', 'tool_link', 'tool_crop']], [tr('Capture'), ['tool_capture', 'cmd_snapshot']], '-', 'setup_sig', 'setup_init', 'stamps', 'author', '-', 'ocr', 'ocr_review', 'spell', '-', 'macro_record', 'macros']);
        })()],
        [tr('Document'), [[tr('Drawing set'), ['set_new', 'set_panel', 'set_slip', '-', 'set_next', 'set_prev', '-', 'set_log', 'set_combine']], '-', 'header', 'watermark', 'background', 'remove_wm', 'remove_bg', 'remove_hf', '-', 'bookmarks', 'sheet_index', 'page_groups', 'attachments', 'doc_props', '-', [tr('Redaction'), ['tool_redact', 'search_redact', 'find_pii', 'apply_redact', 'apply_sel_redact']], '-', 'web_page', 'batch', [tr('Macros'), ['macro_record', 'macros']], '-', 'preflight', 'compress', 'file_size', 'pdfa', 'flatten', 'unflatten']],
        [tr('Measure'), ['set_scale', 'sheet_scales', 'viewports', 'precision', '-'].concat(MEASURE_TOOLS.map(t => 'tool_' + t[0])).concat(['-', 'room_settings', [tr('Spaces'), ['space_make', 'spaces']], '-', [tr('Takeoff'), ['takeoff_panel', 'costed_takeoff', 'takeoff_columns', '-', 'count_symbol', 'count_symbols', 'count_group', '-', 'measure_segments', 'segment_list', '-', 'measure_cutout', 'measure_cutout_clear']], '-', 'measure_summary', 'qlink'])],
        [tr('Review'), ['markups', 'next_markup', 'prev_markup', 'show_markups', '-', 'status_sets', 'sequences', 'renumber', '-', 'photo_add', '-', 'summary', 'review_log', 'compare', 'changes', 'compare_batch', '-', 'spell', 'rewrite', 'translate', 'read_aloud', '-', 'delete_markups', 'flatten_markups', 'unflatten']],
        [tr('Protect'), ['setup_sig', 'setup_init', 'tool_signature', 'tool_initials', 'multi_sign', 'sign_batch', 'tool_placeholder', 'apply_placeholders', '-', 'digisign', '-', 'security', 'remove_security', 'unlock', '-', [tr('Redaction'), ['tool_redact', 'search_redact', 'find_pii', 'apply_redact', 'apply_sel_redact']], 'sanitize']],
        [tr('Forms'), FORM_TOOLS.map(t => 'tool_' + t[0]).concat(['-', 'form_detect', '-', 'hl_fields', 'next_field', 'prev_field', '-', 'form_rules', 'form_check', '-', 'reset_form', 'export_form'])],
        [tr('Pages'), ['rot_l', 'rot_r', '-', 'insert_blank', 'insert_pdf', 'dup_pages', 'del_page', [tr('Put pages in order'), ['move_up', 'move_down', 'reverse']], [tr('Split and combine'), ['extract', 'split_doc', 'combine', 'from_images']], '-', 'tool_crop', 'uncrop', 'page_labels', 'sheet_index', 'page_groups', 'sheet_links', 'stitch', '-', 'ocr', 'ocr_review', '-', 'web_page', 'batch']],
        [tr('AI'), ['ai_panel', 'ai_review', 'ai_rooms', '-', 'skills', 'skill_new', '-', 'translate', 'read_aloud', 'sheet_index', '-', 'ai_settings', 'ai_connect']],
        [tr('Studio'), ['studio_panel', '-', 'studio_start', 'studio_join', 'studio_invite', 'studio_add_doc', '-', 'studio_accounts', 'studio_people', 'studio_servers', 'studio_setup', 'studio_setup_copy', '-', 'studio_follow', 'studio_cursors', '-', 'studio_record', 'studio_leave', '-', 'project_open', 'project_checkin']],
        [tr('Help'), ['manual', 'palette', 'shortcuts', '-', 'settings_restore', '-', 'account', 'license', 'updates', 'about']],
      ];
    }

    // ---------------------------------------------------------------- UI
    buildUI() {
      const r = this.root;
      r.innerHTML = `
        <div class="menubar" role="menubar"></div>
        <div class="ribbon"></div>
        <div class="tabbar"><div class="tabs"></div><div class="search"><input type="search" placeholder="${tr('Find')} (Ctrl+F)"><span class="search-count"></span></div></div>
        <div class="workspace">
          <div class="side left" hidden><div class="side-tabs"></div><div class="side-body"></div></div>
          <div class="center"><div class="views"></div><div class="bottom" hidden></div></div>
          <div class="side right" hidden><div class="side-tabs"></div><div class="side-body"></div></div>
        </div>
        <div class="statusbar"><div class="st-left"><span class="st-toggles"></span><span class="st-msg"></span></div><div class="st-view"></div><div class="st-nav"></div><div class="st-right"><span class="st-pos"></span><span class="st-display"></span><span class="st-scale"></span><span class="st-size"></span><span class="st-layout"></span><span class="st-zoom"></span></div></div>`;
      this.menubar = r.querySelector('.menubar');
      this.ribbonEl = r.querySelector('.ribbon');
      this.tabsEl = r.querySelector('.tabs');
      this.viewsEl = r.querySelector('.views');
      this.panes = new GP.Panes(this);
      this.left = r.querySelector('.side.left');
      this.right = r.querySelector('.side.right');
      this.bottom = r.querySelector('.bottom');
      this.statusMsg = r.querySelector('.st-msg');
      this.buildToggles();
      this.cad = new GP.Cad(this);                  // CAD commands and the command line
      GP.on('cursor', (v, i, p) => { this._cursor = { v, i, p, t: Date.now() }; });
      // leaving the window: something may be copied elsewhere, so the next paste asks the system first
      window.addEventListener('blur', () => { this._clipFresh = false; });
      this.searchBox = r.querySelector('.search input');
      this.searchBox.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') this.find(e.shiftKey); if (e.key === 'Escape') { this.searchBox.value = ''; this.clearSearch(); this.view() && this.view().el.focus(); } });
      this.searchBox.addEventListener('input', GP.debounce(() => this.runSearch(), 350));
      this.ribbonMode = GP.settings.get('ribbon', true);
      this.labels = GP.settings.get('labels', true);
      this.buildMenus();
      this.buildRibbon();
      // side panels
      this.leftTab = 'thumbs';
      const lt = this.left.querySelector('.side-tabs');
      [['thumbs', tr('Pages')], ['room', tr('Room')], ['sets', tr('Set')], ['bookmarks', tr('Bookmarks')], ['layers', tr('Layers')], ['attachments', tr('Files')]].forEach(([k, l]) => {
        const b = document.createElement('button'); b.textContent = l; b.dataset.k = k; b.onclick = () => this.showLeft(k); lt.appendChild(b);
      });
      this.rightTab = 'props';
      const rt = this.right.querySelector('.side-tabs');
      [['props', tr('Properties')], ['chest', tr('Tool chest')], ['takeoff', tr('Takeoff')], ['ai', tr('AI')]].forEach(([k, l]) => {
        const b = document.createElement('button'); b.textContent = l; b.dataset.k = k; b.onclick = () => this.showRight(k); rt.appendChild(b);
      });
      this.thumbs = new GP.panels.Thumbnails(this, Object.assign(document.createElement('div'), { className: 'thumbs', tabIndex: 0 }));
      this.markupsList = new GP.panels.MarkupsList(this, this.bottom);
      if (GP.settings.get('left_open', true)) this.showLeft('thumbs');
      if (GP.settings.get('right_open', false)) this.showRight('props');
      this.addSplitters();
      // Updates: tell the shell this version started cleanly, then let it look for a newer one in
      // the background. Nothing interrupts the person: a word appears in the status bar when there
      // is something to say, and the new version comes in on the next restart.
      if (GP.updates) setTimeout(() => { try { GP.updates.start(this); } catch (e) { } }, 1200);
      // Signing in: keep the seat alive while the app is open. One license works on one computer at
      // a time, so if the seat is freed elsewhere this copy is told and asks to sign in again.
      if (GP.account && GP.account.signedIn()) setTimeout(() => { try { GP.account.watch(this); } catch (e) { } }, 1500);
    }
    addSplitters() {
      const mk = (panel, side) => {
        const s = document.createElement('div'); s.className = 'splitter ' + side;
        panel.appendChild(s);
        s.onpointerdown = e => {
          e.preventDefault();
          const x0 = e.clientX, y0 = e.clientY, w0 = panel.offsetWidth, h0 = panel.offsetHeight;
          const mv = ev => {
            if (side === 'bottom') panel.style.height = GP.clamp(h0 - (ev.clientY - y0), 80, window.innerHeight * 0.7) + 'px';
            else panel.style.width = GP.clamp(w0 + (side === 'left' ? ev.clientX - x0 : x0 - ev.clientX), 140, 600) + 'px';
          };
          const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); this.allViews().forEach(v => v._schedule()); };
          window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
        };
      };
      mk(this.left, 'left'); mk(this.right, 'right'); mk(this.bottom, 'bottom');
    }
    buildMenus() {
      const mb = this.menubar;
      mb.innerHTML = `<div class="brand" title="Guava PDF by A2Z Millwork">${GP.logoMark(22)}${GP.wordmark()}</div>`;
      const build = (items) => {
        const m = document.createElement('div'); m.className = 'menu';
        for (const it of items) {
          if (it === '-') { m.appendChild(Object.assign(document.createElement('div'), { className: 'sep' })); continue; }
          if (Array.isArray(it)) {
            const sub = document.createElement('div'); sub.className = 'item sub';
            sub.innerHTML = `<span class="ck"></span><span>${GP.esc(it[0])}</span><span class="sc">▸</span>`;
            sub.appendChild(build(it[1]));
            // a submenu sits inside a menu that may be scrolling, so it is placed against the window
            sub.addEventListener('mouseenter', () => this.placeSub(sub));
            sub.addEventListener('pointerdown', () => this.placeSub(sub));
            m.appendChild(sub); continue;
          }
          const a = this.actions[it];
          if (!a) continue;
          const el = document.createElement('div'); el.className = 'item'; el.dataset.act = it;
          el.innerHTML = `<span class="ck">${a.check ? '' : `<span class="mi">${GP.icon(GP.ribbon.iconFor(this, it), 16)}</span>`}</span><span>${GP.esc(a.label)}</span><span class="sc">${GP.esc(GP.keyLabel(a.shortcut))}</span>`;
          if (a.tip) el.title = a.tip;
          // a drawing tool also says how it is used: pressing once or dragging is what people guess wrong
          if (GP.toolHint && a.tool) { const how = GP.toolHint.how(a.tool); if (how) el.title = [(a.tip || a.label), how].filter(Boolean).join('\n'); }
          el.onclick = e => { e.stopPropagation(); this.closeMenus(); this.run(it); };
          m.appendChild(el);
        }
        return m;
      };
      for (const [title, items] of this.menus()) {
        const top = document.createElement('div');
        top.className = 'top';
        top.textContent = title;
        const menu = build(items);
        top.appendChild(menu);
        // keep a menu (and its submenus) on the screen near the right edge
        const fit = () => {
          const m = top.querySelector(':scope > .menu'); m.style.left = ''; m.scrollTop = 0;
          const r = m.getBoundingClientRect(); if (r.right > innerWidth - 4) m.style.left = Math.round(innerWidth - 4 - r.right) + 'px';
        };
        top.onclick = e => { e.stopPropagation(); const open = top.classList.contains('open'); this.closeMenus(); if (!open) { this.refreshChecks(); top.classList.add('open'); mb.classList.add('active'); fit(); } };
        top.onmouseenter = () => { if (mb.classList.contains('active') && !top.classList.contains('open')) { this.closeMenus(); this.refreshChecks(); top.classList.add('open'); mb.classList.add('active'); fit(); } };
        mb.appendChild(top);
      }
      mb.insertAdjacentHTML('beforeend', `<div class="maker">by <b>A2Z Millwork</b></div><div class="hdr-right"><span class="hdr-qat"></span></div>`);
      mb.querySelector('.hdr-right').appendChild(GP.ribbon.switcher(this));
      if (this.quick && this.quick.pos === 'header') this.quick.place();
      if (!this._menuClose) { this._menuClose = true; document.addEventListener('click', () => this.closeMenus()); }
    }
    /** Put a submenu beside its row and inside the window: to the left when there is no room on the
     *  right, lifted up when it would hang off the bottom. It is position: fixed, so a parent menu
     *  that is scrolling cannot clip it. */
    placeSub(sub) {
      const sm = sub.querySelector(':scope > .menu');
      if (!sm) return;
      const show = sm.style.display, vis = sm.style.visibility;
      sm.style.visibility = 'hidden'; sm.style.display = 'block';
      sm.style.left = '0px'; sm.style.top = '0px';
      const w = sm.offsetWidth, h = sm.offsetHeight, r = sub.getBoundingClientRect();
      let left = r.right - 2;
      if (left + w > innerWidth - 4) left = Math.max(4, r.left - w + 2);
      let topY = r.top - 5;
      if (topY + h > innerHeight - 6) topY = Math.max(6, innerHeight - 6 - h);
      sm.style.left = Math.round(left) + 'px';
      sm.style.top = Math.round(topY) + 'px';
      sm.style.display = show; sm.style.visibility = vis;
      sm.scrollTop = 0;
    }
    closeMenus() { this.menubar.querySelectorAll('.open').forEach(x => x.classList.remove('open')); this.menubar.classList.remove('active'); }
    refreshChecks() {
      this.updateToggles && this.root.querySelector('.st-toggles') && this.updateToggles();
      [...this.root.querySelectorAll('[data-act]'), ...document.querySelectorAll('.rp-pop [data-act]')].forEach(el => {
        const a = this.actions[el.dataset.act];
        if (!a || !a.check) return;
        const on = !!a.check();
        el.classList.toggle('checked', on);
        const ck = el.querySelector('.ck'); if (ck) ck.textContent = on ? '✓' : '';
      });
    }
    ribbonTabs() { return GP.ribbon.flat(this); }
    buildRibbon() { GP.ribbon.build(this); }

    // ---------------------------------------------------------------- side panels
    showLeft(k) {
      this.left.hidden = false; this.leftTab = k; GP.settings.set('left_open', true);
      this.left.classList.toggle('wide', k === 'room');          // the room needs room: names, chat, points
      this.left.querySelectorAll('.side-tabs button').forEach(b => b.classList.toggle('on', b.dataset.k === k));
      const body = this.left.querySelector('.side-body');
      body.innerHTML = '';
      if (k === 'thumbs') { body.appendChild(this.thumbs.el); this.thumbs.refresh(); }
      else if (k === 'room') GP.studio.panel(this, body);
      else GP.panels[k](this, body);
      this.allViews().forEach(v => v._schedule());
      this.refreshChecks();
    }
    toggleLeft(k) { if (!this.left.hidden && this.leftTab === k) { this.left.hidden = true; GP.settings.set('left_open', false); this.allViews().forEach(v => v._schedule()); } else this.showLeft(k); this.refreshChecks(); }
    showRight(k) {
      this.right.hidden = false; this.rightTab = k; GP.settings.set('right_open', true);
      this.right.querySelectorAll('.side-tabs button').forEach(b => b.classList.toggle('on', b.dataset.k === k));
      this.refreshSide();
      this.allViews().forEach(v => v._schedule());
      this.refreshChecks();
    }
    toggleRight(k) { if (!this.right.hidden && this.rightTab === k) { this.right.hidden = true; GP.settings.set('right_open', false); this.allViews().forEach(v => v._schedule()); } else this.showRight(k); this.refreshChecks(); }
    showProperties() { this.showRight('props'); }
    toggleBottom() { this.bottom.hidden = !this.bottom.hidden; if (!this.bottom.hidden) this.markupsList.refresh(); this.allViews().forEach(v => v._schedule()); this.refreshChecks(); }
    refreshSide(selectionOnly) {
      if (!this.right.hidden) {
        const body = this.right.querySelector('.side-body');
        if (this.rightTab === 'props') GP.panels.properties(this, body);
        else if (selectionOnly) { /* the assistant, Studio and the tool chest do not show the selection */ }
        else if (this.rightTab === 'ai') GP.ai.panel(this, body);
        else if (this.rightTab === 'takeoff') GP.takeoff.panel(this, body); else GP.panels.chest(this, body);
      }
      if (!this.bottom.hidden) { if (selectionOnly && this.markupsList.syncSelection) this.markupsList.syncSelection(); else this.markupsList.refresh(); }
    }
    redrawAll() { this.allViews().forEach(v => v.pages.forEach(p => v.drawMarkups(p.i))); }

    // ---------------------------------------------------------------- tools
    /** Cutouts: with one area selected, the next polygons drawn are cut out of it. */
    startCutout() {
      const v = this.view(), sel = v ? v.selected() : [];
      const m = sel.length === 1 && ['m_area', 'm_perimeter', 'm_volume'].includes(sel[0].kind) ? sel[0] : null;
      if (!m) { this.status(tr('Select one Area, Perimeter or Volume measurement first, then Add cutout')); return false; }
      this.setTool('m_area');
      this._cutout = { doc: v.doc, id: m.id };
      this.status(tr('Cutout: click the corners of the part to take out of the area, double-click to finish. Draw more, or Esc when done'));
      return true;
    }
    cutoutAdding(doc, m) {
      const c = this._cutout;
      if (!c || c.doc !== doc || m.kind !== 'm_area' || !m.pts || m.pts.length < 3) return false;
      const t = doc.find(c.id);
      if (!t || t.page !== m.page) { this._cutout = null; return false; }
      t.props.holes = (t.props.holes || []).concat([m.pts.map(q => [q[0], q[1]])]);
      t.modified = GP.pdfDate ? GP.pdfDate() : t.modified;
      m._drop = true;
      const txt = GP.measure.measureText(t.kind, t.pts, doc.scaleFor(t), '', t.props).split('\n');
      this.status(tr('Cutout taken out: ') + txt[0] + (txt[2] ? '  (' + txt[2] + ')' : ''));
      setTimeout(() => { const v = this.view(); if (v && v.doc === doc) v.select([t.id]); });
      return true;
    }
    clearCutouts() {
      const v = this.view(), list = v ? v.selected().filter(m => m.props && m.props.holes && m.props.holes.length) : [];
      if (!list.length) { this.status(tr('None of the selected markups has cutouts')); return; }
      v.doc.pushUndo(tr('Remove cutouts'));
      list.forEach(m => { delete m.props.holes; delete m.props.holePerim; });
      v.doc.updateMarkups(list);
    }
    /** A tool picked by the person (button, key, menu): whatever command is going on ends and the new
     *  tool is in hand at once - nothing to get out of first. (Hand alone is see-through: it pans and
     *  the command carries on.) */
    pickTool(t) {
      if (t !== 'hand' && this.cad && this.cad.busy && this.cad.busy()) { try { this.cad.cancel(); } catch (e) { } }
      const v = this.view();
      if (v && v.tools.between) v.tools.cancel();
      return this.setTool(t);
    }
    setTool(t) {
      // in a room you were put in to look at, drawing tools do not come into your hand at all
      if (GP.studio && GP.studio.readOnly && GP.studio.readOnly() && !['select', 'hand'].includes(t)) {
        this.status(tr('You are in this room to look, not to mark up. Ask the host to change that.'));
        t = 'select';
      }
      // a tool picked anywhere but the tool chest ends the chest's tool
      if (GP.chest && !GP.chest._setting) { GP.chest.active = null; GP.chest.stopPlacing(this); }
      const v = this.view();
      if (v) v.tools.cancel();
      // picking a drawing tool ends a CAD command still waiting for points (as in AutoCAD)
      if (t !== 'select' && t !== 'hand' && this.cad && this.cad.busy && this.cad.busy()) { try { this.cad.cancel(); } catch (e) { } }
      if (GP.dfill && t !== 'dfill') GP.dfill.stop(this);
      if (t !== 'm_area') this._cutout = null;
      // a new tool, so whether the I-beam is showing is not yet known: the page under the pointer
      // works it out on the next move (Redact depends on whether there are words there)
      this.textCursor = false;
      if (GP.cursorFx) setTimeout(() => GP.cursorFx.refreshAll());
      this.tool = t;
      if (t === 'dfill' && GP.dfill) GP.dfill.showBar(this);
      if (this.root && this.root.querySelector('.st-view')) this.paintViewBar();
      if (t !== 'select' && v && v.selection.size && !['eraser'].includes(t)) v.select([]);
      this.chestItem = null;
      this.root.classList.toggle('tool-hand', t === 'hand');
      const a = ALL_TOOLS.find(x => x[0] === t);
      if (a) this.status(a[3]);
      if (GP.toolHint) GP.toolHint.update(this);          // and a bar that stays while it is in hand
      if ((t === 'signature' || t === 'initials') && !GP.signatures.get(t)) GP.commands.setupSignature(this, t);
      if (t === 'link' || t === 'f_text' || this.hlFields) this.redrawAll();
      this.refreshChecks();
      this.refreshSide();
    }
    setMouse(m) { this.mouseMode = m; GP.settings.set('mouse_mode', m); this.refreshChecks(); }
    applyTheme(t) {
      this.theme = t; GP.settings.set('theme', t);
      const dark = t === 'dark' || (t === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      this.panes && this.panes.syncTheme();
      this.refreshChecks();
    }
    toolMenu(tool, x, y) {
      const C = GP.commands;
      if (tool === 'stamp') {
        const items = GP.stamps.PRESETS.concat(GP.stamps.FORM_PRESETS).map(l => ({ label: l.replace(GP.stamps.FORM_PREFIX, tr('Fill-in: ')), fn: () => { const st = GP.annotations.style('stamp'); st.label = l; GP.annotations.saveStyle('stamp', st); this.setTool('stamp'); } }));
        GP.stamps.library().forEach(l => items.push({ label: tr('Image: ') + l.name, fn: () => { const st = GP.annotations.style('stamp'); st.label = GP.stamps.IMAGE_PREFIX + l.name; GP.annotations.saveStyle('stamp', st); this.setTool('stamp'); } }));
        items.push('-', { label: tr('Manage stamps...'), fn: () => C.manageStamps(this) });
        GP.dialogs.menu(x, y, items);
      } else GP.dialogs.menu(x, y, [{ label: tr('Set up...'), fn: () => C.setupSignature(this, tool) }]);
    }
    // tool chest: a saved style used for the next markups
    addToChest(m) {
      // into My Tools (the first set): its look, subject, comment, label and layer
      const sets = GP.chest.sets(), set = sets.find(s => s.id === 'my') || sets.find(s => !s.recent);
      const A = GP.annotations;
      set.items.push({ id: GP.uid(), type: 'style', kind: m.kind, name: m.subject || (A.LABELS[m.kind] || m.kind), comment: m.kind === 'textbox' ? '' : (m.text || ''), label: m.label || '', layer: m.layer || '', props: A.clone(m).props });
      GP.chest.save(sets);
      GP.dialogs.toast(tr('Added to {s}').replace('{s}', set.title));
      this.refreshSide();
    }
    useChest(k, it) {
      const st = Object.assign(GP.annotations.style(it.kind), it.props);
      GP.annotations.saveStyle(it.kind, st);
      const tool = it.kind === 'date' ? 'date' : it.kind;
      this.setTool(tool);
      this.chestItem = k;
    }

    /** A box was dragged (or clicked) with a box tool. */
    async finishBox(view, t, i, r, small, p) {
      const doc = view.doc, A = GP.annotations, C = GP.commands;
      if (t === 'table') {
        if (small) r = [p[0], p[1], p[0] + 360, p[1] + 60];
        if (r[2] - r[0] < 120) r = [r[0], r[1], r[0] + 120, r[3]];
        return GP.tables.insert(this, i, r);
      }
      if (['rect', 'ellipse', 'cloud', 'mask', 'textbox', 'placeholder', 'legend'].includes(t)) {
        if (small) { if (t === 'textbox') r = [p[0], p[1], p[0] + 160, p[1] + 24]; else if (t === 'legend') r = [p[0], p[1], p[0] + 220, p[1] + 40]; else return this.leaveTool(view, i, p); }
        if (t === 'legend' && r[2] - r[0] < 140) r = [r[0], r[1], r[0] + 140, r[3]];
        const m = A.create(t, i, { rect: r });
        if (t === 'textbox') {
          m.props.fontsize = A.fitFont(doc, i, 'textbox');         // readable on this size of sheet
          if (small) r = m.rect = [p[0], p[1], p[0] + Math.max(160, m.props.fontsize * 14), p[1] + m.props.fontsize * 2];
        }
        doc.addMarkup(m);
        if (t === 'textbox') { view.select([m.id]); view.tools.editText(m, { fresh: true }); }
        return;
      }
      if (t === 'redactbox') { if (!small) doc.addMarkup(A.create('redact', i, { rect: r }), tr('Mark for redaction')); else this.leaveTool(view, i, p); return; }
      if (t === 'stamp') return C.placeStamp(this, view, i, small ? null : r, p);
      if (t === 'signature' || t === 'initials') return C.placeSignature(this, view, i, t, small ? null : r, p);
      if (t === 'image') return C.placeImage(this, view, i, small ? null : r, p);
      if (t.startsWith('f_')) return GP.forms.create(view, i, small ? [p[0], p[1], p[0] + 150, p[1] + 20] : r, t);
      if (t === 'link' && small) { const l = view.tools.linkAt(i, p); if (l) C.editLink(this, view, i, l); else this.leaveTool(view, i, p); return; }
      if (small) return this.leaveTool(view, i, p);
      if (t === 'link') return C.addLink(this, view, i, r);
      if (t === 'crop') return C.crop(this, view, i, r);
      if (t === 'erasecontent') return C.eraseContent(this, view, i, r);
      if (t === 'capture') return C.capture(this, view, i, r);
      if (t === 'vsearch') { this.setTool('select'); return GP.visualSearch.start(this, view, i, r); }
      if (t.startsWith('f_')) return GP.forms.create(view, i, r, t);
    }
    /** A tool in hand and a plain click that draws nothing (beside the page, or a click without a drag
     *  with a box tool): put the tool down and go back to Select, picking the markup clicked, if any. */
    leaveTool(view, i, p) {
      if (!this.tool || this.tool === 'select' || this.tool === 'hand') return false;
      this.setTool('select');
      if (view && p != null && i != null) { const m = view.tools.markupAt && view.tools.markupAt(i, p); view.select(m ? [m.id] : []); }
      this.status(tr('Back to Select'));
      return true;
    }
    calibrate(view, i, a, b) { return GP.commands.calibrate(this, view, i, a, b); }
    attachFile(view, i, p) { return GP.commands.attachFile(this, view, i, p); }
    signField(view, i, r) { return GP.commands.placeSignature(this, view, i, 'signature', r, [r[0], r[1]]); }
    fillFormStamp(m) { return GP.commands.fillFormStamp(this, m); }
    restamp(m) { return GP.commands.restamp(this, m); }

    markupMenu(x, y, m, i, p) {
      const v = this.view(), C = GP.commands;
      const items = [];
      if (m) {
        items.push({ label: tr('Properties'), fn: () => this.showRight('props') });
        if (m.text != null && ['textbox', 'callout', 'note', 'comment', 'date'].includes(m.kind)) items.push({ label: tr('Edit text'), fn: () => v.tools.editText(m) });
        items.push('-', { label: tr('Cut'), shortcut: 'Ctrl+X', fn: () => this.clipboard('cut') }, { label: tr('Copy'), shortcut: 'Ctrl+C', fn: () => this.clipboard('copy') }, { label: tr('Duplicate'), shortcut: 'Ctrl+D', fn: () => this.clipboard('dup') }, { label: tr('Delete'), shortcut: 'Del', fn: () => v.deleteSelected() });
        items.push('-', { label: tr('Bring to front'), fn: () => C.arrange(this, 'front') }, { label: tr('Send to back'), fn: () => C.arrange(this, 'back') });
        items.push({ label: m.locked ? tr('Unlock') : tr('Lock'), fn: () => C.lock(this, !m.locked) });
        items.push('-');
        GP.panels.STATUSES.forEach(s => items.push({ label: tr('Status') + ': ' + s, shortcut: m.status === s ? '✓' : '', fn: () => GP.review.setStatus(v.doc, v.selected(), s) }));
        items.push({ label: m.checked ? tr('Uncheck') : tr('Check'), fn: () => GP.review.setChecked(v.doc, v.selected(), !m.checked) });
        items.push({ label: tr('Reply...'), fn: async () => { const r = await GP.dialogs.prompt(tr('Your reply'), '', tr('Reply')); if (r) { GP.review.addReply(v.doc, m, r); this.showRight('props'); } } });
        items.push('-', { label: tr('Add to tool chest'), fn: () => this.addToChest(m) }, { label: tr('Set as default style'), fn: () => { GP.annotations.saveStyle(m.kind, m.props); GP.dialogs.toast(tr('Saved as the default for this tool')); } });
        // convert without drawing again (to a measurement, a polygon, a cloud...), and CAD edits
        const conv = Object.entries(GP.planTools.TARGETS).filter(([k]) => k !== m.kind && GP.planTools.convertable(m, k));
        if (conv.length) { items.push('-'); conv.forEach(([k, l]) => items.push({ label: tr('Convert to: {t}').replace('{t}', l), fn: () => GP.planTools.convert(this, k) })); }
        if (GP.Cad.pathOf(m)) items.push('-', ...['move', 'copy', 'rotate', 'mirror', 'offset', 'scale'].map(c => ({ label: GP.Cad.COMMANDS.find(x => x[0] === c)[1] + ' (' + GP.Cad.COMMANDS.find(x => x[0] === c)[2].split(' ')[0] + ')', fn: () => this.cad.start(c) })));
        if (m.kind === 'ink' && m.strokes && m.strokes.length > 1) items.push('-', { label: tr('Split into separate strokes'), fn: () => { if (!v.selected().some(x => x.id === m.id)) v.select([m.id]); C.splitInk(this); } });
        if (m.kind === 'redact') items.push('-', { label: tr('Apply selected redactions'), fn: () => C.applyRedactions(this, true) });
        if (m.kind === 'placeholder') items.push('-', { label: tr('Apply all signature placeholders'), fn: () => C.applyPlaceholders(this) });
      } else {
        if (this.clip) items.push({ label: tr('Paste'), shortcut: 'Ctrl+V', fn: () => this.clipboard('paste', i, p) });
        const t = v.tools.textSel; if (t && t.text) items.push({ label: tr('Copy text'), fn: () => this.clipboard('copy') }, { label: tr('Highlight'), fn: () => this.markSelection('highlight') }, { label: tr('Redact'), fn: () => this.markSelection('redact') });
        const run = (t && t.page === i && t.run) || v.tools.runAt(i, p);
        if (run) items.push({ label: tr('Edit this text'), shortcut: 'F2', fn: () => v.tools.editPageText(i, p, run) }, { label: tr('Find and replace...'), shortcut: 'Ctrl+H', fn: () => this.run('replace') }, '-');
        items.push({ label: tr('Select all markups on this page'), fn: () => this.run('select_all') }, '-', { label: tr('Rotate page right'), fn: () => this.pageOp('rot', 90) }, { label: tr('Set scale...'), fn: () => C.setScale(this) }, { label: tr('Properties panel'), fn: () => this.showRight('props') });
      }
      GP.dialogs.menu(x, y, items);
    }
    markSelection(kind) {
      const v = this.view(), t = v.tools.textSel;
      if (!t) return;
      if (kind === 'redact') t.quads.forEach(q => v.doc.addMarkup(GP.annotations.create('redact', t.page, { rect: q, text: t.text }), tr('Mark for redaction')));
      else v.doc.addMarkup(GP.annotations.create(kind, t.page, { quads: t.quads, props: Object.assign(GP.annotations.style(kind), { selected_text: t.text }) }));
      v.tools.textSel = null; v.drawMarkups(t.page);
    }
    pageMenu(x, y) {
      const items = [['rot_l'], ['rot_r'], '-', ['insert_blank'], ['insert_pdf'], ['dup_pages'], ['extract'], '-', ['move_up'], ['move_down'], '-', ['del_page']];
      GP.dialogs.menu(x, y, items.map(it => it === '-' ? '-' : { label: this.actions[it[0]].label, fn: () => this.run(it[0]) }));
    }

    // ---------------------------------------------------------------- pages
    pageOp(op, arg) { return GP.commands.pageOp(this, op, arg); }
    movePages(src, to) { return GP.commands.movePages(this, src, to); }

    // ---------------------------------------------------------------- clipboard
    async clipboard(op, page, at) {
      const v = this.view();
      if (!v) return;
      if (this.inlineEditor) return;
      if (op === 'copy' || op === 'cut') {
        const sel = v.selected();
        if (sel.length) {
          this.clip = { type: 'markups', items: sel.map(m => GP.annotations.clone(m)) };
          this._clipFresh = true;
          // the system clipboard is told too, so a picture copied earlier is not pasted instead
          try { navigator.clipboard.writeText('\u2063guava-markups:' + sel.length).catch(() => { }); } catch (e) { }
          if (op === 'cut') v.deleteSelected();
          this.status(tr('Copied {n} markup(s)').replace('{n}', sel.length));
          return;
        }
        const t = v.tools.copySelectedText();
        if (t) { try { await navigator.clipboard.writeText(t); this.status(tr('Text copied')); } catch (e) { this.status(tr('Could not use the clipboard')); } }
        return;
      }
      if (op === 'dup') {
        const sel = v.selected();
        if (!sel.length) return;
        v.doc.pushUndo(tr('Duplicate'));
        const ids = sel.map(m => { const c = GP.annotations.move(GP.annotations.clone(m), 12, 12); c.id = GP.uid(); c.locked = false; v.doc.markups[c.page].push(c); return c.id; });
        v.doc.updateMarkups(sel); v.select(ids);
        return;
      }
      if (op === 'paste') {
        if (!this.clip) return;
        const i = page != null ? page : v.currentPage();
        if (this.clip.type === 'markups') {
          v.doc.pushUndo(tr('Paste'));
          const b = GP.bboxOf(this.clip.items.flatMap(m => GP.annotations.allPoints(m)));
          const pb = v.doc.bounds(i);
          const target = at || [(pb[0] + pb[2]) / 2 - (b[2] - b[0]) / 2, (pb[1] + pb[3]) / 3];
          const same = this.clip.items.every(m => m.page === i) && !at;
          const dx = same ? 12 : target[0] - b[0], dy = same ? 12 : target[1] - b[1];
          const ids = this.clip.items.map(m => { const c = GP.annotations.move(GP.annotations.clone(m), dx, dy); c.id = GP.uid(); c.page = i; v.doc.markups[i].push(c); return c.id; });
          if (same) this.clip.items.forEach(m => GP.annotations.move(m, 12, 12));
          v.doc.updateMarkups(ids.map(id => v.doc.find(id))); v.select(ids);
        } else if (this.clip.type === 'content') {
          // a snapshot of page drawing: its top-left corner at the mouse (or where right-clicked)
          const c = this.clip.cap, pb = v.doc.bounds(i), w = c.rect[2] - c.rect[0], h = c.rect[3] - c.rect[1];
          const mouse = this._cursor && this._cursor.v === v && this._cursor.i === i ? this._cursor.p : null;
          const q = at || mouse || [(pb[0] + pb[2] - w) / 2, (pb[1] + pb[3] - h) / 2];
          GP.contentEdit.paste(v.doc, i, c, [q[0], q[1]]);
          this.status(tr('Pasted the snapshot'));
        } else if (this.clip.type === 'image' || this.clip.type === 'snap') {
          // at the mouse, on the page and in the document under it (any open one); a right-click's spot
          if (at) { GP.snapshot.paste(this, v, i, this.clip, at, true); return; }
          // the mouse over a sheet (in any pane or document): there; else the middle of what is on screen
          const cur = this._cursor && this._cursor.v && !this._cursor.v._dead && this._cursor.v.doc && this._cursor.v.el.matches(':hover') ? this._cursor : null;
          if (cur) GP.snapshot.paste(this, cur.v, cur.i, this.clip, cur.p);
          else GP.snapshot.paste(this, v, i, this.clip, null);
        }
      }
    }

    // ---------------------------------------------------------------- search (Find)
    runSearch() {
      const v = this.view(), q = this.searchBox.value.trim();
      this.clearSearch();
      if (!v || !q) return;
      const hits = [];
      for (let i = 0; i < v.doc.pageCount; i++) {
        let res = [];
        try { res = v.doc.page(i).search(q); } catch (e) { }
        for (const quads of res) {
          const pts = quads.flatMap(Q => [[Q[0], Q[1]], [Q[2], Q[3]], [Q[4], Q[5]], [Q[6], Q[7]]]);
          hits.push({ page: i, r: GP.bboxOf(pts) });
        }
      }
      this.searchHits = { doc: v.doc, hits, k: -1 };
      this.root.querySelector('.search-count').textContent = hits.length ? `${hits.length}` : tr('No matches');
      this.redrawAll();
      if (hits.length) this.find(false);
    }
    clearSearch() { if (this.searchHits) { this.searchHits = null; this.redrawAll(); } this.root.querySelector('.search-count').textContent = ''; }
    find(back) {
      const v = this.view();
      if (!this.searchHits || this.searchHits.doc !== (v && v.doc)) { this.runSearch(); return; }
      const s = this.searchHits;
      if (!s.hits.length) return;
      s.hits.forEach(h => { h.current = false; });
      s.k = (s.k + (back ? -1 : 1) + s.hits.length) % s.hits.length;
      const h = s.hits[s.k]; h.current = true;
      this.root.querySelector('.search-count').textContent = `${s.k + 1} / ${s.hits.length}`;
      v.showRect(h.page, h.r, false);
      this.redrawAll();
    }

    // ---------------------------------------------------------------- documents and tabs
    async openDialog() {
      if (GP.host && GP.host.openFiles) { const fl = await GP.host.openFiles(); for (const f of fl) await this.openBytes(f.bytes, f.name, f.path); return; }
      if (window.showOpenFilePicker) {
        try {
          const hs = await window.showOpenFilePicker({ multiple: true, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] });
          for (const h of hs) { const f = await h.getFile(); await this.openBytes(new Uint8Array(await f.arrayBuffer()), f.name, null, h); }
          return;
        } catch (e) { if (e.name === 'AbortError') return; }
      }
      const fl = await GP.pickFiles('.pdf,application/pdf', true);
      for (const f of fl) await this.openBytes(await GP.readFile(f), f.name);
    }
    async openBytes(bytes, name, path, handle) {
      // A saved email is a set, not a file to be puzzled over: take the drawings out of it and open
      // those, and keep a note of who sent it and when as the record of where the set came from.
      if (/\.eml$/i.test(String(name || '')) || (bytes && bytes.length > 8 && GP.exchange && GP.exchange.looksLikeEmail(bytes))) {
        const got = await this.openEmail(bytes, name);
        if (got !== undefined) return got;
      }
      // Guava Exchange data: markups, a takeoff or a set coming back from site
      if (/\.gpx\.json$/i.test(String(name || ''))) { await this.openExchange(bytes, name); return null; }
      let doc, pw = null;
      for (let tries = 0; tries < 4; tries++) {
        try { doc = GP.GPDocument.create(bytes, name, pw); break; }
        catch (e) {
          if (!e.needsPassword) { this.error(e); return null; }
          pw = await GP.dialogs.prompt(tries ? tr('Wrong password. Try again:') : tr('This PDF is protected. Password:'), '', tr('Password'), 'password');
          if (pw == null) return null;
        }
      }
      if (!doc) return null;
      doc.path = path || null;
      this.addDoc(doc, handle);
      this.addRecent(name);
      return doc;
    }
    /** The drawings out of a saved email. Returns the first document opened, or undefined to carry
     *  on treating the bytes as a PDF (which is what a file that only looks like mail deserves). */
    async openEmail(bytes, name) {
      const m = GP.exchange.readEmail(bytes);
      if (m.error) return undefined;
      if (!m.pdfs.length) {
        await GP.dialogs.alert(tr('That message has no PDF attached. Guava PDF found: {list}').replace('{list}', m.files.map(f => f.name).join(', ') || tr('nothing')), tr('Open'));
        return null;
      }
      let first = null;
      for (const f of m.pdfs) {
        const d = await this.openBytes(f.data, f.name);
        if (d) {
          d.from = { email: m.message.from, subject: m.message.subject, date: m.message.date, id: m.message.id, file: name || '' };
          if (!first) first = d;
        }
      }
      this.status(tr('{n} drawings out of "{subject}", from {who}').replace('{n}', m.pdfs.length).replace('{subject}', m.message.subject || tr('a message')).replace('{who}', m.message.from || tr('somebody')));
      return first;
    }

    /** Guava Exchange data, dropped on the window: it goes onto the document in front. */
    async openExchange(bytes, name) {
      const text = new TextDecoder().decode(bytes);
      const r = GP.exchange.read(text);
      if (r.error) return GP.dialogs.alert(r.error, tr('Import'));
      const doc = this.doc();
      if (!doc) return GP.dialogs.alert(tr('Open the drawing this belongs to first, then bring the data in.'), tr('Import'));
      return GP.exchangeUI.bringIn(this, doc, r.env, name);
    }

    addDoc(doc, handle) {
      const host = document.createElement('div');
      host.className = 'viewhost';
      this.viewsEl.appendChild(host);
      const view = new GP.DocumentView(this, doc, host);
      if (this.night) view.setNight(true);
      const tab = document.createElement('div');
      tab.className = 'tab';
      tab.innerHTML = `<span class="name"></span><button class="close" title="${tr('Close tab')}">×</button>`;
      const entry = { doc, view, tab, host, handle };
      tab.onclick = e => { if (e.target.classList.contains('close')) this.closeTab(this.docs.indexOf(entry)); else this.activate(this.docs.indexOf(entry)); };
      tab.onauxclick = e => { if (e.button === 1) this.closeTab(this.docs.indexOf(entry)); };
      tab.oncontextmenu = e => { e.preventDefault(); GP.dialogs.menu(e.clientX, e.clientY, [
        { label: tr('Open in a new window'), fn: () => this.panes.popout(entry.view) },
        { label: tr('Split vertically (side by side)'), fn: () => { this.activate(this.docs.indexOf(entry)); this.panes.set('v'); } },
        { label: tr('Split horizontally (one above the other)'), fn: () => { this.activate(this.docs.indexOf(entry)); this.panes.set('h'); } },
        '-', { label: tr('Close tab'), fn: () => this.closeTab(this.docs.indexOf(entry)) }]); };
      this.tabsEl.appendChild(tab);
      this.docs.push(entry);
      this.activate(this.docs.length - 1);
      this.hideWelcome();
      view.el.addEventListener('pointerdown', () => this.setFocusView(null), true);
    }
    activate(k) {
      setTimeout(() => this.updateToggles && this.root.querySelector('.st-toggles') && this.updateToggles(), 0);
      this.active = k;
      this.focusExtra = null; this.panes && this.panes.markFocus();
      this.docs.forEach((d, j) => { d.host.hidden = j !== k; d.tab.classList.toggle('on', j === k); });
      this.updateTabNames();
      const v = this.view();
      if (v) { v._schedule(); }
      if (!this.left.hidden) this.showLeft(this.leftTab);
      this.refreshSide();
      this.updateStatus();
      this.clearSearch();
      document.title = (this.doc() ? this.doc().name + ' - ' : '') + 'Guava PDF';
      this.panes && this.panes.updateHeads();
    }
    updateTabNames() {
      this.docs.forEach(d => { d.tab.querySelector('.name').textContent = (d.doc.dirty ? '● ' : '') + d.doc.name; d.tab.title = d.doc.cloudLabel || d.doc.path || d.doc.name; });
    }
    async closeTab(k) {
      const d = this.docs[k];
      if (!d) return;
      if (d.doc.dirty) {
        const r = await GP.dialogs.modal(tr('Save changes?'), `<p class="msg">${GP.esc(tr('Save the changes to {name}?').replace('{name}', d.doc.name))}</p>`, [{ label: tr('Cancel'), value: null }, { label: tr("Don't save"), value: 'no' }, { label: tr('Save'), value: 'yes', primary: true }]);
        if (!r) return;
        if (r === 'yes') { this.activate(k); if (!(await this.save())) return; }
      }
      this.panes.forget(d.doc);
      d.view.destroy(); d.host.remove(); d.tab.remove(); GP.renderer && GP.renderer.close(d.doc);
      this.docs.splice(k, 1);
      if (!this.docs.length) { this.active = -1; this.showWelcome(); this.thumbs.refresh(); this.refreshSide(); this.updateStatus(); document.title = 'Guava PDF'; }
      else this.activate(Math.min(k, this.docs.length - 1));
    }
    /** Take a document's tab away without asking to save and without closing the document: batch
     *  work shows a picked file in a tab only while its commands run. */
    detachDoc(doc) {
      const k = this.docs.findIndex(d => d.doc === doc);
      if (k < 0) return;
      const d = this.docs[k];
      this.panes.forget(d.doc);
      d.view.destroy(); d.host.remove(); d.tab.remove(); GP.renderer && GP.renderer.close(d.doc);
      this.docs.splice(k, 1);
      if (!this.docs.length) { this.active = -1; this.showWelcome(); this.thumbs.refresh(); this.refreshSide(); this.updateStatus(); document.title = 'Guava PDF'; }
      else this.activate(Math.min(this.active > k ? this.active - 1 : this.active, this.docs.length - 1));
    }
    async save(as) {
      const c = this.cur();
      if (!c) return false;
      if (this.inlineEditor) this.inlineEditor.blur();
      if (!as && c.doc.cloud && GP.cloud) {        // opened from cloud storage: saved back to the same file there
        try { return await GP.cloud.saveBack(this, c.doc); } catch (e) { this.error(e); return false; }
      }
      if (!as && c.doc._proj && GP.studio) {        // a project file: saving keeps a version in the project
        if (c.doc._proj.out) { try { return await GP.studio.checkin(this, c.doc, true); } catch (e) { this.error(e); return false; } }
        if (!(await GP.dialogs.confirm(tr('This project file is open to read only. Save a copy elsewhere?')))) return false;
        as = true;
      }
      let bytes;
      try { bytes = await GP.dialogs.busy(tr('Saving...'), async () => c.doc.toBytes()); }
      catch (e) { this.error(e); return false; }
      try {
        if (GP.host && GP.host.saveFile) {
          const p = await GP.host.saveFile(bytes, as ? null : c.doc.path, c.doc.name);
          if (!p) return false;
          c.doc.path = p; c.doc.name = p.split(/[\\/]/).pop();
        } else if (!as && c.handle && c.handle.createWritable) {
          const w = await c.handle.createWritable(); await w.write(bytes); await w.close();
        } else if (window.showSaveFilePicker) {
          try {
            const h = await window.showSaveFilePicker({ suggestedName: c.doc.name, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] });
            const w = await h.createWritable(); await w.write(bytes); await w.close();
            c.handle = h; c.doc.name = h.name;
          } catch (e) {
            if (e.name === 'AbortError') return false;
            GP.download(bytes, c.doc.name, 'application/pdf');      // the picker isn't allowed here: download instead
          }
        } else {
          let name = c.doc.name;
          if (as) { name = await GP.dialogs.prompt(tr('File name'), name); if (!name) return false; if (!/\.pdf$/i.test(name)) name += '.pdf'; c.doc.name = name; }
          GP.download(bytes, name, 'application/pdf');
        }
      } catch (e) { this.error(e); return false; }
      c.doc.dirty = false;
      this.updateTabNames();
      this.status(tr('Saved {name}').replace('{name}', c.doc.name));
      return true;
    }
    addRecent(name) { const r = GP.settings.get('recent', []).filter(x => x !== name); r.unshift(name); GP.settings.set('recent', r.slice(0, 10)); }
    toggleSplit() { this.panes.toggle('v'); }
    onDocChanged(d, what) {
      this.updateTabNames();
      if (d !== this.doc()) return;
      if (what === 'doc' || what === 'content') { if (!this.left.hidden && this.leftTab === 'thumbs') this.thumbs.refresh(); }
      this.refreshSide();
      this.updateStatus();
    }

    // ---------------------------------------------------------------- status bar
    updateStatus() {
      const v = this.view(), q = s => this.root.querySelector(s);
      if (!v) { q('.st-layout').textContent = ''; q('.st-nav').textContent = ''; q('.st-zoom').textContent = ''; q('.st-scale').textContent = ''; return; }
      const n = v.doc.pageCount, i = Math.max(0, Math.min(v.currentPage(), n - 1));      // (pages may just have gone)
      let label = '';
      try { const l = v.doc.page(i).getLabel(); if (l && l !== String(i + 1)) label = ` (${l})`; } catch (e) { }
      // page navigation under the page: first, previous, the page number, next, last; previous / next view
      const nb = (k, ic, tip, off) => `<button class="nb" data-nav="${k}" title="${GP.esc(tip)}"${off ? ' disabled' : ''}>${GP.icon(ic, 14)}</button>`;
      q('.st-nav').innerHTML = nb('first', 'pg_first', tr('First page') + ' (Home)', i <= 0) + nb('prev', 'pg_prev', tr('Previous page') + ' (Page Up)', i <= 0) +
        `<span class="st-page"><input class="pg" value="${GP.esc(tr('{a} of {b}').replace('{a}', i + 1).replace('{b}', n))}${GP.esc(label)}" title="${GP.esc(tr('Type a page number (or a page label) and press Enter'))}"></span>` +
        nb('next', 'pg_next', tr('Next page') + ' (Page Down)', i >= n - 1) + nb('last', 'pg_last', tr('Last page') + ' (End)', i >= n - 1) +
        `<button class="nb nb-list" data-nav="list" title="${GP.esc(tr('All pages: pick one'))}">▾</button>` +
        '<span class="nsep"></span>' + nb('back', 'v_back', tr('Previous view') + ' (Alt+Left)', !v.canBack()) + nb('fwd', 'v_fwd', tr('Next view') + ' (Alt+Right)', !v.canForward());
      q('.st-nav').onclick = e => {
        const b = e.target.closest('[data-nav]'); if (!b || b.disabled) return;
        const k = b.dataset.nav, c = v.currentPage();
        if (k === 'list') return this.pageList(b, v);
        if (k === 'first') v.gotoPage(0); else if (k === 'prev') v.gotoPage(c - 1); else if (k === 'next') v.gotoPage(c + 1); else if (k === 'last') v.gotoPage(v.doc.pageCount - 1);
        else v.stepView(k === 'back' ? -1 : 1);
        v.el.focus({ preventScroll: true });
      };
      const inp = q('.st-page input');
      inp.onfocus = () => { inp.value = String(v.currentPage() + 1); inp.select(); };
      inp.onblur = () => setTimeout(() => this.updateStatus(), 0);
      inp.onkeydown = e => {
        e.stopPropagation();
        if (e.key === 'Escape') { inp.blur(); v.el.focus(); }
        if (e.key !== 'Enter') return;
        const t = inp.value.trim();
        let k = /^\d+$/.test(t) ? parseInt(t) - 1 : -1;
        if (k < 0) { for (let j = 0; j < v.doc.pageCount; j++) { let l = ''; try { l = v.doc.page(j).getLabel(); } catch (e2) { } if (l && l.toUpperCase() === t.toUpperCase()) { k = j; break; } } }
        if (k >= 0) v.gotoPage(GP.clamp(k, 0, v.doc.pageCount - 1));
        v.el.focus();
      };
      q('.st-zoom').innerHTML = `<button class="zb" data-z="-">−</button> ${Math.round(v.zoom * 100)}% <button class="zb" data-z="+">+</button>`;
      q('.st-zoom').onclick = e => { if (e.target.dataset.z === '+') v.zoomIn(); if (e.target.dataset.z === '-') v.zoomOut(); };
      q('.st-layout').innerHTML = `<button class="lb${v.single ? ' on' : ''}" data-l="single" title="${tr('Single page (sheet by sheet)')}">${GP.icon('single')}</button><button class="lb${v.single ? '' : ' on'}" data-l="continuous" title="${tr('Continuous (scroll through pages)')}">${GP.icon('scroll')}</button>`;
      q('.st-layout').onclick = e => { const b = e.target.closest('[data-l]'); if (b) this.setPageLayout(b.dataset.l); };
      q('.st-scale').textContent = GP.measure.describe(v.doc.scale(i));
      q('.st-scale').onclick = () => this.run('set_scale');
      // the sheet's size, in inches or millimetres (click to switch)
      const b = v.doc.bounds(i), mm = GP.settings.get('st_size_mm', false), f = mm ? 25.4 / 72 : 1 / 72;
      q('.st-size').textContent = `${((b[2] - b[0]) * f).toFixed(mm ? 0 : 2)} x ${((b[3] - b[1]) * f).toFixed(mm ? 0 : 2)} ${mm ? 'mm' : 'in'}`;
      q('.st-size').title = tr('Sheet size (click for inches / millimetres)');
      q('.st-size').onclick = () => { GP.settings.set('st_size_mm', !mm); this.updateStatus(); };
      this.paintViewBar();
    }
    // ---------------------------------------------------------------- footer: panes, tools, display
    /** Split panes, the basic tools and how the drawing is shown (contrast, brightness, line weight). */
    paintViewBar() {
      const q = s => this.root.querySelector(s), mode = this.panes ? this.panes.mode : 'single', t = this.tool;
      const b = (k, ic, tip, on) => `<button class="sb ${on ? 'on' : ''}" data-sb="${k}" title="${GP.esc(tip)}">${GP.icon(ic, 15)}</button>`;
      q('.st-view').innerHTML = b('split_off', 'single', tr('One pane'), mode === 'single') + b('split_v', 'splitv', tr('Split vertically (side by side)'), mode === 'v') + b('split_h', 'splith', tr('Split horizontally (one above the other)'), mode === 'h') +
        b('split_sync', 'sync', tr('Sync the panes: scrolling, zooming and turning pages in one does the same in the others'), !!this.syncPanes) +
        '<span class="nsep"></span>' + b('tool_hand', 'hand', tr('Hand') + ' (H)', t === 'hand') + b('tool_select', 'select', tr('Select') + ' (V)', t === 'select') +
        b('tool_edittext', 'edittext', tr('Edit text') + ' (Ctrl+E)', t === 'edittext') + b('zoombox', 'zoom_in', tr('Zoom to a box: drag around what to see'), false);
      q('.st-view').onclick = async e => {
        const k = e.target.closest('[data-sb]'); if (!k) return;
        const id = k.dataset.sb;
        if (id === 'zoombox') {
          const g = await GP.dialogs.pickRegion(this, tr('Drag a box around what to zoom to. Esc to cancel.'), 'capture');
          const v = this.view(); if (g && v && v.doc === g.doc) v.showRect(g.page, g.r);
          return;
        }
        this.run(id); this.paintViewBar();
      };
      const d = this.display;
      const pct = x => Math.round(x * 100) + '%';
      const dd = (k, tip) => `<button class="sb sb-arrow" data-dd="${k}" title="${GP.esc(tip)}">▾</button>`;
      q('.st-display').innerHTML = b('contrast', 'contrast', tr('Contrast {p}: click for high contrast / normal; scroll the wheel here, or ▾, for more or less').replace('{p}', pct(d.contrast)), d.contrast > 1.01 || d.contrast < 0.99) + dd('contrast', tr('More or less contrast')) +
        b('brightness', 'brightness', tr('Brightness {p}: click for normal; scroll the wheel here, or ▾, to change').replace('{p}', pct(d.brightness)), d.brightness > 1.01 || d.brightness < 0.99) + dd('brightness', tr('Brighter or darker')) +
        b('weights', 'weights', (d.weight < 0 ? tr('Line weights off (thin lines)') : d.weight > 0 ? tr('Lines {w} heavier').replace('{w}', '+' + d.weight) : tr('Line weights as drawn')) + ' - ' + tr('click: line weights on / off; scroll the wheel here, or ▾, for thicker or thinner lines'), d.weight !== 0) + dd('weight', tr('Thicker or thinner lines'));
      const el2 = q('.st-display');
      el2.onclick = e => {
        const a2 = e.target.closest('[data-dd]');
        if (a2) return this.displayMenu(a2);
        const k = e.target.closest('[data-sb]'); if (!k) return;
        if (k.dataset.sb === 'contrast') return this.setDisplay({ contrast: d.contrast > 1.01 || d.contrast < 0.99 ? 1 : 1.8 });
        if (k.dataset.sb === 'brightness') return this.setDisplay({ brightness: 1 });
        if (k.dataset.sb === 'weights') return this.setDisplay({ weight: d.weight === 0 ? -1 : 0 });
      };
      // the mouse wheel over a button steps it up or down (once the pointer has rested on it)
      // (kept on the window, not the button: the buttons are redrawn at every step)
      el2.onpointermove = e => { const k = e.target.closest('[data-sb], [data-dd]'); const hk = k ? k.dataset.sb || k.dataset.dd : null; if (!this._dispHover || this._dispHover.k !== hk) this._dispHover = { k: hk, at: performance.now() }; };
      el2.onpointerleave = () => { this._dispHover = null; };
      el2.onwheel = e => {
        const k = e.target.closest('[data-sb], [data-dd]'); if (!k) return;
        e.preventDefault();
        const hk = k.dataset.sb || k.dataset.dd, H = this._dispHover;
        if (!H || H.k !== hk || performance.now() - H.at < 350) return;
        const what = k.dataset.sb === 'weights' || k.dataset.dd === 'weight' ? 'weight' : (k.dataset.sb || k.dataset.dd);
        this.stepDisplay(what, e.deltaY < 0 ? 1 : -1);
      };
    }
    /** Contrast, brightness and line weight are for this session only: every start is the drawing as
     *  it is (a value left over from a wheel turned over the footer must not dull every sheet after). */
    get display() {
      if (!this._display) { this._display = { contrast: 1, brightness: 1, weight: 0 }; try { GP.settings.set('view_display', null); } catch (e) { } }
      return this._display;
    }
    /** Change how drawings are shown: contrast (0.5-2.5), brightness (0.5-1.5), line weight (-2 thinner ... +3 heavier). */
    setDisplay(o) {
      Object.assign(this.display, o);
      const d = this.display;
      d.contrast = GP.clamp(+d.contrast || 1, 0.3, 3); d.brightness = GP.clamp(+d.brightness || 1, 0.3, 1.8); d.weight = GP.clamp(Math.round(+d.weight || 0), -2, 3);
      this.allViews().forEach(v => v.setNight(v.nightMode));
      this.paintViewBar();
      GP.emit('display-changed', d);
    }
    /** Split panes in step: the others take this view's zoom, page and place on the page. */
    syncFrom(src) {
      if (!src || this._syncing || !this.panes || this.panes.mode === 'single') return;
      if (src._syncUntil && performance.now() < src._syncUntil) return;      // its own scroll, set from here
      const views = [this.view()].concat(this.panes.views()).filter((x, k, a) => x && x !== src && !x._dead && a.indexOf(x) === k);
      if (!views.length) return;
      this._syncing = true;
      try {
        const i = src.currentPage(), pg = src.pages[i];
        const at = pg ? src.viewToPage(pg, src.el.scrollLeft, src.el.scrollTop) : null;
        for (const v of views) {
          if (Math.abs(v.zoom - src.zoom) > 1e-6) { v.zoom = src.zoom; v.layout(); }
          const j = Math.min(i, v.doc.pageCount - 1), q = v.pages[j];
          if (!q) continue;
          v._syncUntil = performance.now() + 250;
          const t = at ? v.pageToView(q, at) : [q.div.offsetLeft, q.top];
          v.el.scrollTop = t[1];
          v.el.scrollLeft = t[0];
        }
      } finally { this._syncing = false; }
    }
    /** One step more or less of contrast, brightness or line weight. */
    stepDisplay(what, dir) {
      const d = this.display;
      if (what === 'contrast') this.setDisplay({ contrast: Math.round((d.contrast + dir * 0.1) * 100) / 100 });
      else if (what === 'brightness') this.setDisplay({ brightness: Math.round((d.brightness + dir * 0.05) * 100) / 100 });
      else if (what === 'weight') this.setDisplay({ weight: d.weight + dir });
      const p = document.querySelector('.st-pop');
      if (p) p.querySelectorAll('input[type=range]').forEach(x => { x.value = this.display[x.dataset.k]; const o = p.querySelector(`[data-v=${x.dataset.k}]`); if (o) o.textContent = x.dataset.k === 'weight' ? ((+x.value > 0 ? '+' : '') + x.value) : Math.round(x.value * 100) + '%'; });
      this.status(tr('Contrast {c}, brightness {b}, line weight {w}').replace('{c}', Math.round(this.display.contrast * 100) + '%').replace('{b}', Math.round(this.display.brightness * 100) + '%').replace('{w}', (this.display.weight > 0 ? '+' : '') + this.display.weight));
    }
    /** All the pages, with their labels, to jump to one. */
    pageList(anchor, v) {
      const items = [];
      const n = v.doc.pageCount, cur = v.currentPage();
      for (let j = 0; j < Math.min(n, 500); j++) {
        let l = ''; try { l = v.doc.page(j).getLabel(); } catch (e) { }
        items.push({ label: (j === cur ? '● ' : '') + tr('Page {n}').replace('{n}', j + 1) + (l && l !== String(j + 1) ? '  -  ' + l : ''), fn: () => v.gotoPage(j) });
      }
      const r = anchor.getBoundingClientRect();
      GP.dialogs.menu(r.left, Math.max(8, r.top - Math.min(items.length, 16) * 26 - 12), items);
      const m = document.querySelector('.ctx-menu');
      if (m) { m.classList.add('pg-menu'); const on = m.children[cur]; if (on) on.scrollIntoView({ block: 'center' }); }
    }
    displayMenu(anchor) {
      document.querySelectorAll('.st-pop').forEach(x => x.remove());
      const d = this.display, pop = document.createElement('div');
      pop.className = 'st-pop';
      const row = (k, l, min, max, step, v, fmt) => `<div class="sp-row"><span>${GP.esc(l)}</span><button type="button" class="sp-step" data-step="${k}" data-d="-1" title="${GP.esc(tr('Less'))}">−</button><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${v}"><button type="button" class="sp-step" data-step="${k}" data-d="1" title="${GP.esc(tr('More'))}">+</button><b data-v="${k}">${fmt(v)}</b></div>`;
      const pct = v => Math.round(v * 100) + '%', wt = v => (+v > 0 ? '+' : '') + v;
      pop.innerHTML = `<div class="sp-h">${GP.esc(tr('How the drawing is shown'))}</div>
        ${row('contrast', tr('Contrast'), 0.3, 3, 0.05, d.contrast, pct)}
        ${row('brightness', tr('Brightness'), 0.3, 1.8, 0.05, d.brightness, pct)}
        ${row('weight', tr('Line weight'), -2, 3, 1, d.weight, wt)}
        <div class="hint sp-hint">${GP.esc(tr('Line weight: below 0 thins every line (line weights off), above 0 makes lines heavier - easier to read faint scans and light CAD plots. Only the screen changes, not the PDF.'))}</div>
        <label class="sp-chk"><input type="checkbox" data-c="night" ${this.night ? 'checked' : ''}> ${GP.esc(tr('Night mode'))}</label>
        <label class="sp-chk"><input type="checkbox" data-c="thin" ${this.thinLines ? 'checked' : ''}> ${GP.esc(tr('Enhance thin lines'))}</label>
        <div class="sp-btns"><button type="button" data-r="1">${GP.esc(tr('Reset'))}</button></div>`;
      document.body.appendChild(pop);
      const r = anchor.getBoundingClientRect();
      pop.style.left = Math.max(8, Math.min(r.left - 120, innerWidth - pop.offsetWidth - 8)) + 'px';
      pop.style.top = Math.max(8, r.top - pop.offsetHeight - 6) + 'px';
      pop.oninput = e => {
        const k = e.target.dataset.k; if (!k) return;
        const v = +e.target.value; pop.querySelector(`[data-v=${k}]`).textContent = k === 'weight' ? wt(v) : pct(v);
        this.setDisplay({ [k]: v });
      };
      pop.onchange = e => {
        if (e.target.dataset.c === 'night') this.run('night');
        if (e.target.dataset.c === 'thin') this.run('thin_lines');
      };
      pop.onclick = e => {
        const st = e.target.closest('[data-step]');
        if (st) return this.stepDisplay(st.dataset.step, +st.dataset.d);
        if (!e.target.dataset.r) return;
        this.setDisplay({ contrast: 1, brightness: 1, weight: 0 });
        pop.querySelectorAll('input[type=range]').forEach(x => { x.value = x.dataset.k === 'weight' ? 0 : 1; x.dispatchEvent(new Event('input', { bubbles: true })); });
      };
      setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!pop.contains(ev.target) && !anchor.contains(ev.target)) { pop.remove(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
    }
    // ---------------------------------------------------------------- snap / ortho / grid toggles (status bar)
    buildToggles() {
      const el = this.root.querySelector('.st-toggles');
      el.innerHTML = [['osnap', 'osnap', tr('Snap')], ['ortho', 'ortho', tr('Ortho')], ['polar', 'polar', tr('Polar')], ['otrack', 'otrack', tr('Track')], ['dyn', 'dyn', tr('Dyn')], ['grid', 'grid', tr('Grid')], ['snap_grid', 'grid', tr('Grid snap')]]
        .map(([id, ic, l]) => `<button class="tg" data-act="${id}" data-tg="${id}" title="${GP.esc((this.actions[id].tip || this.actions[id].label) + (this.actions[id].shortcut ? '  (' + this.actions[id].shortcut + ')' : ''))}">${GP.icon(ic, 13)}<span>${GP.esc(l)}</span>${id === 'osnap' || id === 'polar' ? '<i class="tgm" title="' + GP.esc(id === 'osnap' ? tr('Snap points...') : tr('Polar angle...')) + '">▾</i>' : ''}</button>`).join('');
      el.insertAdjacentHTML('beforeend', `<button class="tg lyr" data-lyr="1" title="${GP.esc(tr('Current layer: click to change, or open the layer manager (LA)'))}">${GP.icon('cm_layers', 13)}<span class="lyr-name">0</span><i class="tgm">▾</i></button>`);
      el.onclick = e => {
        if (e.target.closest('[data-lyr]')) { e.stopPropagation(); return GP.layers.menu(this, e.target.closest('[data-lyr]')); }
        const b = e.target.closest('[data-tg]'); if (!b) return;
        if (e.target.closest('.tgm')) { e.stopPropagation(); return b.dataset.tg === 'polar' ? this.polarMenu(b) : this.snapMenu(b); }
        this.run(b.dataset.tg);
      };
      el.oncontextmenu = e => { const b = e.target.closest('[data-tg="osnap"], [data-tg="polar"]'); if (b) { e.preventDefault(); e.stopPropagation(); b.dataset.tg === 'polar' ? this.polarMenu(b) : this.snapMenu(b); } };
      this.updateToggles();
    }
    updateToggles() {
      const on = { osnap: this.snapObjects, ortho: this.ortho, polar: this.polar, otrack: this.otrack, dyn: this.cad && this.cad.dynOn, grid: this.showGrid, snap_grid: this.snapGrid };
      this.root.querySelectorAll('.st-toggles [data-tg]').forEach(b => b.classList.toggle('on', !!on[b.dataset.tg]));
      const ln = this.root.querySelector('.st-toggles .lyr-name'), d = this.doc && this.doc();
      if (ln) { ln.textContent = d && d.cad ? d.cad.cur : '0'; ln.parentElement.hidden = !d; }
    }
    toggleOsnap(on) {
      this.snapObjects = on == null ? !this.snapObjects : on; GP.settings.set('snap_objects', this.snapObjects);
      this.allViews().forEach(v => { if (v.tools.snapMark) { const pg = v.tools.snapMark.page; v.tools.snapMark = null; v.tools.redraw(pg); } });
      this.updateToggles(); this.refreshChecks();
      this.status(this.snapObjects ? tr('Snap on (F3 turns it off)') : tr('Snap off (F3 turns it on)'));
    }
    polarMenu(anchor) {
      const r = anchor.getBoundingClientRect(), cur = GP.settings.get('polar_inc', 90);
      const items = [90, 45, 30, 22.5, 15, 10, 5].map(a => ({ label: (a === cur ? '\u2713 ' : '    ') + a + '\u00b0', fn: () => { GP.settings.set('polar_inc', a); this.polar = true; GP.settings.set('polar', true); this.updateToggles(); } }));
      GP.dialogs.menu(r.left, Math.max(10, r.top - 8 - 24 * items.length), items);
    }
    static get SNAP_MODES() { return [['end', tr('Endpoint')], ['mid', tr('Midpoint')], ['int', tr('Intersection')], ['cen', tr('Center')], ['perp', tr('Perpendicular')], ['near', tr('Nearest (on the line)')]]; }
    /** The snap points menu (as a CAD program's object snap settings). */
    snapMenu(anchor) {
      const r = anchor ? anchor.getBoundingClientRect() : { left: 200, top: window.innerHeight - 40 };
      const items = [{ label: (this.snapObjects ? '✓ ' : '    ') + tr('Snap on') + '   (F3)', fn: () => this.toggleOsnap() }, '-'];
      for (const [k, l] of MainWindow.SNAP_MODES) items.push({ label: (this.snapModes[k] ? '✓ ' : '    ') + l, fn: () => { this.snapModes[k] = !this.snapModes[k]; GP.settings.set('snap_modes', this.snapModes); if (!this.snapObjects) this.toggleOsnap(true); } });
      items.push('-', { label: (this.snapPage ? '✓ ' : '    ') + tr('Page corners and center'), fn: () => this.run('snap_page') },
        { label: tr('All on'), fn: () => { MainWindow.SNAP_MODES.forEach(([k]) => { this.snapModes[k] = true; }); GP.settings.set('snap_modes', this.snapModes); this.toggleOsnap(true); } },
        { label: tr('All off'), fn: () => { MainWindow.SNAP_MODES.forEach(([k]) => { this.snapModes[k] = false; }); GP.settings.set('snap_modes', this.snapModes); } });
      GP.dialogs.menu(r.left, Math.max(10, r.top - 8 - 24 * items.length), items);
    }
    setPageLayout(mode) {
      this.pageLayout = mode === 'single' ? 'single' : 'continuous';
      GP.settings.set('page_layout', this.pageLayout);
      this.allViews().forEach(v => v.setLayout(this.pageLayout));
      this.refreshChecks();
      this.updateStatus();
      this.status(this.pageLayout === 'single' ? tr('Single page: one sheet at a time') : tr('Continuous: scroll through the pages'));
    }
    cursorStatus(v, i, p) {
      if (v !== this.view()) return;
      const s = v.doc.scale(i), b = v.doc.bounds(i);
      // drawing coordinates: from the lower left corner of the sheet, y up (as typed in the command line)
      const fx = GP.measure.fmtLength((p[0] - b[0]) * s.f, s.unit), fy = GP.measure.fmtLength((b[3] - p[1]) * s.f, s.unit);
      this.root.querySelector('.st-pos').textContent = `${fx}, ${fy}`;
    }

    // ---------------------------------------------------------------- keyboard
    keyName(e) {
      let k = e.key;
      if (k === ' ') k = 'Space';
      k = { ArrowRight: 'Right', ArrowLeft: 'Left', ArrowUp: 'Up', ArrowDown: 'Down', Esc: 'Escape', Del: 'Delete' }[k] || k;
      if (k.length === 1) k = k.toUpperCase();
      if (k === '+') k = '=';
      const mods = [];
      if (e.ctrlKey || e.metaKey) mods.push('Ctrl');
      if (e.altKey) mods.push('Alt');
      if (e.shiftKey && (k.length > 1 || /[A-Z0-9=\-;\[\]]/.test(k) || e.ctrlKey)) mods.push('Shift');
      if (e.shiftKey && k === '_') { k = '-'; }
      return mods.concat([k]).join('+');
    }
    bindKeys(doc = document) {
      doc.addEventListener('keydown', e => {
        const tag = (e.target.tagName || '').toLowerCase();
        // Page Up / Page Down turn pages even from the Find box or a page-number box (not while
        // writing in a text area or using a list)
        if ((e.key === 'PageDown' || e.key === 'PageUp') && !e.ctrlKey && !e.altKey && tag !== 'textarea' && tag !== 'select' && !e.target.isContentEditable && !e.target.closest('.modal-back')) {
          const v = this.view();
          if (v) { e.preventDefault(); e.stopPropagation(); v.gotoPage(v.currentPage() + (e.key === 'PageDown' ? 1 : -1)); }
          return;
        }
        // Alt+1 ... Alt+9: the numbered tools of the tool chest (My Tools)
        if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-9]$/.test(e.code || '') && !e.target.closest('.modal-back') && tag !== 'input' && tag !== 'textarea' && GP.chest) {
          if (GP.chest.numberKey(this, +e.code.slice(5))) { e.preventDefault(); e.stopPropagation(); this.refreshSide(); return; }
        }
        // Esc always ends a CAD command, wherever the keyboard is
        if (e.key === 'Escape' && this.cad && this.cad.busy() && !document.querySelector('.modal-back') && !e.target.closest('.modal-back')) {
          e.preventDefault(); e.stopPropagation(); this.cad.cancel(); this.cad.input.value = '';
          const vv = this.view(); if (vv && (tag === 'input' || tag === 'button')) vv.el.focus({ preventScroll: true });
          return;
        }
        if (e.key === 'Escape' && (tag === 'input' || tag === 'select') && !e.target.closest('.modal-back, .inline-editor, .ctx-menu, .cmdline, .cc-input') && !e.defaultPrevented && this.tool && this.tool !== 'select' && !document.querySelector('.modal-back')) {
          e.target.blur(); const vv = this.view(); if (vv) vv.el.focus({ preventScroll: true }); this.escape(); return;
        }
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
        if (document.querySelector('.modal-back') || doc.querySelector('.modal-back')) return;
        const v = this.view();
        if (e.key === ' ' && !e.repeat) { this.spaceDown = true; this.spaceAt = performance.now(); this.spacePanned = false; if (tag === 'button') e.preventDefault(); }
        // a CAD command running: Enter / Space finish what it asks; typing goes to the command line
        if (this.cad && this.cad.busy()) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.spaceDown = false; this.cad.enter(); return; }
          if (e.key === 'Escape') { e.preventDefault(); this.cad.cancel(); return; }
          if (doc === document && this.cad.takeKey(e)) return;
        }
        // Enter on a markup whose point is its words opens them for editing, as F2 does elsewhere
        if (v && v.selection.size === 1 && (e.key === 'Enter' || e.key === 'F2') && !e.ctrlKey && !e.altKey && !this.inlineEditor) {
          const m = v.selected()[0];
          if (m && !m.locked && ['textbox', 'callout', 'note', 'comment', 'date'].includes(m.kind)) { e.preventDefault(); v.tools.editText(m); return; }
        }
        const draft = v && v.tools.draft;
        if (draft && draft.mode === 'poly') {
          if (e.key === 'Enter') { e.preventDefault(); v.tools.finishPoly(); return; }
          if (e.key === 'Backspace') { e.preventDefault(); v.tools.removeLastPoint(); return; }
        }
        if (v && v.selection.size && e.key.startsWith('Arrow') && !e.ctrlKey) {
          e.preventDefault();
          const st = (e.shiftKey ? 10 : 1);
          const d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
          // presses are added up and applied once a frame; a run of presses is one step to undo
          const N = this._nudge || (this._nudge = { dx: 0, dy: 0, raf: 0, last: 0 });
          N.dx += d[0]; N.dy += d[1];
          const apply = () => {
            N.raf = 0;
            const vv = this.view(); if (!vv) return;
            if (Date.now() - N.last > 700 || N.doc !== vv.doc) vv.doc.pushUndo(tr('Move'));
            N.last = Date.now(); N.doc = vv.doc;
            const sel = vv.selected().filter(m => !m.locked);
            sel.forEach(m => GP.annotations.move(m, N.dx, N.dy));
            N.dx = N.dy = 0;
            vv.doc.updateMarkups(sel);
          };
          // a small selection moves at once; a big one once a frame, with the presses added up
          if (v.selection.size <= 200 && !N.raf) apply();
          else if (!N.raf) N.raf = requestAnimationFrame(apply);
          return;
        }
        // sheet by sheet: Up and Down turn to the previous and next sheet
        if (v && v.single && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && !v.tools.draft && GP.settings.get('arrow_pages', true)) {
          e.preventDefault(); v.gotoPage(v.currentPage() + (e.key === 'ArrowDown' ? 1 : -1)); return;
        }
        if (e.key === 'Backspace' && v && v.selection.size) { e.preventDefault(); v.deleteSelected(); return; }
        // typing on the page goes to the command line (when it's shown); Enter or Space repeats the last command
        if (this.cad && doc === document && v && !e.repeat) {
          if (this.cad.takeKey(e)) return;
          if ((e.key === 'Enter') && this.cad.shown && !draft && !v.selection.size) { e.preventDefault(); this.cad.start(this.cad.last); return; }
          if (e.key === ' ' && draft && draft.mode === 'poly') { e.preventDefault(); this.spaceDown = false; v.tools.finishPoly(); return; }
        }
        const name = this.keyName(e);
        const hit = Object.values(this.actions).find(a => a.shortcut && a.shortcut.split(',').map(s => s.trim()).includes(name));
        if (hit) { e.preventDefault(); this.run(hit.id); }
      }, true);
      doc.addEventListener('keyup', e => {
        if (e.key !== ' ') return;
        const tapped = this.spaceDown && !this.spacePanned && performance.now() - (this.spaceAt || 0) < 350;
        this.spaceDown = false;
        // a tap of Space (no panning) repeats the last CAD command, as Enter does
        const tag = (e.target.tagName || '').toLowerCase();
        if (tapped && this.cad && this.cad.shown && !this.cad.busy() && doc === document && !['input', 'textarea', 'select'].includes(tag) && !document.querySelector('.modal-back')) {
          const v = this.view();
          if (v && !v.tools.draft && !v.selection.size) { e.preventDefault(); this.cad.start(this.cad.last); }
        }
      });
      if (doc !== document) return;
    }
    escape() {
      const v = this.view();
      if (this.cad && this.cad.cancel()) return;
      document.querySelectorAll('.ctx-menu').forEach(m => m.remove());
      this.closeMenus();
      // One press of Esc ends whatever is going on and goes back to Select. A measurement or shape
      // being drawn point by point is finished with the points so far - an area, perimeter or volume
      // closes its boundary by itself - so Esc is the way out of a takeoff command without losing the
      // work; anything else half drawn (a drag, a text selection) is dropped.
      const info = v && v.tools.draftInfo ? v.tools.draftInfo() : null;
      const drawing = !!(v && (v.tools.draft || v.tools.textSel));
      let made = null;
      if (info && info.enough) made = v.tools.finishPoly(false, true);
      else if (drawing) v.tools.cancel();
      if (GP.dfill && GP.dfill.active()) GP.dfill.clear(this);
      if (this._cutout) { this._cutout = null; this.status(tr('Cutouts done')); }
      const say = () => {
        if (!made) return false;
        v.select([made.id]);
        const A = GP.annotations;
        const what = A.isMeasure(made.kind)
          ? GP.measure.measureText(made.kind, made.pts, v.doc.scaleFor(made), '', made.props).replace(/\n/g, '  ')
          : (A.LABELS[made.kind] || made.kind);
        this.status(what + '  ' + (info.closed ? tr('(Esc closed the boundary and finished it; Ctrl+Z removes it)') : tr('(Esc finished it; Ctrl+Z removes it)')));
        return true;
      };
      if (this.tool !== 'select') { this.setTool('select'); if (!say()) this.status(tr('Back to Select')); return; }
      if (say()) return;
      if (drawing) return;
      if (v && v.selection.size) { v.select([]); return; }
    }
    bindDrop() {
      const r = this.root;
      r.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/uri-list')) { e.preventDefault(); r.classList.add('dropping'); } });
      r.addEventListener('dragleave', e => { if (e.target === r || !r.contains(e.relatedTarget)) r.classList.remove('dropping'); });
      r.addEventListener('drop', async e => {
        r.classList.remove('dropping');
        if (!e.dataTransfer.files.length) {
          // a link dragged from a web page or an e-mail: open the PDF behind it
          const u = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '').split(/\r?\n/).find(x => x && !x.startsWith('#'));
          if (u && GP.cloud && GP.cloud.isLink(u)) { e.preventDefault(); try { await GP.cloud.openLink(this, u.trim()); } catch (err) { this.error(err); } }
          return;
        }
        e.preventDefault();
        for (const f of e.dataTransfer.files) {
          if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') await this.openBytes(await GP.readFile(f), f.name, f.path);
          else if (/^image\//.test(f.type) && this.view()) { const url = await GP.readDataURL(f); const [w, h] = await GP.stamps.imageSize(url); const s = Math.min(1, 300 / w); this.clip = { type: 'image', img: url, w: w * s, h: h * s }; this.clipboard('paste'); }
        }
      });
      // paste images from the system clipboard
      document.addEventListener('paste', async e => {
        // a link pasted with nothing to type into: offer to open it
        const ae = document.activeElement;
        const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable);
        const text = !typing && e.clipboardData ? e.clipboardData.getData('text/plain') : '';
        if (text && GP.cloud && GP.cloud.isLink(text) && !document.querySelector('.modal-back') && !this.inlineEditor) {
          e.preventDefault();
          const k = GP.cloud.linkKind(text);
          const where = k && k !== 'web' ? GP.cloud.PROVIDERS[k].name : new URL(text.trim()).host;
          if (await GP.dialogs.confirm(tr('Open the PDF from this {w} link?').replace('{w}', where) + '\n' + text.trim().slice(0, 160), tr('Open from link'), tr('Open'))) {
            try { await GP.cloud.openLink(this, text.trim()); } catch (err) { this.error(err); }
          }
          return;
        }
        if (!this.view() || this.inlineEditor) return;
        if (performance.now() - (this._justPasted || 0) < 500) { e.preventDefault(); return; }       // (already pasted from here)
        if (typing || document.querySelector('.modal-back')) { if (this._pasteWait) { clearTimeout(this._pasteWait); this._pasteWait = null; } return; }
        const it0 = [...(e.clipboardData && e.clipboardData.items || [])].find(x => x.type.startsWith('image/'));
        // markups copied here last: the clipboard holds their marker, not a picture
        const it = text && text.startsWith('\u2063guava-markups:') ? null : it0;
        const wasKey = !!this._pasteWait;
        if (this._pasteWait) { clearTimeout(this._pasteWait); this._pasteWait = null; }
        if (!it) { if (wasKey || this.clip) this.clipboard('paste'); return; }
        const file = it.getAsFile();
        // our own snapshot coming back from the system clipboard: paste the snapshot itself (true size, sharp drawing)
        if (this.clip && this.clip.type === 'snap' && file && Math.abs(file.size - this.clip.pngSize) < 64) { this.clipboard('paste'); return; }
        e.preventDefault();
        const url = await GP.readDataURL(file);
        const [w, h] = await GP.stamps.imageSize(url);
        const s = Math.min(1, 300 / w);
        this.clip = { type: 'image', img: url, w: w * s, h: h * s };
        this.clipboard('paste');
      });
    }

    // ---------------------------------------------------------------- palette
    palette() {
      const list = Object.values(this.actions).filter(a => a.id !== 'esc');
      const wrap = document.createElement('div');
      wrap.className = 'palette';
      wrap.innerHTML = `<input class="pq" placeholder="${tr('Type a command...')}"><div class="pl"></div>`;
      let sel = 0, shown = [];
      const render = () => {
        const q = wrap.querySelector('.pq').value.toLowerCase();
        shown = list.filter(a => !q || a.label.toLowerCase().includes(q) || (a.tip || '').toLowerCase().includes(q)).slice(0, 60);
        sel = Math.min(sel, shown.length - 1);
        wrap.querySelector('.pl').innerHTML = shown.map((a, k) => `<div class="pi${k === sel ? ' on' : ''}" data-k="${k}"><span>${GP.esc(a.label)}</span><span class="sc">${GP.esc(GP.keyLabel(a.shortcut))}</span></div>`).join('');
      };
      let closeFn;
      const p = GP.dialogs.modal(tr('Command palette'), wrap, [], {
        cls: 'palette-modal', onOpen: (body, close) => {
          closeFn = close;
          const inp = wrap.querySelector('.pq');
          inp.oninput = () => { sel = 0; render(); };
          inp.onkeydown = e => {
            e.stopPropagation();
            if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, shown.length - 1); render(); e.preventDefault(); }
            if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); render(); e.preventDefault(); }
            if (e.key === 'Enter' && shown[sel]) { const id = shown[sel].id; close(null); this.run(id); }
            if (e.key === 'Escape') close(null);
          };
          wrap.querySelector('.pl').onclick = e => { const it = e.target.closest('.pi'); if (it) { const id = shown[+it.dataset.k].id; close(null); this.run(id); } };
          render();
        },
      });
      return p;
    }
    measureSummary() { return GP.commands.measureSummary(this); }

    // ---------------------------------------------------------------- welcome
    showWelcome() {
      if (this.welcome) { this.welcome.hidden = false; return; }
      const w = this.welcome = document.createElement('div');
      w.className = 'welcome';
      const recent = GP.settings.get('recent', []);
      const card = (a, ic, t, d, primary) => `<button class="w-card${primary ? ' primary' : ''}" data-a="${a}"><span class="w-ic">${GP.icon(ic, 22)}</span><span class="w-t">${GP.esc(t)}</span><span class="w-d">${GP.esc(d)}</span></button>`;
      w.innerHTML = `<div class="wbox">
        <div class="logo-row">${GP.logoMark(40)}<div>${GP.wordmark()}<div class="by">by A2Z Millwork</div></div></div>
        <h1>${tr('Mark up. Measure.')} <span>${tr('Deliver.')}</span></h1>
        <p class="lead">${tr('PDF markup, measuring and editing for millwork, construction and engineering drawings.')}</p>
        <div class="wbtns">${card('open', 'open', tr('Open PDF'), 'Ctrl+O', true)}${card('new', 'new', tr('New PDF'), 'Ctrl+N')}${card('combine', 'combine', tr('Combine files'), tr('Several PDFs into one'))}${card('from_images', 'from_images', tr('PDF from images'), tr('Scans and photos'))}</div>
        <h2>${tr('Start in a workspace')}</h2>
        <div class="w-ws">${GP.ribbon.list().filter(x => x.id !== 'all').map(x => `<button class="w-wsb${x.id === this.workspace ? ' on' : ''}" data-ws="${x.id}">${GP.icon(x.icon || 'workspace', 18)}<span><b>${GP.esc(GP.ribbon.nameOf(x))}</b><small>${GP.esc(GP.ribbon.descOf(x))}</small></span></button>`).join('')}</div>
        <p class="hint">${tr('Or drag PDF files onto this window. Press F1 for the user manual.')}</p>
        ${recent.length ? `<div class="recent"><b>${tr('Recently opened')}</b>${recent.map(r => `<div>${GP.icon('single', 14)}<span>${GP.esc(r)}</span></div>`).join('')}<small>${tr('(open them again with Open...)')}</small></div>` : ''}</div>`;
      w.addEventListener('click', e => { const b = e.target.closest('[data-ws]'); if (!b) return; GP.ribbon.apply(this, b.dataset.ws); w.querySelectorAll('.w-wsb').forEach(x => x.classList.toggle('on', x === b)); });
      w.onclick = e => { const t = e.target.closest('[data-a]'); if (t) this.run(t.dataset.a); };
      this.viewsEl.appendChild(w);
    }
    hideWelcome() { if (this.welcome) this.welcome.hidden = true; }
  }
  GP.MainWindow = MainWindow;
})();
