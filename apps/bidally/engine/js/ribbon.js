/* The ribbon, version 2, and workspaces.
 *
 * Ribbon: tabs hold titled panels; a panel groups commands that do the same kind of job, with the
 * ones used most as large buttons and the rest as small buttons stacked three high. When the window
 * is too narrow, panels fold from the right into one button that opens the panel as a pop-up.
 *
 * Workspaces: a named setup for one kind of work - which ribbon tabs show, whether the CAD toolbar
 * and the command line are out, which side panels are open. Pick one from the header; the choice
 * is remembered. "All tools" shows everything. */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;

  // ---------------------------------------------------------------- icons for every action
  // CAD commands get the CAD drawing of the command (grips on the points you pick)
  Object.assign(GP.Cad.ICONS, {
    line: 'c_line', pline: 'c_pline', rect: 'c_rect', circle: 'c_circle', arc: 'c_arc', ellipse: 'c_ellipse', polygon: 'c_ngon', spline: 'c_spline', hatch: 'c_hatch',
    xline: 'c_xline', ray: 'c_ray', point: 'c_point', donut: 'c_donut', revcloud: 'c_cloud', dtext: 'c_dtext', mtext: 'c_mtext', leader: 'c_leader',
    dimlinear: 'd_linear', dimaligned: 'd_aligned', dimangular: 'd_angular', dimradius: 'd_radius', dimdiameter: 'd_dia', dimcontinue: 'd_cont', dimbaseline: 'd_base', dim: 'd_smart',
    dist: 'c_dist', idpoint: 'c_id', area: 'm_area', room: 'm_room', list: 'c_list', properties: 'props',
    oops: 'cm_oops', zoom: 'zoomw', pan: 'hand', regen: 'regen', osnap: 'osnap', ortho: 'ortho', grip: 'grips', undo: 'undo', redo: 'redo', zoomext: 'fitp',
    layer: 'cm_layers', laymcur: 'lay_mcur', laycur: 'lay_cur', laymch: 'lay_match', layoff: 'lay_off', layon: 'lay_on', layiso: 'lay_iso', layuniso: 'lay_uniso', laylck: 'lay_lock', layulk: 'lay_unlock',
    block: 'cm_block', insert: 'cm_insert', wblock: 'cm_wblock', attdef: 'cm_attdef', attedit: 'cm_attedit', bcount: 'cm_bcount', dataextraction: 'cm_dx',
    xattach: 'cm_xref', xref: 'xr_manage', xclip: 'xr_clip', xbind: 'xr_bind', hatchedit: 'c_hatchedit',
    gchorizontal: 'cn_h', gcvertical: 'cn_v', gcparallel: 'cn_par', gcperpendicular: 'cn_per', gccollinear: 'cn_col', gccoincident: 'cn_coi', gcequal: 'cn_eq', gcfix: 'cn_fix', gcconcentric: 'cn_con',
    geomconstraint: 'cn_gc', autoconstrain: 'cn_auto', dclinear: 'cn_dl', dchorizontal: 'cn_dh', dcvertical: 'cn_dv', dcaligned: 'cn_da', dcradius: 'cn_dr', dcdiameter: 'cn_dd', dcangular: 'cn_dan',
    parameters: 'cn_param', delconstraint: 'cn_del', constraintbar: 'cn_show',
    cmove: 'cm_cmove', ccopy: 'cm_ccopy', snapshot: 'snapshot', arrayrect: 'cm_array', arraypolar: 'cm_arrayp', arraypath: 'cm_arraypath', draworder: 'cm_order', group: 'cm_group', ungroup: 'cm_ungroup',
  });
  const ICON = {
    customize: 'customize', tool_settings: 'tool_settings',
    cloud_open: 'cloud_open', cloud_save: 'cloud_save', cloud_link: 'cloud_link', cloud_accounts: 'cloud_accounts',
    new: 'new', open: 'open', save: 'save', save_as: 'save_as', print: 'print', close: 'close', prefs: 'settings', compare: 'compare',
    file_size: 'file_size', pdfa: 'pdfa', web_page: 'web_page', batch: 'batch', review_log: 'review_log', translate: 'translate',
    preflight: 'preflight', spell: 'spell', rewrite: 'rewrite', form_detect: 'form_detect', ocr_review: 'ocr_review', macros: 'macros', macro_record: 'macro_record',
    set_new: 'set_new', set_slip: 'set_slip', set_panel: 'set_panel', set_log: 'set_log', set_combine: 'set_combine', set_next: 'next_page', set_prev: 'prev_page',
    tool_vsearch: 'vsearch', space_make: 'space_make', spaces: 'spaces', qlink: 'qlink', photo_add: 'photo_add',
    read_aloud: 'read_aloud', find_pii: 'find_pii', form_rules: 'form_rules', form_check: 'form_check', sheet_index: 'sheet_index', page_groups: 'page_groups',
    export_docx: 'export', export_xlsx: 'xlsx', export_pptx: 'export', export_dxf: 'export', export_png: 'image', export_jpg: 'image', export_txt: 'export', export_html: 'export', export_svg: 'export',
    undo: 'undo', redo: 'redo', find: 'search', find_next: 'search', find_prev: 'search', replace: 'replace', edit_here: 'edittext',
    copy: 'copy', cut: 'cut', paste: 'paste', duplicate: 'duplicate', select_all: 'select_all', delete_annot: 'del',
    zoom_in: 'zoomin', zoom_out: 'zoomout', fit_width: 'fitw', fit_page: 'fitp', actual: 'actual', layout_single: 'single', layout_continuous: 'scroll',
    next_page: 'pg_next', prev_page: 'pg_prev', first_page: 'pg_first', last_page: 'pg_last', goto_page: 'pages', prev_view: 'v_back', next_view: 'v_fwd',
    sidebar: 'thumbs', bookmarks: 'bookmarks', layers: 'pdflayers', attachments: 'attach', props: 'props', markups: 'list', chest: 'chest',
    split: 'splitv', split_v: 'splitv', split_h: 'splith', split_grid: 'splitg', split_off: 'single', popout: 'popout',
    night: 'night', thin_lines: 'line', hl_fields: 'hl_fields', show_markups: 'cn_show', grid: 'grid', snap_grid: 'grid', snap_objects: 'osnap', snap_page: 'fitp',
    osnap: 'osnap', osnap_settings: 'settings', ortho: 'ortho', polar: 'polar', otrack: 'otrack', dyn: 'dyn', cad_trim_mode: 'trim_mode', cad_grips: 'grips',
    arrow_pages: 'pg_next', grid_settings: 'settings', page_wheel: 'scroll', free_pan: 'hand', mouse_standard: 'select', mouse_hand: 'hand', mouse_cad: 'zoomin',
    theme_light: 'sun', theme_dark: 'night', theme_system: 'splitv', ribbon: 'workspace', collapse: 'collapse', qat: 'more', qat_custom: 'settings', labels: 'textbox', shortcuts: 'settings',
    bring_front: 'front', send_back: 'back', align_left: 'align_l', align_center: 'align_c', align_right: 'align_r', align_top: 'align_t', align_middle: 'align_m', align_bottom: 'align_b',
    align_dist_h: 'dist_h', align_dist_v: 'dist_v', lock: 'lock', unlock_all: 'unlock', group: 'group', ungroup: 'cm_ungroup',
    cad_bar: 'cad', cmdline: 'cm_cmd', cad_help: 'help', cad_move: 'cm_move', cad_copy: 'cm_copy', cad_rotate: 'cm_rotate', cad_scale: 'cm_scale', cad_mirror_h: 'cm_mirror', cad_mirror_v: 'cm_mirror', cad_array: 'cm_array', cad_offset: 'cm_offset',
    tool_select: 'select', tool_hand: 'hand', tool_editobjects: 'grips',
    setup_sig: 'signature', setup_init: 'initials', stamps: 'stamp', author: 'studio', ocr: 'ocr', header: 'header', watermark: 'watermark', background: 'background',
    remove_bg: 'erasecontent', remove_wm: 'erasecontent', remove_hf: 'erasecontent', compress: 'flatten', doc_props: 'props', flatten: 'flatten',
    skills: 'ai', skill_new: 'new',
    takeoff_panel: 'takeoff', count_symbol: 'symbols', count_symbols: 'symbols', count_group: 'count_group', measure_segments: 'segs', segment_list: 'segs',
    cursor_settings: 'xhair', rotate_view_l: 'rotl', rotate_view_r: 'rotr', rotate_view_0: 'rotr', sequences: 'seq', renumber: 'seq', measure_cutout: 'cutout', measure_cutout_clear: 'cutout', set_scale: 'scale', sheet_scales: 'scale', viewports: 'viewports', measure_summary: 'summary', room_settings: 'settings', precision: 'precision',
    next_markup: 'next_mk', prev_markup: 'prev_mk', delete_markups: 'del', flatten_markups: 'flatten', unflatten: 'unflatten', summary: 'summary', changes: 'changes',
    search_redact: 'search_redact', apply_redact: 'apply_redact', apply_sel_redact: 'apply_redact', security: 'shield', remove_security: 'unlock', sanitize: 'sanitize',
    multi_sign: 'multi_sign', sign_batch: 'multi_sign', compare_batch: 'compare', print_batch: 'print', apply_placeholders: 'placeholder', digisign: 'digisign', unlock: 'unlock',
    next_field: 'next_field', prev_field: 'next_field', reset_form: 'undo', export_form: 'export',
    rot_l: 'rotl', rot_r: 'rotr', del_page: 'page_delete', move_up: 'move_up', move_down: 'move_down', insert_pdf: 'page_insert_pdf', combine: 'combine', from_images: 'from_images',
    insert_blank: 'page_insert', extract: 'page_extract', dup_pages: 'dup_pages', split_doc: 'split_doc', uncrop: 'uncrop', sheet_links: 'autolink', page_labels: 'labels', stitch: 'stitch',
    reverse: 'cm_reverse', ai_panel: 'ai', ai_review: 'ai', ai_rooms: 'm_room', ai_settings: 'settings', ai_connect: 'mcp',
    studio_panel: 'studio', studio_start: 'studio', studio_join: 'join', studio_invite: 'invite', studio_record: 'xlsx', studio_leave: 'close', studio_add_doc: 'new', studio_servers: 'cloud', studio_rooms: 'studio', studio_people: 'invite', studio_setup: 'cloud', studio_setup_copy: 'copy', studio_cursors: 'studio', studio_follow: 'join', project_open: 'folder', project_checkin: 'checkin',
    manual: 'help', workspace: 'workspace', palette: 'search', license: 'shield', about: 'help', esc: 'close',
  };
  const TOOL_ICON = { f_text: 'field', f_check: 'check', f_radio: 'radio', f_combo: 'combo', f_sign: 'sign_field', f_initials: 'init_field', editobjects: 'grips' };
  /** The icon name for an action. */
  function iconFor(app, id) {
    if (ICON[id]) return ICON[id];
    if (id.startsWith('cmd_')) return GP.Cad.ICONS[id.slice(4)] || 'cm_cmd';
    if (id.startsWith('tool_')) { const t = id.slice(5); return TOOL_ICON[t] || (GP.ICONS[t] ? t : 'select'); }
    if (id.startsWith('convert_')) return 'convert';
    if (id.startsWith('ws_')) { const w = list().find(x => 'ws_' + x.id === id); return (w && w.icon) || 'workspace'; }
    const a = app && app.actions[id];
    return (a && a.icon) || 'more';
  }

  // ---------------------------------------------------------------- the tabs
  // A panel is [title, items, launcher]. "+id" is a large button, "id" a small one.
  const T = (id, title, panels) => ({ id, title, panels });
  function tabs() {
    return [
      T('home', tr('Home'), [
        [tr('File'), ['+open', '+save', 'save_as', 'print', 'print_batch', 'new', 'cloud_open', 'cloud_save', 'cloud_link'], 'prefs'],
        [tr('History'), ['undo', 'redo', 'cmd_oops']],
        [tr('Clipboard'), ['+paste', 'cut', 'copy', 'duplicate']],
        [tr('Navigate'), ['+tool_select', '+tool_hand', 'tool_lasso', 'prev_view', 'next_view', 'goto_page']],
        [tr('Zoom'), ['+fit_width', 'fit_page', 'actual', 'zoom_in', 'zoom_out', 'cmd_zoom']],
        [tr('Find'), ['+find', 'replace', 'palette']],
        [tr('Panels'), ['sidebar', 'markups', 'props', 'chest', 'takeoff_panel', 'bookmarks', 'layers']],
      ]),
      T('markup', tr('Markup'), [
        [tr('Text review'), ['+tool_highlight', 'tool_underline', 'tool_strikeout', 'tool_comment', 'tool_note']],
        [tr('Text'), ['+tool_textbox', '+tool_callout']],
        [tr('Shapes'), ['+tool_rect', '+tool_cloud', 'tool_ellipse', 'tool_circle', 'tool_polygon']],
        [tr('Lines'), ['+tool_line', '+tool_arrow', 'tool_polyline', 'tool_arc', 'tool_curve', 'tool_ink', 'tool_ink_hl']],
        [tr('Insert'), ['+tool_stamp', '+tool_table', 'tool_image', 'tool_attach', 'tool_date', 'tool_legend'], 'stamps'],
        [tr('Numbering'), ['sequences', 'renumber']],
        [tr('Cover and erase'), ['+tool_mask', 'tool_eraser']],
        [tr('Arrange'), ['bring_front', 'send_back', 'group', 'align_left', 'align_center', 'align_right', 'align_top', 'align_middle', 'align_bottom', 'ungroup', 'lock', 'unlock_all']],
      ]),
      T('measure', tr('Measure'), [
        [tr('Scale'), ['+set_scale', 'tool_m_calibrate', 'sheet_scales', 'viewports', 'precision']],
        [tr('Distance'), ['+tool_m_length', 'tool_m_poly', 'tool_m_between', 'tool_m_perimeter']],
        [tr('Area and volume'), ['+tool_m_area', '+tool_m_room', 'tool_dfill', 'tool_m_volume', 'measure_cutout'], 'room_settings'],
        [tr('Angles and arcs'), ['tool_m_angle', 'tool_m_radius', 'tool_m_diameter']],
        [tr('Count'), ['+tool_m_count', '+count_symbol', 'count_group', 'tool_vsearch']],
        [tr('Spaces'), ['+space_make', 'spaces']],
        [tr('Results'), ['+measure_summary', '+takeoff_panel', 'qlink', 'markups', 'convert_m_area']],
        [tr('Precision aids'), ['osnap', 'ortho', 'polar', 'otrack', 'snap_grid', 'mouse_cad'], 'osnap_settings'],
      ]),
      T('takeoff', tr('Takeoff'), [
        [tr('Scale'), ['+set_scale', 'tool_m_calibrate', 'sheet_scales', 'viewports', 'precision']],
        [tr('Count'), ['+tool_m_count', '+count_symbol', 'count_group', 'count_symbols', 'tool_vsearch'], 'count_symbols'],
        [tr('Length'), ['+tool_m_length', '+tool_m_poly', 'tool_m_perimeter', 'tool_m_between', 'measure_segments', 'segment_list']],
        [tr('Area and volume'), ['+tool_m_area', '+tool_m_room', 'tool_dfill', 'tool_m_volume', 'measure_cutout', 'measure_cutout_clear'], 'room_settings'],
        [tr('Angles and arcs'), ['tool_m_angle', 'tool_m_radius', 'tool_m_diameter']],
        [tr('Groups and spaces'), ['+space_make', 'spaces', 'sequences', 'renumber']],
        [tr('Totals and reports'), ['+takeoff_panel', '+measure_summary', '+qlink', 'review_log', 'tool_table', 'tool_legend', 'markups']],
        [tr('Precision aids'), ['osnap', 'ortho', 'polar', 'otrack', 'snap_grid', 'mouse_cad'], 'osnap_settings'],
      ]),
      T('draw', tr('Draw'), [
        [tr('Lines'), ['+cmd_line', '+cmd_pline', 'cmd_xline', 'cmd_ray', 'cmd_spline']],
        [tr('Shapes'), ['+cmd_rect', '+cmd_circle', 'cmd_arc', 'cmd_ellipse', 'cmd_polygon', 'cmd_donut', 'cmd_revcloud', 'cmd_point']],
        [tr('Fill'), ['+cmd_hatch', 'cmd_hatchedit']],
        [tr('Text'), ['+cmd_mtext', 'cmd_dtext', 'cmd_leader']],
        [tr('Dimensions'), ['+cmd_dim', '+cmd_dimlinear', 'cmd_dimaligned', 'cmd_dimangular', 'cmd_dimradius', 'cmd_dimdiameter', 'cmd_dimcontinue', 'cmd_dimbaseline']],
        [tr('Inquiry'), ['cmd_dist', 'cmd_idpoint', 'cmd_list', 'cmd_area', 'cmd_room']],
        [tr('Command'), ['+cmdline', 'cad_bar', 'cad_help']],
      ]),
      T('modify', tr('Modify'), [
        [tr('Transform'), ['+cmd_move', '+cmd_copy', 'cmd_rotate', 'cmd_scale', 'cmd_mirror', 'cmd_stretch', 'cmd_align']],
        [tr('Cut and join'), ['+cmd_trim', '+cmd_extend', 'cmd_break', 'cmd_breakatpoint', 'cmd_join', 'cmd_lengthen']],
        [tr('Corners'), ['+cmd_fillet', 'cmd_chamfer', 'cmd_blend']],
        [tr('Repeat'), ['+cmd_offset', '+cmd_arrayrect', 'cmd_arraypolar', 'cmd_arraypath', 'cmd_divide', 'cmd_measure']],
        [tr('Edit objects'), ['+cmd_erase', 'cmd_explode', 'cmd_pedit', 'cmd_reverse', 'cmd_overkill', 'cmd_matchprop']],
        [tr('Order and groups'), ['cmd_draworder', 'cmd_group', 'cmd_ungroup']],
        [tr('Editing aids'), ['cad_trim_mode', 'cad_grips', 'dyn']],
      ]),
      T('organize', tr('Organize'), [
        [tr('Layers'), ['+cmd_layer', 'cmd_laymcur', 'cmd_laycur', 'cmd_laymch', 'cmd_layoff', 'cmd_layon', 'cmd_layiso', 'cmd_layuniso', 'cmd_laylck', 'cmd_layulk']],
        [tr('Blocks'), ['+cmd_insert', '+cmd_block', 'cmd_wblock', 'cmd_attdef', 'cmd_attedit', 'cmd_bcount']],
        [tr('Data'), ['+cmd_dataextraction']],
        [tr('References'), ['+cmd_xattach', 'cmd_xref', 'cmd_xclip', 'cmd_xbind']],
      ]),
      T('parametric', tr('Parametric'), [
        [tr('Geometric'), ['+cmd_autoconstrain', 'cmd_gccoincident', 'cmd_gccollinear', 'cmd_gcconcentric', 'cmd_gcfix', 'cmd_gcparallel', 'cmd_gcperpendicular', 'cmd_gchorizontal', 'cmd_gcvertical', 'cmd_gcequal']],
        [tr('Dimensional'), ['+cmd_dclinear', 'cmd_dcaligned', 'cmd_dcangular', 'cmd_dcradius', 'cmd_dcdiameter']],
        [tr('Manage'), ['+cmd_parameters', 'cmd_delconstraint', 'cmd_constraintbar']],
      ]),
      T('document', tr('Document'), [
        [tr('Cloud'), ['+cloud_open', 'cloud_save', 'cloud_link', 'cloud_accounts']],
        [tr('Drawing set'), ['+set_new', '+set_slip', 'set_panel', 'set_log', 'set_combine']],
        [tr('Edit content'), ['+tool_edittext', '+tool_addtext', 'tool_erasecontent', 'cmd_cmove', 'cmd_ccopy', 'tool_link']],
        [tr('Capture'), ['+cmd_snapshot', 'tool_capture']],
        [tr('Page design'), ['+watermark', 'header', 'background', 'remove_wm', 'remove_hf', 'remove_bg']],
        [tr('Pages'), ['+insert_blank', '+insert_pdf', 'del_page', 'extract', 'dup_pages', 'rot_l', 'rot_r', 'move_up', 'move_down']],
        [tr('Combine and split'), ['+combine', 'from_images', 'split_doc', 'stitch']],
        [tr('Sheets'), ['+sheet_links', '+sheet_index', '+page_groups', 'tool_crop', 'uncrop', 'page_labels']],
        [tr('Bring in'), ['+web_page', 'attachments']],
        [tr('Many files at once'), ['+batch']],
        [tr('Text recognition'), ['+ocr', 'ocr_review']],
        [tr('Finish'), ['+preflight', '+file_size', 'compress', 'pdfa', 'flatten', 'doc_props']],
      ]),
      T('forms', tr('Forms'), [
        [tr('Fields'), ['+tool_f_text', 'tool_f_check', 'tool_f_radio', 'tool_f_combo']],
        [tr('Signing fields'), ['tool_f_sign', 'tool_f_initials']],
        [tr('Fill in'), ['+hl_fields', 'next_field', 'prev_field', 'reset_form', 'export_form']],
        [tr('Calculations and checks'), ['+form_rules', '+form_check']],
        [tr('From a printed form'), ['+form_detect']],
      ]),
      T('protect', tr('Sign and protect'), [
        [tr('Sign'), ['+tool_signature', 'tool_initials', 'tool_date', 'multi_sign'], 'setup_sig'],
        [tr('Requests'), ['+tool_placeholder', 'apply_placeholders']],
        [tr('Certify'), ['+digisign', 'sign_batch']],
        [tr('Redact'), ['+tool_redact', '+find_pii', 'search_redact', 'apply_redact', 'apply_sel_redact']],
        [tr('Security'), ['+security', 'remove_security', 'sanitize']],
      ]),
      T('review', tr('Review'), [
        [tr('Markups'), ['+markups', 'prev_markup', 'next_markup', 'show_markups']],
        [tr('Site photos'), ['+photo_add']],
        [tr('Compare'), ['+compare', 'changes', 'compare_batch']],
        [tr('Report'), ['+review_log', 'summary', 'measure_summary']],
        [tr('Words'), ['+spell', '+rewrite']],
        [tr('Languages and voice'), ['+translate', '+read_aloud']],
        [tr('Finalize'), ['flatten_markups', 'unflatten', 'delete_markups']],
        [tr('Studio session'), ['+studio_start', 'studio_join', 'studio_invite', 'studio_add_doc', 'studio_people', 'studio_servers', 'studio_follow', 'studio_cursors', 'studio_record', 'studio_leave', 'studio_panel']],
        [tr('Project folder'), ['+project_open', 'project_checkin']],
      ]),
      T('ai', tr('AI'), [
        [tr('Assistant'), ['+ai_panel', '+ai_review', '+ai_rooms']],
        [tr('Skills'), ['+skills', '+skill_new']],
        [tr('Read and write'), ['+translate', '+read_aloud', 'sheet_index']],
        [tr('Many files at once'), ['+batch', '+macros', 'macro_record']],
        [tr('Setup'), ['ai_settings', 'ai_connect']],
      ]),
      T('view', tr('View'), [
        [tr('Page layout'), ['+layout_continuous', 'layout_single', 'page_wheel', 'free_pan']],
        [tr('Rotate view'), ['rotate_view_l', 'rotate_view_r', 'rotate_view_0']],
        [tr('Split screen'), ['+split_v', 'split_h', 'split_grid', 'split_off', 'popout']],
        [tr('Display'), ['night', 'thin_lines', 'show_markups', 'grid', 'hl_fields', 'cursor_settings'], 'grid_settings'],
        [tr('Mouse'), ['mouse_standard', 'mouse_hand', 'mouse_cad']],
        [tr('Theme'), ['theme_light', 'theme_dark', 'theme_system']],
        [tr('Interface'), ['ribbon', 'labels', 'qat', 'shortcuts', 'customize', 'manual']],
      ]),
    ];
  }

  // ---------------------------------------------------------------- workspaces
  const WORKSPACES = [
    { id: 'review', name: () => tr('Review and markup'), desc: () => tr('Comment, mark up and sign drawings and documents'), icon: 'comment',
      tabs: ['home', 'markup', 'review', 'protect', 'view'], cadbar: false, cmdline: false, left: true, right: 'props' },
    { id: 'takeoff', name: () => tr('Measure and takeoff'), desc: () => tr('Set scales, measure lengths, areas and counts with symbols, and total them'), icon: 'takeoff',
      tabs: ['home', 'takeoff', 'measure', 'markup', 'review', 'view'], cadbar: false, cmdline: false, left: true, right: 'takeoff' },
    { id: 'drafting', name: () => tr('2D drafting'), desc: () => tr('Draw and edit with CAD commands, layers, blocks and constraints'), icon: 'c_pline',
      tabs: ['home', 'draw', 'modify', 'organize', 'parametric', 'measure', 'view'], cadbar: true, cmdline: true, left: false, right: 'props' },
    { id: 'editing', name: () => tr('PDF editing'), desc: () => tr('Edit text and pages, build forms, protect and finish files'), icon: 'edittext',
      tabs: ['home', 'document', 'forms', 'protect', 'view'], cadbar: false, cmdline: false, left: true, right: false },
    { id: 'collab', name: () => tr('Collaboration'), desc: () => tr('Live Studio sessions, project folders and markup review'), icon: 'studio',
      tabs: ['home', 'review', 'markup', 'ai', 'view'], cadbar: false, cmdline: false, left: true, right: 'studio' },
    { id: 'all', name: () => tr('All tools'), desc: () => tr('Every tab and panel'), icon: 'workspace',
      tabs: null, cadbar: null, cmdline: null, left: null, right: null },
  ];
  // workspaces you make or change are kept as plain data in the settings ("workspaces_custom"); one
  // with a built-in's id replaces that built-in until "Reset to original"
  const saved = () => GP.settings.get('workspaces_custom', []);
  const nameOf = w => typeof w.name === 'function' ? w.name() : w.name;
  const descOf = w => typeof w.desc === 'function' ? w.desc() : (w.desc || '');
  function list() {
    const own = saved(), out = [];
    for (const b of WORKSPACES) { const o = own.find(x => x.id === b.id); out.push(o ? Object.assign({}, b, o, { edited: true, builtin: true }) : Object.assign({ builtin: true }, b)); }
    const allWs = out.pop();
    return out.concat(own.filter(x => !WORKSPACES.some(b => b.id === x.id)).map(x => Object.assign({ icon: 'workspace' }, x)), [allWs]);
  }
  const wsById = id => { const l = list(); return l.find(w => w.id === id) || l[l.length - 1]; };
  /** One action per workspace (ws_<id>) for menus, the palette and the Quick Access bar. */
  function ensureActions(app) {
    for (const w of list()) {
      const id = 'ws_' + w.id, a = app.actions[id];
      if (a) { a.label = nameOf(w); a.tip = descOf(w); continue; }
      app.act(id, nameOf(w), () => apply(app, w.id), '', { check: () => app.workspace === w.id, tip: descOf(w), noDoc: true });
    }
    for (const id of Object.keys(app.actions)) if (id.startsWith('ws_') && !list().some(w => 'ws_' + w.id === id)) delete app.actions[id];
  }
  /** A panel's lasting key: its tab and its first command. */
  const panelKey = (tabId, spec) => tabId + '/' + String(spec[1][0] || '').replace(/^\+/, '');

  // ---------------------------------------------------------------- building the ribbon
  function button(app, id, size) {
    const a = app.actions[id];
    if (!a) return null;
    const b = document.createElement('button');
    b.className = 'rbtn ' + size; b.dataset.act = id;
    b.title = (a.tip || a.label).replace(/\.\.\.$/, '') + (a.shortcut ? `  (${GP.keyLabel(a.shortcut)})` : '');
    // and, for a drawing tool, how it is used: pressing once or dragging is the thing people guess wrong
    if (GP.toolHint) { const how = GP.toolHint.how(a.tool || id); if (how) b.title += '\n' + how; }
    const label = (a.short || a.label).replace(/\.\.\.$/, '').replace(/ \(.*\)$/, '');
    b.innerHTML = GP.icon(iconFor(app, id), size === 'big' ? 24 : 16) + `<span class="lbl">${GP.esc(label)}</span>`;
    b.onclick = () => { closePop(); app.run(id); };
    if (a.tool && ['stamp', 'signature', 'initials'].includes(a.tool)) b.oncontextmenu = e => { e.preventDefault(); app.toolMenu(a.tool, e.clientX, e.clientY); };

    return b;
  }
  function panelEl(app, [title, items, launcher]) {
    const p = document.createElement('div'); p.className = 'rpanel';
    const box = document.createElement('div'); box.className = 'rp-items';
    let col = null;
    for (const raw of items) {
      const big = raw[0] === '+', id = big ? raw.slice(1) : raw;
      const b = button(app, id, big ? 'big' : 'small');
      if (!b) continue;
      if (big) { col = null; box.appendChild(b); continue; }
      if (!col || col.children.length >= 3) { col = document.createElement('div'); col.className = 'rp-col'; box.appendChild(col); }
      col.appendChild(b);
    }
    if (!box.children.length) return null;
    const t = document.createElement('div'); t.className = 'rp-title';
    t.innerHTML = `<span>${GP.esc(title)}</span>`;
    if (launcher && app.actions[launcher]) {
      const l = document.createElement('button'); l.className = 'rp-launch'; l.dataset.act = launcher;
      l.title = app.actions[launcher].label.replace(/\.\.\.$/, ''); l.innerHTML = GP.icon('launcher', 12);
      l.onclick = () => { closePop(); app.run(launcher); };
      t.appendChild(l);
    }
    p.append(box, t);
    p.dataset.title = title;
    return p;
  }
  let pop = null;
  function closePop() { if (pop) { pop.remove(); pop = null; } }
  document.addEventListener('pointerdown', e => { if (pop && !pop.contains(e.target) && !e.target.closest('.rbtn.fold')) closePop(); }, true);
  /** Fold panels from the right until the tab fits. */
  function fold(app, body, panels) {
    const els = [...body.children];
    // fold from the right, skipping panels too narrow for folding to save room
    const order = [];
    for (let k = els.length - 1; k > 0; k--) if (els[k].offsetWidth > 118) order.push(k);
    for (let k = els.length - 1; k > 0; k--) if (!order.includes(k)) order.push(k);
    const folded = [];
    for (const k of order) {
      if (body.scrollWidth <= body.clientWidth + 1) break;
      const full = els[k], spec = panels[k];
      const first = spec[1].map(x => x.replace(/^\+/, '')).find(id => app.actions[id]);
      const f = document.createElement('div'); f.className = 'rpanel folded';
      const b = document.createElement('button'); b.className = 'rbtn fold';
      b.innerHTML = GP.icon(iconFor(app, first), 24) + `<span class="lbl">${GP.esc(spec[0])}</span><span class="chev">▼</span>`;
      b.title = spec[0]; b.dataset.holds = spec[1].map(x => x.replace(/^\+/, '')).join(' ');
      b.onclick = () => {
        if (pop && pop._for === b) { closePop(); return; }
        closePop();
        pop = document.createElement('div'); pop.className = 'rp-pop'; pop._for = b;
        pop.appendChild(panelEl(app, spec));
        document.body.appendChild(pop);
        const r = b.getBoundingClientRect();
        pop.style.left = Math.max(4, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + 'px'; pop.style.top = (r.bottom + 4) + 'px';
        app.refreshChecks();
      };
      f.appendChild(b);
      body.replaceChild(f, full);
      folded.push([f, full]);
    }
    // then open again, from the left, any folded panel that fits in the room left over
    folded.sort((a, b) => els.indexOf(a[1]) - els.indexOf(b[1]));
    for (const [f, full] of folded) {
      body.replaceChild(full, f);
      if (body.scrollWidth > body.clientWidth + 1) body.replaceChild(f, full);
    }
  }
  function build(app) {
    const r = app.ribbonEl;
    closePop();
    r.innerHTML = '';
    r.classList.toggle('classic', !app.ribbonMode);
    r.classList.toggle('nolabels', !app.labels);
    const all = tabs(), ws = wsById(app.workspace), hide = new Set(ws.hide || []);
    const shown = (ws.tabs ? ws.tabs.map(id => all.find(t => t.id === id)).filter(Boolean) : all)
      .map(t => Object.assign({}, t, { panels: t.panels.filter(p => !hide.has(panelKey(t.id, p))) })).filter(t => t.panels.length);
    if (!shown.length) shown.push(all[0]);
    const head = document.createElement('div'); head.className = 'rtabs';
    const body = document.createElement('div'); body.className = 'rbody';
    r.append(head, body);
    let cur = shown.find(t => t.id === app.ribbonTabId) || shown[0];
    const showTab = t => {
      cur = t; app.ribbonTabId = t.id;
      app.ribbonTab = all.findIndex(x => x.id === t.id);
      head.querySelectorAll('button[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t.id));
      body.innerHTML = '';
      const list = app.ribbonMode ? t.panels : [].concat(...shown.slice(0, 3).map(x => x.panels));
      const used = [];
      for (const spec of list) { const p = panelEl(app, spec); if (p) { body.appendChild(p); used.push(spec); } }
      if (app.ribbonMode && body.isConnected) fold(app, body, used);
      app.refreshChecks();
    };
    if (app.ribbonMode) {
      for (const t of shown) {
        const b = document.createElement('button'); b.textContent = t.title; b.dataset.tab = t.id;
        b.onclick = () => { r.classList.remove('collapsed'); showTab(t); };
        b.ondblclick = () => r.classList.toggle('collapsed');
        head.appendChild(b);
      }
      head.appendChild(Object.assign(document.createElement('span'), { className: 'rt-spacer' }));
      const c = document.createElement('button'); c.className = 'rt-tool'; c.title = app.actions.collapse ? app.actions.collapse.label + ' (Ctrl+F1)' : '';
      c.innerHTML = GP.icon('collapse', 16); c.onclick = () => r.classList.toggle('collapsed');
      head.appendChild(c);
    }
    showTab(cur);
    if (!build._resize) { build._resize = true; window.addEventListener('resize', GP.debounce(() => app.buildRibbon(), 200)); }
    if (!build._fonts && document.fonts) { build._fonts = true; document.fonts.ready.then(() => app.buildRibbon()); }
  }
  /** The old flat form [title, [[id, icon] | '|']] that other parts (Quick Access) read. */
  function flat(app) {
    return tabs().map(t => [t.title, [].concat(...t.panels.map((p, k) => (k ? ['|'] : []).concat(p[1].map(x => { const id = x.replace(/^\+/, ''); return [id, iconFor(app, id)]; }))))]);
  }

  // ---------------------------------------------------------------- the workspace switcher
  function switcher(app) {
    const b = document.createElement('button');
    b.className = 'ws-switch'; b.title = tr('Workspace');
    const paint = () => { b.innerHTML = `<span class="ws-dot"></span><span class="ws-name">${GP.esc(nameOf(wsById(app.workspace)))}</span><span class="chev">${GP.icon('expand', 14)}</span>`; };
    paint();
    b.onclick = e => { e.stopPropagation(); menu(app, b); };
    b._paint = paint;
    return b;
  }
  function menu(app, anchor) {
    document.querySelectorAll('.ws-menu').forEach(x => x.remove());
    const m = document.createElement('div'); m.className = 'ws-menu';
    m.innerHTML = `<h5>${GP.esc(tr('Workspace'))}</h5>`;
    const ws = list();
    ws.forEach((w, k) => {
      if (k && !w.builtin && ws[k - 1].builtin) m.insertAdjacentHTML('beforeend', `<h5>${GP.esc(tr('Your workspaces'))}</h5>`);
      const it = document.createElement('div'); it.className = 'ws-item' + (w.id === app.workspace ? ' on' : ''); it.dataset.ws = w.id;
      it.innerHTML = `<span class="wi">${GP.icon(w.icon || 'workspace', 20)}</span><span><b>${GP.esc(nameOf(w))}${w.edited ? ` <em>${GP.esc(tr('changed'))}</em>` : ''}</b><small>${GP.esc(descOf(w))}</small></span><span class="tick">${w.id === app.workspace ? '✓' : ''}</span>`;
      it.onclick = () => { m.remove(); apply(app, w.id); };
      m.appendChild(it);
    });
    const foot = document.createElement('div'); foot.className = 'ws-foot ws-acts';
    foot.innerHTML = `<button data-w="edit">${GP.icon('settings', 16)}<span>${GP.esc(tr('Customize this workspace...'))}</span></button><button data-w="new">${GP.icon('workspace', 16)}<span>${GP.esc(tr('New workspace from this layout...'))}</span></button>`;
    foot.onclick = e => { const b = e.target.closest('[data-w]'); if (!b) return; m.remove(); GP.wsEditor.open(app, b.dataset.w === 'new' ? 'new' : 'edit'); };
    m.appendChild(foot);
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + 'px'; m.style.top = (r.bottom + 6) + 'px';
    const off = e => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', off, true); } };
    setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
  }
  /** Switch to a workspace: tabs, CAD toolbar, command line and side panels. */
  function apply(app, id, quiet) {
    const w = wsById(id);
    app.workspace = w.id; GP.settings.set('workspace', w.id);
    app.root.dataset.ws = w.id;
    if (w.tabs) app.ribbonTabId = w.tabs[1] || w.tabs[0];
    if (w.cadbar != null && app.cadBar && app.cadBar.shown !== w.cadbar) app.cadBar.toggle(w.cadbar);
    if (w.cmdline != null && app.cad && app.cad.shown !== w.cmdline) app.cad.showLine(w.cmdline);
    if (w.left === true && app.left.hidden) app.showLeft(app.leftTab || 'thumbs');
    if (w.left === false && !app.left.hidden) app.toggleLeft(app.leftTab);
    if (typeof w.left === 'string') app.showLeft(w.left);
    if (typeof w.right === 'string') app.showRight(w.right);
    if (w.right === false && !app.right.hidden) app.toggleRight(app.rightTab);
    if (w.ribbon != null && app.ribbonMode !== w.ribbon) { app.ribbonMode = w.ribbon; GP.settings.set('ribbon', w.ribbon); }
    if (w.labels != null && app.labels !== w.labels) { app.labels = w.labels; GP.settings.set('labels', w.labels); }
    if (w.theme && w.theme !== app.theme) app.applyTheme(w.theme);
    if (w.qat && app.quick) { app.quick.items = w.qat.filter(x => x === '|' || app.actions[x]); app.quick.save(); app.quick.build(); }
    if (w.cadbarItems && app.cadBar) { app.cadBar.items = w.cadbarItems.filter(x => x === '|' || app.actions[x]); app.cadBar.save(); app.cadBar.build(); }
    ensureActions(app);
    app.buildRibbon();
    app.root.querySelectorAll('.ws-switch').forEach(b => b._paint && b._paint());
    app.allViews().forEach(v => v._schedule());
    if (!quiet) GP.dialogs.toast(tr('Workspace: {name}').replace('{name}', nameOf(w)));
  }

  GP.ribbon = { ICON, iconFor, tabs, flat, build, WORKSPACES, list, wsById, nameOf, descOf, panelKey, ensureActions, switcher, apply, menu, closePop };
})();
