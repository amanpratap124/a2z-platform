/* AI in Guava PDF.
 *  - The AI assistant (right panel, AI tab): ask about the open drawings in plain words; it reads
 *    the pages, looks at them, measures rooms and adds markups (an AI review clouds the issues it
 *    finds). Works with Claude, ChatGPT, Gemini, or any OpenAI-compatible service (including ones
 *    running on this computer, such as Ollama or LM Studio). Uses your own API key.
 *  - Connect AI apps (MCP): lets Claude Desktop, Claude Code, ChatGPT, Gemini, Copilot, Cursor,
 *    AnythingLLM and other MCP apps use Guava PDF's tools (desktop app only). */
(function () {
  'use strict';
  const GP = window.GP, tr = GP.tr;
  const AI = GP.ai = {};
  const S = () => GP.settings;

  AI.PROVIDERS = {
    anthropic: { label: 'Claude (Anthropic)', model: 'claude-sonnet-5-5', url: 'https://api.anthropic.com/v1/messages', keyHint: 'sk-ant-...' },
    openai: { label: 'ChatGPT (OpenAI)', model: 'gpt-5', url: 'https://api.openai.com/v1', keyHint: 'sk-...' },
    gemini: { label: 'Gemini (Google)', model: 'gemini-2.5-flash', url: 'https://generativelanguage.googleapis.com/v1beta/openai', keyHint: 'AIza...' },
    custom: { label: tr('Other (OpenAI-compatible: Ollama, LM Studio, AnythingLLM, Azure...)'), model: '', url: 'http://localhost:11434/v1', keyHint: tr('(may be empty for local servers)') },
  };
  AI.config = () => {
    const prov = S().get('ai_provider', 'anthropic'), P = AI.PROVIDERS[prov] || AI.PROVIDERS.anthropic;
    return { provider: prov, key: S().get('ai_key_' + prov, ''), model: S().get('ai_model_' + prov, '') || P.model, url: S().get('ai_url_' + prov, '') || P.url };
  };

  // ---- talking to the AI service ---------------------------------------------------------------
  async function post(url, headers, body, signal) {
    if (GP.host && GP.host.aiFetch) {                       // desktop app: from the app itself (no browser limits)
      const r = await GP.host.aiFetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
      if (signal && signal.aborted) throw new DOMException('stopped', 'AbortError');
      return { status: r.status, json: (() => { try { return JSON.parse(r.text); } catch (e) { return { error: { message: r.text.slice(0, 300) } }; } })() };
    }
    const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
    let json; try { json = await r.json(); } catch (e) { json = { error: { message: r.statusText } }; }
    return { status: r.status, json };
  }
  const errText = (st, j) => (j && (j.error && (j.error.message || j.error)) || j && j.message || 'HTTP ' + st) + (st === 401 || st === 403 ? '  ' + tr('(check the API key in AI settings)') : '');

  /** OpenAI-style tool definitions (simple types only: some services refuse type lists). */
  function oaTools() {
    const fix = sc => { if (!sc || typeof sc !== 'object') return sc; const o = Array.isArray(sc) ? sc.map(fix) : {}; if (!Array.isArray(sc)) for (const [k, v] of Object.entries(sc)) o[k] = k === 'type' && Array.isArray(v) ? 'string' : fix(v); return o; };
    return GP.aiTools.list.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: fix(t.input_schema) } }));
  }
  /** One turn of the conversation with the service: {text, calls:[{id,name,args}]}. hist is
   *  provider-neutral: {role:'user',text} {role:'assistant',text,calls} {role:'tool',id,name,text,image}. */
  async function ask(cfg, system, hist, signal, opts = {}) {
    const useTools = opts.tools !== false;
    if (cfg.provider === 'anthropic') {
      const msgs = [];
      for (const h of hist) {
        if (h.role === 'user') msgs.push({ role: 'user', content: h.text });
        else if (h.role === 'assistant') { const c = []; if (h.text) c.push({ type: 'text', text: h.text }); (h.calls || []).forEach(k => c.push({ type: 'tool_use', id: k.id, name: k.name, input: k.args || {} })); msgs.push({ role: 'assistant', content: c }); }
        else if (h.role === 'tool') {
          const block = { type: 'tool_result', tool_use_id: h.id, content: h.image ? [{ type: 'image', source: { type: 'base64', media_type: h.image.mime, data: h.image.data } }, { type: 'text', text: h.text }] : h.text };
          if (h.error) block.is_error = true;
          const last = msgs[msgs.length - 1];
          if (last && last.role === 'user' && Array.isArray(last.content) && last.content[0] && last.content[0].type === 'tool_result') last.content.push(block); else msgs.push({ role: 'user', content: [block] });
        }
      }
      const r = await post(cfg.url, { 'content-type': 'application/json', 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        Object.assign({ model: cfg.model, max_tokens: opts.max_tokens || 4096, system, messages: msgs }, useTools ? { tools: GP.aiTools.list.map(t => ({ name: t.name, description: t.description, input_schema: t.input_schema })) } : {}), signal);
      if (r.status !== 200) throw new Error(errText(r.status, r.json));
      const c = r.json.content || [];
      return { text: c.filter(b => b.type === 'text').map(b => b.text).join('\n'), calls: c.filter(b => b.type === 'tool_use').map(b => ({ id: b.id, name: b.name, args: b.input })) };
    }
    // OpenAI and compatible services
    const msgs = [{ role: 'system', content: system }];
    for (const h of hist) {
      if (h.role === 'user') msgs.push({ role: 'user', content: h.text });
      else if (h.role === 'assistant') { const m = { role: 'assistant', content: h.text || null }; if (h.calls && h.calls.length) m.tool_calls = h.calls.map(k => ({ id: k.id, type: 'function', function: { name: k.name, arguments: JSON.stringify(k.args || {}) } })); msgs.push(m); }
      else if (h.role === 'tool') {
        msgs.push({ role: 'tool', tool_call_id: h.id, content: h.text + (h.image ? '\n' + tr('(the picture follows)') : '') });
      }
    }
    // pictures can't go in a tool answer here: add them as a user message after the answers
    const pics = []; for (let k = hist.length - 1; k >= 0 && hist[k].role === 'tool'; k--) if (hist[k].image) pics.unshift(hist[k]);
    if (pics.length) msgs.push({ role: 'user', content: pics.map(h => [{ type: 'text', text: `${h.name} result:` }, { type: 'image_url', image_url: { url: `data:${h.image.mime};base64,${h.image.data}` } }]).flat() });
    const headers = { 'content-type': 'application/json' };
    if (cfg.key) headers.authorization = 'Bearer ' + cfg.key;
    const base = cfg.url.replace(/\/+$/, ''), url = /\/chat\/completions$/.test(base) ? base : base + '/chat/completions';
    const r = await post(url, headers, Object.assign({ model: cfg.model, messages: msgs }, useTools ? { tools: oaTools() } : {}), signal);
    if (r.status !== 200) throw new Error(errText(r.status, r.json));
    const m = ((r.json.choices || [])[0] || {}).message || {};
    return { text: m.content || '', calls: (m.tool_calls || []).map(k => ({ id: k.id, name: k.function.name, args: (() => { try { return JSON.parse(k.function.arguments || '{}'); } catch (e) { return {}; } })() })) };
  }
  AI.ask = ask;

  /** The jobs this person has taught the assistant, so it can pick the right one unprompted. */
  function skillLines() {
    const list = GP.skills ? GP.skills.list() : [];
    if (!list.length) return '';
    return '\nSkills this person has taught you (run_skill gives you the full instructions; follow them as written):\n'
      + list.map(s => `- ${s.id}: "${s.name}"` + (s.when ? ` - use when ${s.when}` : '') + (s.about ? ` (${s.about})` : '')).join('\n')
      + '\nWhen what is asked for matches one of these, call run_skill with its id first and follow what comes back, rather than working it out yourself. After doing a job the person may ask you to remember it: save_skill writes it down for next time.\n';
  }

  function systemPrompt() {
    const app = GP.app, d = app.doc(), v = app.view();
    const where = d ? `The active document is "${d.name}" (${d.pageCount} pages); the user is looking at page ${v.currentPage() + 1}. Its scale: ${GP.measure.describe(d.scale(v.currentPage()))}.` : 'No document is open.';
    return `You are the AI assistant inside Guava PDF, the PDF markup, measuring and takeoff app of A2Z Millwork (architectural millwork drafting and design). You help with construction and millwork drawings: reading sheets, finding information, measuring, marking up, and running the app itself.
${where}

You are not a chatbot beside the app: you are wired into it, and you can do anything the person could do from its menus. Carry the work out rather than describing how to do it. Only explain instead of acting when the person asks a question, when the choice is theirs (ask_user), or when a command is one you are not allowed to run.

What you have:
- Reading: get_page_text, get_page_image (72 dpi gives one pixel per point), search_text, list_markups, get_measurements, get_takeoff, get_state.
- Marking up: add_markup, update_markup, update_markups (many at once, by filter), delete_markups, select_markups, set_tool, measure_room, set_scale.
- Tables: add_table puts a real table on the sheet - give it source "markups", "measurements", "totals", "counts", "segments" or "sheets" and it fills itself in and stays up to date; source "custom" with head and rows for a table you write yourself. export_report saves the same thing as an Excel, CSV or Word file to send. "Make a table of the markups" means add_table unless they ask for a file.
- Counting: list_count_symbols has over a hundred construction and millwork symbols; add_markup type m_count with symbol, char and group counts things with the right symbol.
- The rest of the app: list_commands finds any command by words, run_command runs it and answers its dialogs. Hundreds of commands are there - flatten, compare, batch, print, OCR, redact, watermark, headers, split, stitch, bookmarks, sheet index, forms, stamps, layers, workspaces, Studio, every drawing and CAD tool. If something has no tool of its own, search the commands for it before saying you cannot.
- Pages and text: page_operation (rotate, delete, move, duplicate, insert, extract), find_replace_text, form_fields.

${skillLines()}
Positions are in PDF points from the top-left of the page (72 points = 1 inch of paper). When you mark up an issue, use a cloud around it (red unless asked otherwise) with a short comment as its text and subject "AI Review"; put longer notes in a callout. Never invent dimensions: read them from the drawing. Everything you do is one undo away, so act first and report after. Be brief and concrete: say what you did, not what you were about to do.`;
  }

  AI.systemPrompt = systemPrompt;

  // ---- the assistant panel ---------------------------------------------------------------------
  class Assistant {
    constructor(app) {
      this.app = app;
      this.hist = [];
      const el = this.el = document.createElement('div');
      el.className = 'ai-panel';
      el.innerHTML = `<div class="ai-head"><span class="ai-title">${GP.icon('ai', 16)} ${tr('AI assistant')}</span><span class="ai-who"></span><button class="ai-set" title="${tr('AI settings (service, key, model)')}">⚙</button></div>
        <div class="ai-quick"></div>
        <div class="ai-log"></div>
        <div class="ai-foot"><textarea class="ai-in" rows="3" placeholder="${tr('Ask about this drawing, or tell it what to mark up... (Enter sends)')}"></textarea>
        <div class="ai-btns"><button class="ai-new" title="${tr('Start a new conversation')}">${tr('New')}</button><button class="ai-keep" title="${tr('Turn what you just asked for into a skill you can use again')}">${tr('Keep as skill')}</button><button class="ai-mcp" title="${tr('Let Claude Desktop, ChatGPT and other AI apps use Guava PDF')}">${GP.icon('mcp', 14)} ${tr('Connect AI apps')}</button><span class="sp"></span><button class="ai-stop" hidden>${tr('Stop')}</button><button class="ai-send primary">${tr('Send')}</button></div></div>`;
      this.log = el.querySelector('.ai-log'); this.input = el.querySelector('.ai-in');
      this.paintSkills();
      el.querySelector('.ai-send').onclick = () => this.send(this.input.value);
      el.querySelector('.ai-stop').onclick = () => this.stop();
      el.querySelector('.ai-new').onclick = () => { this.hist = []; this.log.innerHTML = ''; this.hello(); };
      el.querySelector('.ai-keep').onclick = () => this.keepAsSkill();
      el.querySelector('.ai-set').onclick = () => AI.settings().then(() => this.who());
      el.querySelector('.ai-mcp').onclick = () => AI.connect(this.app);
      this.input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.send(this.input.value); } });
      this.who(); this.hello();
    }
    who() { const c = AI.config(); this.el.querySelector('.ai-who').textContent = (AI.PROVIDERS[c.provider] || {}).label.replace(/ \(.*/, '') + (c.model ? ' · ' + c.model : ''); }
    /** The row of skill buttons: jobs taught to the assistant, run with one click. */
    paintSkills() {
      const qe = this.el.querySelector('.ai-quick');
      if (!qe) return;
      const list = GP.skills ? GP.skills.list() : [];
      qe.innerHTML = '';
      for (const sk of list) {
        const b = document.createElement('button');
        b.className = 'ai-skill';
        b.innerHTML = GP.icon(sk.icon || 'ai', 13) + '<span>' + GP.esc(sk.name) + '</span>';
        b.title = [sk.about, sk.when ? tr('Used when {w}').replace('{w}', sk.when) : '', tr('Right-click to change it')].filter(Boolean).join('\n');
        b.onclick = () => GP.skills.run(this.app, sk.id);
        b.oncontextmenu = e => { e.preventDefault(); GP.dialogs.menu(e.clientX, e.clientY, [
          { label: tr('Run it now'), fn: () => GP.skills.run(this.app, sk.id) },
          { label: tr('Change it...'), fn: () => GP.skills.editor(this.app, GP.skills.find(sk.id)) },
          { label: tr('All skills...'), fn: () => GP.skills.manage(this.app) },
        ]); };
        qe.appendChild(b);
      }
      const add = document.createElement('button');
      add.className = 'ai-skill more';
      add.innerHTML = GP.icon('customize', 13) + '<span>' + GP.esc(list.length ? tr('Skills...') : tr('Teach it a skill...')) + '</span>';
      add.title = tr('Make, change and share the jobs you have taught the assistant');
      add.onclick = () => GP.skills.manage(this.app);
      qe.appendChild(add);
    }
    hello() {
      const c = AI.config();
      if (!c.key && c.provider !== 'custom') this.say('sys', tr('To use the assistant, open ⚙ AI settings and enter your API key for Claude, ChatGPT or Gemini (or point it to an AI service on this computer). Your key stays on this computer.'));
      else this.say('sys', tr('Ask about the open drawings, or tell it what to do. It can run any command of Guava PDF, mark up, measure, count, put tables on a sheet, work on pages and save reports - anything you could do from the menus. Ctrl+Z undoes what it does.'));
    }
    say(kind, text) {
      const d = document.createElement('div');
      d.className = 'ai-msg ' + kind;
      d.innerHTML = kind === 'bot' ? md(text) : GP.esc(text);
      this.log.appendChild(d); this.log.scrollTop = this.log.scrollHeight;
      return d;
    }
    /** Turn the last thing asked for (or the whole conversation) into a skill. */
    async keepAsSkill() {
      const last = this.lastAsk || this.input.value.trim();
      if (!last) return GP.dialogs.alert(tr('Ask the assistant to do something first, then save it as a skill.'), tr('Save as a skill'));
      const steps = last.replace(/^Skill: .*\n+/, '').replace(/\n*(Page \d+ of|The whole document|What is selected).*$/s, '').trim();
      await GP.skills.editor(this.app, Object.assign(GP.skills.blank(), {
        name: this.lastLabel ? tr('{n} (mine)').replace('{n}', this.lastLabel) : (steps.split('\n')[0] || '').slice(0, 48),
        steps: steps.replace(/\bpage (\d+)\b/i, 'page {{page}}'),
        about: tr('Saved from what I asked the assistant'),
      }));
    }
    busy(on) { this.el.querySelector('.ai-stop').hidden = !on; this.el.querySelector('.ai-send').disabled = on; this.el.classList.toggle('working', on); }
    stop() { if (this.ctl) this.ctl.abort(); this.ctl = null; this.busy(false); this.say('sys', tr('Stopped.')); }
    async send(text, opts = {}) {
      text = String(text || '').trim();
      if (!text || this.ctl) return;
      this.lastAsk = text; this.lastLabel = opts.skill || '';
      const cfg = AI.config();
      if (!cfg.key && cfg.provider !== 'custom') { await AI.settings(); this.who(); if (!AI.config().key) return; }
      this.input.value = '';
      if (opts.skill) this.say('sys skill', tr('Skill: {n}').replace('{n}', opts.skill));
      this.say('me', text);
      this.hist.push({ role: 'user', text });
      const ctl = this.ctl = new AbortController();
      this.busy(true);
      const thinking = this.say('sys thinking', tr('Thinking...'));
      try {
        for (let round = 0; round < 16; round++) {
          const r = await ask(AI.config(), systemPrompt(), this.hist, ctl.signal);
          if (ctl.signal.aborted) return;
          this.hist.push({ role: 'assistant', text: r.text, calls: r.calls });
          if (r.text) this.log.insertBefore(Object.assign(document.createElement('div'), { className: 'ai-msg bot', innerHTML: md(r.text) }), thinking);
          if (!r.calls.length) break;
          for (const k of r.calls) {
            const line = document.createElement('div'); line.className = 'ai-msg tool';
            line.textContent = '› ' + AI.describeCall(k.name, k.args);
            this.log.insertBefore(line, thinking); this.log.scrollTop = this.log.scrollHeight;
            const res = await GP.aiTools.call(k.name, k.args);
            if (!res.ok) { line.classList.add('err'); line.textContent += ' — ' + res.error; this.hist.push({ role: 'tool', id: k.id, name: k.name, text: 'Error: ' + res.error, error: true }); continue; }
            const out = res.result, image = out && out._image;
            let body = out; if (image) { body = Object.assign({}, out); delete body._image; }
            let txt = typeof body === 'string' ? body : JSON.stringify(body);
            if (txt.length > 60000) txt = txt.slice(0, 60000) + '... (cut)';
            this.hist.push({ role: 'tool', id: k.id, name: k.name, text: txt, image });
          }
          if (round === 15) this.say('sys', tr('Stopped after many steps; ask it to continue if needed.'));
        }
      } catch (e) {
        if (e.name !== 'AbortError') this.say('err', tr('The AI service answered with an error: {e}').replace('{e}', String(e.message || e)));
        // keep the conversation valid: drop an unanswered last turn
        while (this.hist.length && this.hist[this.hist.length - 1].role !== 'user' && !(this.hist[this.hist.length - 1].role === 'assistant' && !(this.hist[this.hist.length - 1].calls || []).length)) this.hist.pop();
        if (this.hist.length && this.hist[this.hist.length - 1].role === 'user') this.hist.pop();
      } finally {
        thinking.remove();
        if (this.ctl === ctl) { this.ctl = null; this.busy(false); }
      }
    }
  }
  AI.describeCall = (name, a = {}) => {
    const pg = a.page ? ' ' + tr('page {n}').replace('{n}', a.page) : '';
    return ({ get_page_text: tr('Reading the text'), get_page_image: tr('Looking at'), search_text: tr('Searching for') + ' "' + (a.query || '') + '"', list_markups: tr('Listing markups'), add_markup: tr('Adding a {t}').replace('{t}', (GP.annotations.LABELS[a.type] || a.type || '').toLowerCase()), update_markup: tr('Changing a markup'), delete_markups: tr('Deleting markups'), measure_room: tr('Measuring a room') + (a.name ? ' (' + a.name + ')' : ''), get_measurements: tr('Reading the measurements'), set_scale: tr('Setting the scale'), go_to_page: tr('Going to'), save_document: tr('Saving'), list_documents: tr('Listing documents'), get_document_info: tr('Reading the document'),
      list_commands: tr('Looking for a command') + (a.query ? ' "' + a.query + '"' : ''), run_command: tr('Running {c}').replace('{c}', (GP.app && GP.app.actions[a.command] ? GP.app.actions[a.command].label : a.command || '')),
      get_state: tr('Looking at the window'), set_tool: tr('Picking up {t}').replace('{t}', a.tool || ''), select_markups: tr('Selecting markups'), update_markups: tr('Changing markups'),
      add_table: tr('Putting a table on the sheet'), export_report: tr('Saving a report'), get_takeoff: tr('Reading the takeoff'), list_count_symbols: tr('Looking through the symbols'),
      page_operation: tr('Working on pages'), find_replace_text: tr('Finding text in the page'), form_fields: tr('Working on the form'), ask_user: tr('Asking you') }[name] || name) + pg;
  };
  function md(t) {
    // a little markdown: **bold**, `code`, lists, tables, line breaks
    const esc = GP.esc(String(t || ''));
    const lines = esc.split('\n'); let out = '', inList = false, table = [];
    const flushT = () => { if (!table.length) return; const rows = table.filter(r => !/^\s*\|?\s*:?-{2,}/.test(r)).map(r => r.replace(/^\s*\||\|\s*$/g, '').split('|').map(c => c.trim())); out += '<table>' + rows.map((r, k) => '<tr>' + r.map(c => k ? `<td>${c}</td>` : `<th>${c}</th>`).join('') + '</tr>').join('') + '</table>'; table = []; };
    for (const l of lines) {
      if (/^\s*\|.*\|\s*$/.test(l)) { if (inList) { out += '</ul>'; inList = false; } table.push(l); continue; } else flushT();
      const li = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
      if (li) { if (!inList) { out += '<ul>'; inList = true; } out += `<li>${li[1]}</li>`; continue; }
      if (inList) { out += '</ul>'; inList = false; }
      const h = l.match(/^#{1,4}\s+(.*)/);
      out += h ? `<b>${h[1]}</b><br>` : (l.trim() ? l + '<br>' : '<br>');
    }
    flushT(); if (inList) out += '</ul>';
    return out.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  }
  AI.md = md;
  /** The AI tab of the right panel. */
  AI.panel = function (app, body) {
    if (!app.assistant) app.assistant = new Assistant(app);
    if (app.assistant.el.parentNode !== body) { body.innerHTML = ''; body.appendChild(app.assistant.el); }
    app.assistant.who();
    setTimeout(() => app.assistant.input.focus(), 0);
  };

  AI.settings = async function () {
    const c = AI.config();
    const r = await GP.dialogs.form(tr('AI settings'), [
      { key: 'provider', label: tr('AI service'), type: 'select', options: Object.entries(AI.PROVIDERS).map(([k, p]) => [k, p.label]), value: c.provider, onChange: (inp, wrap) => {
        const k = inp.value, p = AI.PROVIDERS[k], set = (key, v) => { const el = wrap.querySelector(`[data-key="${key}"]`); if (el) el.value = v; };
        set('key', S().get('ai_key_' + k, '')); set('model', S().get('ai_model_' + k, '') || p.model); set('url', S().get('ai_url_' + k, '') || p.url);
        const kk = wrap.querySelector('[data-key="key"]'); if (kk) kk.placeholder = p.keyHint || '';
      } },
      { key: 'key', label: tr('API key'), type: 'password', value: c.key, placeholder: (AI.PROVIDERS[c.provider] || {}).keyHint },
      { key: 'model', label: tr('Model'), value: c.model },
      { key: 'url', label: tr('Address (for other services)'), value: c.url },
      { key: 'guard', label: tr('Keep some commands for me'), type: 'checkbox', value: S().get('ai_guard', true),
        hint: tr('The assistant can run any command of Guava PDF. With this on, a short list stays with you: closing a document, applying redactions, signing, passwords, your licence and settings, and who may connect.') },
      { type: 'html', html: `<p class="hint">${tr('Get a key from your account with the service (Anthropic Console, OpenAI Platform or Google AI Studio). The key is kept on this computer only, and drawings are sent to the service you choose only when you ask the assistant something. Local services (Ollama, LM Studio) keep everything on this computer.')}</p>` },
    ], { wide: true });
    if (!r) return false;
    S().set('ai_provider', r.provider);
    S().set('ai_key_' + r.provider, (r.key || '').trim());
    S().set('ai_model_' + r.provider, (r.model || '').trim());
    S().set('ai_url_' + r.provider, (r.url || '').trim());
    S().set('ai_guard', r.guard !== false);
    return true;
  };

  // ---- Connect AI apps (MCP) ---------------------------------------------------------------------
  const token = () => { let t = S().get('mcp_token', ''); if (!t) { const a = new Uint8Array(20); crypto.getRandomValues(a); t = [...a].map(x => x.toString(16).padStart(2, '0')).join(''); S().set('mcp_token', t); } return t; };
  AI.token = token;
  /** Start the MCP server if it's turned on (desktop app). */
  AI.startMcp = async function () {
    if (!(GP.host && GP.host.mcpStart)) return { ok: false, error: 'desktop only' };
    if (!S().get('mcp_enabled', false)) { await GP.host.mcpStop(); return { ok: true, running: false }; }
    return GP.host.mcpStart({ port: S().get('mcp_port', 37217), token: token(), tools: GP.aiTools.mcpList() });
  };
  AI.connect = async function (app) {
    const desktop = !!(GP.host && GP.host.mcpStart);
    const info = desktop ? await GP.host.mcpInfo() : null;
    const port = S().get('mcp_port', 37217), tk = token(), url = `http://127.0.0.1:${port}/mcp`;
    const q = s => JSON.stringify(s);
    const exe = info ? info.exe : 'C:\\\\Program Files\\\\GuavaPDF\\\\Guava PDF.exe', bridge = info ? info.bridge : '...\\\\resources\\\\app\\\\electron\\\\guava-mcp.cjs', toolsFile = info ? info.toolsFile : '';
    const stdio = { mcpServers: { 'guava-pdf': { command: exe, args: [bridge, '--port', String(port), '--token', tk].concat(toolsFile ? ['--tools', toolsFile] : []), env: { ELECTRON_RUN_AS_NODE: '1' } } } };
    const blocks = [
      ['Claude Desktop', tr('Settings > Developer > Edit Config: add this to claude_desktop_config.json, then restart Claude. Keep Guava PDF open while you use it.'), JSON.stringify(stdio, null, 2)],
      ['Claude Code', tr('Run this once in a terminal:'), `claude mcp add --transport http guava-pdf ${url} --header "Authorization: Bearer ${tk}"`],
      ['VS Code (Copilot), Cursor, Windsurf', tr('Add to the mcp.json of your editor:'), JSON.stringify({ servers: { 'guava-pdf': { type: 'http', url, headers: { Authorization: 'Bearer ' + tk } } } }, null, 2)],
      ['Gemini CLI', tr('Add to ~/.gemini/settings.json:'), JSON.stringify({ mcpServers: { 'guava-pdf': { httpUrl: url, headers: { Authorization: 'Bearer ' + tk } } } }, null, 2)],
      ['AnythingLLM, LM Studio, other apps', tr('Apps that start MCP servers as a program use the same entry as Claude Desktop; apps that connect to an address use:'), `${url}\nAuthorization: Bearer ${tk}`],
      ['ChatGPT', tr('ChatGPT connects from OpenAI\'s servers, so it can\'t reach an address on this computer. To use it, make the address above reachable over HTTPS with a tunnel your IT team approves (for example Cloudflare Tunnel), then add it in ChatGPT > Settings > Connectors (developer mode), with the same Authorization header. Or use the built-in assistant with an OpenAI key.'), ''],
    ];
    const body = document.createElement('div');
    body.className = 'mcp-connect';
    body.innerHTML = desktop ? `
      <p>${tr('Guava PDF can let AI apps on this computer read your open drawings, measure, and add markups, through MCP (Model Context Protocol). Only apps given the key below can connect, and only from this computer.')}</p>
      <label class="mcp-on"><input type="checkbox" data-k="on" ${S().get('mcp_enabled', false) ? 'checked' : ''}> <b>${tr('Allow AI apps to connect')}</b></label>
      <div class="mcp-row">${tr('Port')} <input data-k="port" type="number" value="${port}" min="1024" max="65535" style="width:90px"> <span class="mcp-status"></span> <button data-k="newkey">${tr('New key')}</button></div>
      ${blocks.map(([t, h, c]) => `<div class="mcp-block"><div class="mcp-t">${GP.esc(t)}</div><div class="hint">${GP.esc(h)}</div>${c ? `<pre>${GP.esc(c)}</pre><button class="mcp-copy">${tr('Copy')}</button>` : ''}</div>`).join('')}
      <p class="hint">${tr('Tools the AI apps get: ')}${GP.aiTools.list.map(t => t.name).join(', ')}.</p>`
      : `<p>${tr('Connecting other AI apps (MCP) needs the Guava PDF desktop app. In the browser, use the built-in AI assistant.')}</p><p class="hint">${tr('Tools the AI apps get: ')}${GP.aiTools.list.map(t => t.name).join(', ')}.</p>`;
    const status = async () => {
      const el = body.querySelector('.mcp-status'); if (!el) return;
      const i = await GP.host.mcpInfo();
      el.textContent = i.running ? tr('Running on port {p}').replace('{p}', i.port) : (i.error ? tr('Not running: {e}').replace('{e}', i.error) : tr('Off'));
      el.className = 'mcp-status ' + (i.running ? 'ok' : 'off');
    };
    body.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.classList.contains('mcp-copy')) { const t = b.previousElementSibling.textContent; try { await navigator.clipboard.writeText(t); GP.dialogs.toast(tr('Copied')); } catch (err) { GP.dialogs.toast(tr('Select the text and copy it')); } }
      if (b.dataset.k === 'newkey') { S().set('mcp_token', ''); token(); await AI.startMcp(); GP.dialogs.toast(tr('New key made: update the AI apps')); body.closest('.modal-back') && body.closest('.modal-back').querySelector('.x').click(); AI.connect(app); }
    });
    body.addEventListener('change', async e => {
      const k = e.target.dataset.k;
      if (k === 'on') { S().set('mcp_enabled', e.target.checked); await AI.startMcp(); status(); }
      if (k === 'port') { const v = Math.round(+e.target.value); if (v >= 1024 && v <= 65535) { S().set('mcp_port', v); await AI.startMcp(); status(); } }
    });
    if (desktop) setTimeout(status, 0);
    await GP.dialogs.modal(tr('Connect AI apps (MCP)'), body, [{ label: tr('Close'), value: true, primary: true }], { wide: true });
  };
})();
