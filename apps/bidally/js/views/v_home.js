/* Home: what needs attention today - bids due, the bid calendar, AI suggestions, vendor compliance
 * alerts, the pipeline and win/loss insights. */
(function () {
  'use strict';
  const BD = window.BD, UI = BD.ui, esc = BD.esc, ic = (n, s) => UI.icon(n, s);

  BD.route('home', (main) => {
    const bids = BD.db.all('bids', b => !b.archived);
    const open = bids.filter(b => BD.ref.OPEN.includes(b.status));
    const value = b => { const e = BD.ai.currentEstimate(b.id); return e ? BD.calc.estimate(e).total : BD.num(b.valueEst); };
    const pipe = BD.sum(open, value);
    const weighted = BD.sum(open, b => value(b) * (BD.num(b.probability) || 30) / 100);
    const thisWeek = open.filter(b => { const n = BD.daysUntil(b.dates && b.dates.bidDue); return n != null && n >= 0 && n <= 7; });
    const yearAgo = new Date(Date.now() - 365 * 86400000).toISOString();
    const decided = bids.filter(b => (b.status === 'won' || b.status === 'lost') && (b.dates.decided || b.updatedAt) >= yearAgo);
    const won = decided.filter(b => b.status === 'won');
    const winRate = decided.length ? won.length / decided.length * 100 : null;
    const company = BD.settings.get('company', {});
    const hr = new Date().getHours();
    main.innerHTML = `<div class="page home">
      <div class="page-head"><div><h1>Good ${hr < 12 ? 'morning' : hr < 18 ? 'afternoon' : 'evening'}${BD.user() ? ', ' + esc(BD.user().split(' ')[0]) : ''}</h1><p class="muted">${esc(company.name || '')} · ${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p></div>
        <span class="sp"></span><button class="btn" data-act="import">${ic('upload', 16)} New bid from files</button><button class="btn primary" data-act="new">${ic('plus', 16)} New bid</button></div>
      <div class="kpis">
        <div class="kpi"><small>Open bids</small><b>${open.length}</b><span>${BD.fmt.k(pipe)} pipeline</span></div>
        <div class="kpi"><small>Weighted pipeline</small><b>${BD.fmt.k(weighted)}</b><span>by win probability</span></div>
        <div class="kpi ${thisWeek.length ? 'hot' : ''}"><small>Due in 7 days</small><b>${thisWeek.length}</b><span>${thisWeek.length ? esc(thisWeek.map(b => b.name).slice(0, 2).join(', ')) : 'nothing due'}</span></div>
        <div class="kpi"><small>Win rate (12 months)</small><b>${winRate == null ? '—' : BD.fmt.pct(winRate, 0)}</b><span>${won.length} won of ${decided.length} decided · ${BD.fmt.k(BD.sum(won, b => BD.num(b.result && b.result.final) || value(b)))}</span></div>
      </div>
      <div class="cols">
        <div class="col-main">
          <section class="card"><div class="card-head"><h3>${ic('clock', 18)} Due soon</h3><a href="#/bids">All bids ›</a></div><div class="due-list"></div></section>
          <section class="card"><div class="card-head"><h3>${ic('calendar', 18)} Bid calendar</h3><div class="cal-nav"><button class="icon-btn" data-act="prev">${ic('back', 16)}</button><b class="cal-title"></b><button class="icon-btn" data-act="next">${ic('chevron', 16)}</button></div></div><div class="cal"></div></section>
          <section class="card"><div class="card-head"><h3>${ic('chart', 18)} Insights</h3></div><div class="insights"></div></section>
        </div>
        <div class="col-side">
          <section class="card"><div class="card-head"><h3>${ic('ai', 18)} AI suggestions</h3></div><div class="sugg-list"></div></section>
          <section class="card"><div class="card-head"><h3>${ic('shield', 18)} Vendor compliance</h3><a href="#/vendors">Vendors ›</a></div><div class="comp-list"></div></section>
          <section class="card"><div class="card-head"><h3>${ic('list', 18)} Recent activity</h3></div><div class="act-list"></div></section>
        </div>
      </div></div>`;
    UI.acts(main, { new: () => BD.views.newBid(), import: () => BD.views.newBid({ files: true }), prev: () => { calMonth.setMonth(calMonth.getMonth() - 1); cal(); }, next: () => { calMonth.setMonth(calMonth.getMonth() + 1); cal(); } });

    // due soon
    const soon = open.filter(b => b.dates && b.dates.bidDue).sort((a, b) => BD.cmp(a.dates.bidDue, b.dates.bidDue)).slice(0, 8);
    const noDate = open.filter(b => !b.dates || !b.dates.bidDue);
    main.querySelector('.due-list').innerHTML = soon.length || noDate.length ? soon.concat(noDate.slice(0, 3)).map(b => {
      const n = BD.daysUntil(b.dates && b.dates.bidDue), st = BD.views.stepsDone(b);
      return `<a class="due-row" href="#/bid/${b.id}/overview"><span class="due-d ${n != null && n <= 2 ? 'hot' : ''}"><b>${n == null ? '?' : n < 0 ? '!' : n}</b><small>${n == null ? 'no date' : n < 0 ? 'late' : n === 1 ? 'day' : 'days'}</small></span>
        <span class="due-t"><b>${esc(b.name)}</b><small>${esc((b.client && b.client.company) || '')} · ${esc(b.dates && b.dates.bidDue ? BD.fmt.dateTime(b.dates.bidDue) : 'Set a due date')}</small></span>
        <span class="prog" title="${st.done} of ${st.total} steps"><i style="width:${Math.round(st.done / st.total * 100)}%"></i></span>${UI.pill(BD.ref.status(b.status).label, BD.ref.status(b.status).tone)}</a>`;
    }).join('') : UI.empty('bids', 'No open bids', 'Start one with New bid, or drop the invitation and drawings on "New bid from files".');

    // calendar
    const calMonth = new Date(); calMonth.setDate(1);
    const events = [];
    for (const b of bids) {
      const d = b.dates || {};
      if (d.bidDue) events.push({ d: d.bidDue.slice(0, 10), t: b.name, k: 'due', h: `#/bid/${b.id}/overview` });
      if (d.jobWalk) events.push({ d: d.jobWalk.slice(0, 10), t: 'Walk: ' + b.name, k: 'walk', h: `#/bid/${b.id}/overview` });
      if (d.rfiDue) events.push({ d: d.rfiDue.slice(0, 10), t: 'RFIs: ' + b.name, k: 'rfi', h: `#/bid/${b.id}/overview` });
    }
    const cal = () => {
      const y = calMonth.getFullYear(), m = calMonth.getMonth();
      main.querySelector('.cal-title').textContent = calMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      const first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate(), today = BD.todayIso();
      let html = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => `<div class="cal-h">${d}</div>`).join('');
      for (let i = 0; i < first; i++) html += '<div class="cal-d off"></div>';
      for (let d = 1; d <= days; d++) {
        const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const ev = events.filter(e => e.d === iso);
        html += `<div class="cal-d ${iso === today ? 'today' : ''}"><span>${d}</span>${ev.slice(0, 3).map(e => `<a class="ev ${e.k}" href="${e.h}" title="${esc(e.t)}">${esc(e.t)}</a>`).join('')}${ev.length > 3 ? `<small>+${ev.length - 3}</small>` : ''}</div>`;
      }
      main.querySelector('.cal').innerHTML = html + `<div class="cal-legend"><span class="ev due">Bid due</span><span class="ev walk">Job walk</span><span class="ev rfi">RFI deadline</span></div>`;
    };
    cal();

    // insights: win rate by sector and reasons lost
    const ins = main.querySelector('.insights');
    if (!decided.length) ins.innerHTML = '<p class="muted small">Mark bids Won or Lost to see your win rate by sector, client and the reasons you lose.</p>';
    else {
      const by = BD.groupBy(decided, b => b.sector || 'Other');
      const bars = Object.entries(by).map(([k, l]) => { const w = l.filter(b => b.status === 'won').length; return `<div class="bar-row"><span>${esc(k)}</span><span class="bar"><i style="width:${Math.round(w / l.length * 100)}%"></i></span><b>${w}/${l.length}</b></div>`; }).join('');
      const reasons = BD.groupBy(decided.filter(b => b.status === 'lost' && b.result && b.result.reason), b => b.result.reason);
      ins.innerHTML = `<div class="ins-grid"><div><h5>Win rate by sector</h5>${bars}</div><div><h5>Why bids were lost</h5>${Object.keys(reasons).length ? Object.entries(reasons).sort((a, b) => b[1].length - a[1].length).map(([k, l]) => `<div class="bar-row"><span>${esc(k)}</span><span class="bar red"><i style="width:${Math.round(l.length / decided.length * 100)}%"></i></span><b>${l.length}</b></div>`).join('') : '<p class="muted small">No reasons recorded.</p>'}</div></div>`;
    }

    // suggestions
    const paintSugg = () => {
      const s = BD.db.all('jobs', j => j.kind === 'suggestion' && j.status === 'open').sort((a, b) => BD.cmp(b.at, a.at)).slice(0, 6);
      const el = main.querySelector('.sugg-list'); if (!el) return;
      el.innerHTML = s.length ? s.map(BD.app.suggestionCard).join('') : `<p class="muted small">Drop documents into a bid: dates, spec sections, risks and revised sheets found in them show up here.</p>`;
      BD.app.wireSuggestions(el, paintSugg);
    };
    paintSugg();

    // compliance alerts
    const alerts = [];
    for (const d of BD.db.all('compliance')) {
      const st = BD.calc.docStatus(d); if (st !== 'expired' && st !== 'expiring') continue;
      const v = BD.db.get('vendors', d.vendorId); if (!v) continue;
      alerts.push({ v, d, st });
    }
    alerts.sort((a, b) => BD.cmp(a.d.expires, b.d.expires));
    main.querySelector('.comp-list').innerHTML = alerts.length ? alerts.slice(0, 8).map(a => `<a class="mini-row" href="#/vendor/${a.v.id}"><span>${ic('warn', 16)}</span><span><b>${esc(a.v.company)}</b><small>${esc(BD.ref.compType(a.d.type).label)} ${a.st === 'expired' ? 'expired' : 'expires'} ${esc(BD.fmt.date(a.d.expires))}</small></span>${UI.pill(a.st === 'expired' ? 'Expired' : 'Expiring', a.st === 'expired' ? 'red' : 'amber')}</a>`).join('')
      : '<p class="muted small">No certificates expired or expiring in the next 30 days.</p>';

    // activity
    const acts = BD.db.all('activity').sort((a, b) => BD.cmp(b.at, a.at)).slice(0, 10);
    main.querySelector('.act-list').innerHTML = acts.length ? acts.map(a => { const b = BD.db.get('bids', a.bidId); return `<a class="mini-row" href="${b ? `#/bid/${b.id}/overview` : '#/home'}"><span class="act-k ${esc(a.kind)}"></span><span><b>${esc(a.text)}</b><small>${esc(b ? b.name : '')} · ${esc(a.who || '')} · ${esc(BD.fmt.ago(a.at))}</small></span></a>`; }).join('') : '<p class="muted small">Nothing yet.</p>';

    const off = BD.on('data', s => { if (s === 'jobs') paintSugg(); });
    return () => off();
  });
})();
