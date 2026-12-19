/* Marketplace Radar — web app. Talks to the helper userscript via window.postMessage. */
(function () {
  'use strict';
  const GRID = window.FRS_GRID;
  const TPL = window.FRS_TEMPLATES;
  const CC_LANG = window.FRS_CC_LANG;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CENTERS = Object.fromEntries(GRID.centers.map((c) => [c.name, c]));

  // ------------------------------------------------------------------ storage
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('frs:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('frs:' + k, JSON.stringify(v)); } catch (e) { toast('Storage full — clear old results'); } },
  };
  const DEFAULTS = {
    q: '', countries: Object.keys(GRID.names), mode: 'fast', strict: true, exclude: '', minEur: '', maxEur: '', days: '0',
    newest: false, deep: '0', hideSold: true, onlyNew: false, sort: 'eur', showCircles: false, showGone: false,
    useFB: true, useOthers: true, onlyCountries: true, source: 'all', vinted: 'SI',
    home: { name: 'Bovec, Slovenia', lat: 46.338, lng: 13.552 }, shipTo: 'Slovenia', sigName: '', templates: {},
  };
  const S = Object.assign({}, DEFAULTS, LS.get('settings', {}));
  S.countries = (S.countries || []).filter((cc) => GRID.names[cc]); // drops the UK and any unknown code
  if (S.vinted === 'GB') S.vinted = 'SI';
  let results = LS.get('results', {});      // id -> listing
  let saved = LS.get('saved', {});          // id -> listing
  let hidden = new Set(LS.get('hidden', []));
  let watches = LS.get('watches', []);
  let seenEver = new Set(LS.get('seen', [])); // ids seen in earlier searches (for "new")
  let geo = LS.get('geo', {});              // geocode cache
  let rates = LS.get('rates', null);
  let view = LS.get('view', null);          // original query strings of the search being shown
  let history = LS.get('history', []);      // [{queries, t}]
  const saveSettings = () => LS.set('settings', S);
  const saveResults = () => LS.set('results', results);

  // ------------------------------------------------------------------ helpers
  function toast(msg, ms = 3200) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), ms); }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
  // Query syntax: +word must be in the title, -word must not be, "two words" is an exact phrase.
  // Without any +, all plain words are required (when "Title must contain all words" is on).
  function parseQuery(q) {
    const must = [], not = [], opt = [];
    String(q || '').replace(/([+-]?)(?:"([^"]+)"|(\S+))/g, (m, sign, phrase, word) => {
      const term = (phrase || word || '').trim(); if (!term || term === '+' || term === '-') return m;
      (sign === '+' ? must : sign === '-' ? not : opt).push({ term, phrase: !!phrase });
      return m;
    });
    // what we send to the sites: every positive term (phrases in quotes are sent as plain words)
    const searchText = must.concat(opt).map((t) => t.term).join(' ');
    return { must, not, opt, searchText, hasPlus: must.length > 0 };
  }
  function termIn(n, c, t) { const tn = norm(t.term); if (!tn) return true; return t.phrase ? n.includes(tn) : (n.includes(tn) || c.includes(tn.replace(/ /g, ''))); }
  function titleMatches(title, q, strict = S.strict) {
    const p = parseQuery(q);
    const n = norm(title); const c = n.replace(/ /g, '');
    if (p.not.some((t) => termIn(n, c, t))) return false;
    if (!p.must.every((t) => termIn(n, c, t))) return false;
    if (strict && !p.hasPlus && p.opt.length) {
      const whole = norm(p.opt.map((t) => t.term).join(' ')).replace(/ /g, '');
      if (whole && c.includes(whole)) return true;
      return p.opt.every((t) => termIn(n, c, t));
    }
    return true;
  }
  function excluded(title, ex) {
    const words = norm(ex).split(' ').filter(Boolean); if (!words.length) return false;
    const n = ' ' + norm(title) + ' ';
    return words.some((w) => n.includes(' ' + w) || n.includes(w + ' '));
  }
  function haversine(a, b) {
    const R = 6371, r = Math.PI / 180;
    const dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const CC_CUR = { GB: 'GBP', CH: 'CHF', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', BG: 'BGN', SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK', RS: 'RSD', AL: 'ALL', MK: 'MKD', BA: 'BAM', MD: 'MDL' };
  const curOf = (cc) => CC_CUR[cc] || 'EUR';
  const FALLBACK_RATES = { EUR: 1, USD: 1.08, GBP: 0.85, CHF: 0.94, PLN: 4.3, CZK: 25, HUF: 395, RON: 5.0, BGN: 1.956, SEK: 11.2, NOK: 11.6, DKK: 7.46, ISK: 150, RSD: 117, ALL: 100, MKD: 61.5, BAM: 1.956, MDL: 19.5, UAH: 45, TRY: 37 };
  function rate(c) { return (rates && rates.r && rates.r[c]) || FALLBACK_RATES[c] || null; }
  async function loadRates() {
    if (rates && Date.now() - rates.t < 86400e3) return;
    try {
      const r = await fetch('https://api.frankfurter.app/latest?from=EUR');
      const j = await r.json();
      rates = { t: Date.now(), r: Object.assign({ EUR: 1 }, j.rates) };
      LS.set('rates', rates);
    } catch (e) { /* fallback rates */ }
  }
  function parseMoney(text, amount, cc) {
    const t = String(text || '');
    if (/^(free|gratis|kostenlos|gratuit|zdarma|brezplačno|ilmainen)/i.test(t.trim())) return { cur: 'EUR', amt: 0 };
    let cur = null;
    const code = t.match(/[A-Z]{3}/); if (code) cur = code[0];
    else if (t.includes('€')) cur = 'EUR'; else if (t.includes('£')) cur = 'GBP'; else if (t.includes('$')) cur = 'USD';
    else if (/zł/i.test(t)) cur = 'PLN'; else if (/Kč/.test(t)) cur = 'CZK'; else if (/Ft/.test(t)) cur = 'HUF';
    else if (/lei/i.test(t)) cur = 'RON'; else if (/лв/.test(t)) cur = 'BGN'; else if (/kr/i.test(t)) cur = ({ SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK' })[cc] || 'SEK';
    let amt = amount;
    if (amt == null || isNaN(amt)) {
      const m = t.replace(/\s/g, '').match(/\d[\d.,]*/);
      if (m) {
        let s = m[0];
        if (/,\d{2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
        amt = parseFloat(s);
      }
    }
    return { cur: cur || curOf(cc), amt: amt == null || isNaN(amt) ? null : amt };
  }
  function toEur(cur, amt) { if (amt == null) return null; const r = rate(cur); return r ? amt / r : null; }
  const flag = (cc) => cc ? String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '🏳️';
  function ago(ts) { if (!ts) return ''; const d = (Date.now() / 1000 - ts) / 86400; if (d < 1) return Math.max(1, Math.round(d * 24)) + ' h ago'; if (d < 60) return Math.round(d) + ' d ago'; return Math.round(d / 30) + ' mo ago'; }
  function b64url(str) { const b = new TextEncoder().encode(str); let s = ''; b.forEach((x) => { s += String.fromCharCode(x); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  const fbItemUrl = (id) => 'https://www.facebook.com/marketplace/item/' + id + '/';

  // ------------------------------------------------------------------ helper bridge
  let helper = null;
  let SITES = {}; // filled by the helper: key -> {name, cc}
  const pendingStart = [];
  window.addEventListener('message', (ev) => {
    const d = ev.data; if (!d || !d.frs || d.from !== 'helper') return;
    if (d.type === 'bridge') { helper = d.version; if (d.sites) { SITES = d.sites; renderSourceFilter(); } updateHelperNote(); }
    if (d.type === 'scraped') onScraped(d);
    if (d.type === 'resume' && !job && (LS.get('activeJob', null) || {}).id === d.id) { const saved = LS.get('activeJob', null); job = { id: d.id, steps: new Array(d.total).fill({}), deep: 0, startedAt: Date.now(), queries: saved && saved.id === d.id ? saved.queries : [], watch: saved && saved.id === d.id ? saved.watch : null, fbDone: false, fbCount: 0, siteTotal: 0, siteDone: 0, siteErrors: [], seen: new Set(), okSources: new Set(), qmap: (saved && saved.qmap) || {} }; lastProgressAt = Date.now(); updateProgress('resuming…'); }
    if (d.type === 'progress') onProgress(d);
  });
  function hello() { window.postMessage({ frs: true, from: 'app', type: 'hello' }, '*'); }
  function updateHelperNote() {
    const n = $('#helperNote');
    if (helper) {
      $('#helperStatus').textContent = 'Helper installed (v' + helper + ').';
      if (helper < '1.1.0') { n.innerHTML = 'A newer helper is available. <a href="marketplace-radar.user.js">Update helper</a>, then reload this page.'; n.classList.remove('hidden'); }
      else n.classList.add('hidden');
      return;
    }
    $('#helperStatus').textContent = 'Helper not detected in this browser.';
    n.innerHTML = `<b>One-time setup:</b> install the free helper so Radar can search Facebook with your own login.
      <a href="marketplace-radar.user.js">Install helper</a> —
      Safari: get the free <a href="https://apps.apple.com/app/userscripts/id1463298887" target="_blank" rel="noopener">Userscripts</a> app first ·
      Chrome/Edge/Firefox: <a href="https://www.tampermonkey.net/" target="_blank" rel="noopener">Tampermonkey</a> or <a href="https://violentmonkey.github.io/" target="_blank" rel="noopener">Violentmonkey</a>.
      Then reload this page. <a href="#" id="tryDemo">Or try it with demo data</a>.`;
    n.classList.remove('hidden');
    const t = $('#tryDemo'); if (t) t.onclick = (e) => { e.preventDefault(); loadDemo(); };
  }

  // ------------------------------------------------------------------ search planning
  const coverCache = {};
  function centersFor(countries, mode) {
    const key = mode + ':' + countries.slice().sort().join(',');
    if (coverCache[key]) return coverCache[key];
    const set = new Set();
    if (mode === 'thorough') {
      GRID.centers.forEach((c) => { if (countries.includes(c.cc)) set.add(c.name); });
      countries.forEach((cc) => (GRID.countries[cc] || []).forEach((n) => set.add(n)));
    } else {
      // greedy set cover of the selected countries' sample towns (500 km radius, 480 used for margin)
      let need = countries.flatMap((cc) => (GRID.points[cc] || []).map((p) => ({ lat: p[0], lng: p[1], cc })));
      need = need.filter((p) => GRID.centers.some((c) => haversine(p, c) <= 480));
      const own = GRID.centers.filter((c) => countries.includes(c.cc));
      for (const pool of [own, GRID.centers]) {
        // foreign centers only for countries that have no search center of their own (e.g. Luxembourg, Bosnia)
        if (pool !== own) need = need.filter((p) => !own.some((c) => c.cc === p.cc));
        while (need.length) {
        let best = null, bestScore = -1;
        for (const c of pool) {
          const n = need.filter((p) => haversine(p, c) <= 480).length;
          const score = n + (countries.includes(c.cc) ? 0.6 : 0);
          if (n && score > bestScore) { best = c; bestScore = score; }
        }
        if (!best) break;
        set.add(best.name); need = need.filter((p) => haversine(p, best) > 480);
      }
      }
    }
    return (coverCache[key] = [...set].map((n) => CENTERS[n]));
  }
  function planSteps(queries, countries, mode, opts) {
    const centers = centersFor(countries, mode);
    const steps = [];
    for (const q of queries) for (const c of centers) {
      const cur = curOf(c.cc);
      const r = rate(cur) || 1;
      steps.push({ q, name: c.name, cc: c.cc, loc: c.loc, lat: c.lat, lng: c.lng, radius: 500,
        sortBy: opts.newest ? 'creation_time_descend' : null, days: +opts.days || null,
        minPrice: opts.minEur ? Math.floor(opts.minEur * r) : null, maxPrice: opts.maxEur ? Math.ceil(opts.maxEur * r) : null,
        watch: opts.watch || null });
    }
    return steps;
  }
  function parseQueries(s) { return String(s || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean); }

  function countryPoint(cc) { const p = (GRID.points[cc] || [])[0]; return p ? { lat: p[0], lng: p[1] } : null; }
  function sitesFor(countries) {
    const keys = Object.keys(SITES);
    const plain = keys.filter((k) => !k.startsWith('vinted') && (SITES[k].cc ? countries.includes(SITES[k].cc) : countries.includes('DE')));
    // Vinted: one catalog = everything a buyer in that country can order (its whole shipping group)
    const v = S.vinted && SITES['vinted' + S.vinted] ? ['vinted' + S.vinted] : [];
    return plain.concat(v);
  }
  let job = null; // {id, steps, startedAt, watch, fbDone, siteTotal, siteDone}
  let lastProgressAt = 0;
  function startSearch(queries, extra = {}) {
    if (!queries.length) { toast('Type what you are looking for'); $('#q').focus(); return; }
    if (!S.countries.length) { toast('Pick at least one country'); return; }
    if (!helper) { updateHelperNote(); toast('Install the helper first (see the yellow box)'); return; }
    if (job) { toast('A search is already running'); return; }
    if (!S.useFB && !S.useOthers) { toast('Turn on at least one source'); return; }
    const qmap = {}; queries.forEach((q) => { qmap[parseQuery(q).searchText || q] = q; });
    const sendQs = Object.keys(qmap);
    let steps = S.useFB ? (extra.steps || planSteps(sendQs, S.countries, S.mode, S)) : [];
    steps = steps.map((s) => Object.assign({}, s, { q: parseQuery(s.q).searchText || s.q }));
    steps.forEach((s) => { if (!qmap[s.q]) qmap[s.q] = s.q; });
    const id = 'j' + Date.now().toString(36);
    const tasks = S.useOthers ? sendQs.flatMap((q) => sitesFor(extra.countries || S.countries).map((site) => ({ site, q }))) : [];
    setView(queries);
    job = { id, steps, deep: +S.deep || 0, startedAt: Date.now(), queries, qmap, watch: extra.watch || null, fbDone: !steps.length, fbCount: 0, siteTotal: tasks.length, siteDone: 0, siteErrors: [], seen: new Set(), okSources: new Set(steps.length ? [] : []) };
    lastProgressAt = Date.now();
    // remember which ids existed before this run (for "new")
    Object.keys(results).forEach((k) => seenEver.add(k));
    LS.set('seen', [...seenEver].slice(-20000));
    if (tasks.length) window.postMessage({ frs: true, from: 'app', type: 'scrape', id, tasks }, '*');
    if (steps.length) {
      LS.set('activeJob', { id, queries, qmap, watch: job.watch });
      window.postMessage({ frs: true, from: 'app', type: 'start', job: { id, steps, deep: job.deep } }, '*');
      openWorker(id, 0);
    }
    updateProgress('starting…');
  }
  function openWorker(id, from) {
    // a small separate window: Facebook only serves listings to a real page, and a visible window isn't slowed down by the browser
    const w = window.open('https://www.facebook.com/marketplace/#frsw=' + id + (from ? '&from=' + from : ''), 'frs-worker', 'popup,width=460,height=420,left=30,top=60');
    if (!w) toast('Allow pop-ups for this site, then press Search again', 6000);
    lastProgressAt = Date.now();
  }
  function updateProgress(label) {
    if (!job) return;
    const parts = [];
    if (job.steps.length) parts.push(`Facebook ${job.fbCount}/${job.steps.length} areas`);
    if (job.siteTotal) parts.push(`other sites ${job.siteDone}/${job.siteTotal}`);
    const total = job.steps.length + job.siteTotal, done = job.fbCount + job.siteDone;
    showProgress(done, total, parts.join(' · ') + (label ? ' · ' + label : ''));
  }
  function markGone() {
    // a cached listing from a source that was searched again without errors, but that didn't come back, is probably sold or removed
    let n = 0;
    Object.values(results).forEach((r) => {
      if (job.seen.has(r.id) || r.gone) return;
      const qs = (r.qs || [r.q]).filter((q) => job.queries.includes(q));
      if (qs.some((q) => job.okSources.has((r.site || 'fb') + '|' + (parseQuery(q).searchText || q)))) { r.gone = true; r.goneAt = Date.now(); n++; }
    });
    return n;
  }
  function maybeFinish() {
    if (!job || !job.fbDone || job.siteDone < job.siteTotal) return;
    if (job.fbCount >= job.steps.length) job.steps.forEach((s) => job.okSources.add('fb|' + s.q));
    const goneN = markGone(); if (goneN) { saveResults(); toast(goneN + ' cached listings no longer show up — marked as probably sold/removed', 5000); }
    const n = Object.values(results).filter((r) => r.jobId === job.id && visible(r)).length;
    const errs = job.siteErrors;
    endJob(); toast(`Done — ${n} matching listings` + (errs.length ? ` · couldn't read: ${errs.join(', ')}` : ''), errs.length ? 8000 : 3200);
    runGeocode();
  }
  function onScraped(d) {
    if (!job || d.id !== job.id) return;
    const res = d.result; job.siteDone++; lastProgressAt = Date.now();
    if (job.qmap && job.qmap[res.q]) res.q = job.qmap[res.q];
    if (res.error) job.siteErrors.push(res.name || res.site);
    else { job.okSources.add(res.site + '|' + (parseQuery(res.q).searchText || res.q)); (res.listings || []).forEach((l) => job.seen.add(l.id)); }
    (res.listings || []).forEach((l, i) => {
      const prev = results[l.id];
      const cp = countryPoint(l.cc) || S.home;
      results[l.id] = Object.assign({}, prev || {}, l, {
        q: res.q, eur: toEur(l.cur || 'EUR', l.amount), amt: l.amount, cur: l.cur || 'EUR', priceText: l.priceText,
        cityName: l.city, centerCC: l.cc, clat: cp.lat, clng: cp.lng, centers: [l.siteName],
        rank: prev ? prev.rank : 10000 + i, jobId: job.id, firstSeen: (prev && prev.firstSeen) || Date.now(),
        isNew: prev ? prev.isNew : !seenEver.has(l.id), watch: (job.watch && job.watch.length === 1 ? job.watch[0] : (prev && prev.watch)) || null,
        gone: false, lastSeen: Date.now(),
        qs: [...new Set([...((prev && (prev.qs || [prev.q])) || []), res.q].filter(Boolean))],
      });
      if (l.lat == null && prev && prev.lat != null) { results[l.id].lat = prev.lat; results[l.id].lng = prev.lng; }
    });
    saveResults(); render(); updateProgress(); maybeFinish();
  }
  function showProgress(done, total, label) {
    $('#progress').classList.remove('hidden');
    $('#progFill').style.width = (total ? (100 * done / total) : 0) + '%';
    $('#progText').textContent = `${done}/${total} search areas · ${label || ''}`;
  }
  function onProgress(d) {
    if (!job || d.id !== job.id) return;
    const p = d.prog || {};
    (d.chunks || []).forEach(ingestChunk);
    if (d.chunks && d.chunks.length) { saveResults(); render(); runGeocode(); }
    if ((p.done || 0) !== job.fbCount || (d.chunks && d.chunks.length)) lastProgressAt = Date.now();
    job.fbCount = p.done || 0;
    if (p.status === 'error' && p.error === 'not_logged_in') { job.fbDone = true; toast('Log in to Facebook in this browser first, then search again.', 8000); maybeFinish(); return; }
    if (p.status === 'done' || p.status === 'stopped') { job.fbDone = true; maybeFinish(); return; }
    const stalled = Date.now() - lastProgressAt > 45000;
    $('#resumeBtn').classList.toggle('hidden', !stalled);
    updateProgress(stalled ? 'Facebook window stopped responding' : (p.status === 'waiting' ? 'waiting for the Facebook window…' : `“${p.q || ''}” around ${p.current || ''}`));
  }
  function endJob() {
    if (job && job.watch) {
      job.watch.forEach((wid) => { const w = watches.find((x) => x.id === wid); if (w) w.lastRun = Date.now(); });
      LS.set('watches', watches);
    }
    job = null; LS.set('activeJob', null); $('#progress').classList.add('hidden'); render(); renderWatches();
  }
  const failedCenters = new Set();
  function ingestChunk(c) {
    if (c.error === 'location_not_recognised') failedCenters.add(c.name);
    if (job && !c.error) (c.listings || []).forEach((l) => job.seen.add(l.id));
    if (job && job.qmap && job.qmap[c.q]) c = Object.assign({}, c, { q: job.qmap[c.q] });
    (c.listings || []).forEach((l, i) => {
      const prev = results[l.id];
      const money = parseMoney(l.priceText, l.amount, c.cc);
      const r = Object.assign({}, prev || {}, l, {
        q: c.q, cur: money.cur, amt: money.amt, eur: toEur(money.cur, money.amt),
        centers: [...new Set([...(prev ? prev.centers : []), c.name])], centerCC: (prev && prev.centerCC) || c.cc,
        clat: (prev && prev.clat) || c.lat, clng: (prev && prev.clng) || c.lng,
        rank: prev ? Math.min(prev.rank, c.step * 100 + i) : c.step * 100 + i,
        jobId: job ? job.id : null, firstSeen: (prev && prev.firstSeen) || Date.now(),
        isNew: prev ? prev.isNew : !seenEver.has(l.id),
        watch: c.watch || (prev && prev.watch) || null, gone: false, lastSeen: Date.now(),
        qs: [...new Set([...((prev && (prev.qs || [prev.q])) || []), c.q].filter(Boolean))],
      });
      if (prev && prev.lat) { r.lat = prev.lat; r.lng = prev.lng; r.cc = prev.cc; }
      if (r.src === 'dom' && prev && prev.src === 'json') return; // keep richer data
      results[l.id] = r;
    });
    // make watch step info available
    if (job && job.steps[c.step] && job.steps[c.step].watch) {
      (c.listings || []).forEach((l) => { if (results[l.id]) results[l.id].watch = job.steps[c.step].watch; });
    }
  }

  function setView(queries) {
    view = queries.slice(); LS.set('view', view);
    const key = view.join(', ');
    history = [{ queries: view, t: Date.now() }].concat(history.filter((h) => h.queries.join(', ') !== key)).slice(0, 12);
    LS.set('history', history); renderHistory();
  }
  function renderHistory() {
    const box = $('#history'); if (!box) return;
    const cur = (view || []).join(', ');
    box.innerHTML = history.length ? '<span class="muted small">Searches:</span> ' + history.map((h, i) => {
      const k = h.queries.join(', ');
      const n = Object.values(results).filter((r) => (r.qs || [r.q]).some((q) => h.queries.includes(q)) && !r.gone).length;
      return `<button class="chip ${k === cur ? 'on' : ''}" data-h="${i}" title="Show the cached results">${esc(k)} <span class="pill">${n}</span></button>`;
    }).join('') + ' <button class="ghost sm" id="forgetSearch" title="Delete the cached results of the search shown">✕ forget</button>' : '';
  }
  document.addEventListener('click', (e) => {
    const h = e.target.closest('#history [data-h]');
    if (h) { const it = history[+h.dataset.h]; view = it.queries.slice(); LS.set('view', view); $('#q').value = view.join(', '); S.q = $('#q').value; saveSettings(); renderOtherSites(); render(); renderHistory(); }
    if (e.target.id === 'forgetSearch' && view) {
      Object.keys(results).forEach((k) => { const r = results[k]; r.qs = (r.qs || [r.q]).filter((q) => !view.includes(q)); if (!r.qs.length) delete results[k]; else r.q = r.qs[0]; });
      history = history.filter((x) => x.queries.join(', ') !== view.join(', ')); LS.set('history', history);
      view = history[0] ? history[0].queries.slice() : null; LS.set('view', view); saveResults(); render(); renderHistory();
    }
  });

  // ------------------------------------------------------------------ geocoding (Photon, OSM data)
  let geoBusy = false, geoAgain = false;
  function geoKey(r) { return norm((r.cityName || r.city) + ' ' + (r.state || '')) + '|' + (r.centerCC || ''); }
  async function runGeocode() {
    if (geoBusy) { geoAgain = true; return; } geoBusy = true; geoAgain = false;
    try {
      const todo = Object.values(results).filter((r) => r.lat == null && (r.city || r.cityName));
      const keys = [...new Set(todo.map(geoKey))].filter((k) => !(k in geo));
      for (let i = 0; i < keys.length; i += 4) {
        await Promise.all(keys.slice(i, i + 4).map(async (k) => {
          const r = todo.find((x) => geoKey(x) === k);
          const q = (r.cityName || r.city) + (r.state && !/,/.test(r.cityName || '') ? ', ' + r.state : '');
          try {
            const u = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=1&lat=${r.clat}&lon=${r.clng}&location_bias_scale=0.5&layer=city&layer=district&layer=locality&layer=county`;
            const j = await (await fetch(u)).json();
            const f = j.features && j.features[0];
            geo[k] = f ? { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], cc: (f.properties.countrycode || '').toUpperCase() } : null;
          } catch (e) { /* network */ }
        }));
        applyGeo(); renderMap(); renderList();
      }
      LS.set('geo', geo);
      applyGeo(); saveResults(); render();
    } finally { geoBusy = false; if (geoAgain) setTimeout(runGeocode, 50); }
  }
  function applyGeo() {
    Object.values(results).forEach((r) => {
      if (r.lat != null) return;
      const g = geo[geoKey(r)];
      if (g) { r.lat = g.lat; r.lng = g.lng; r.cc = g.cc || r.centerCC; }
    });
  }

  // ------------------------------------------------------------------ filtering + render
  function visible(r) {
    if (hidden.has(r.id)) return false;
    if (S.source !== 'all' && ((r.site || 'fb').startsWith('vinted') ? 'vinted' : (r.site || 'fb')) !== S.source) return false;
    const rcc = r.cc || (r.site ? null : null);
    if (S.onlyCountries && rcc && !S.countries.includes(rcc)) return false;
    if (S.hideSold && (r.sold || r.pending)) return false;
    const qs = r.qs || (r.q ? [r.q] : []);
    const active = view && view.length ? qs.filter((q) => view.includes(q)) : qs;
    if (view && view.length && !active.length) return false; // only the current search
    if (active.length && !active.some((q) => titleMatches(r.title, q))) return false;
    if (r.cc === 'GB' || r.cur === 'GBP') return false; // UK is never shown
    if (r.gone && !S.showGone) return false;
    if (S.exclude && excluded(r.title, S.exclude)) return false;
    if (S.minEur !== '' && r.eur != null && r.eur < +S.minEur) return false;
    if (S.maxEur !== '' && r.eur != null && r.eur > +S.maxEur) return false;
    if (S.onlyNew && !r.isNew) return false;
    if (+S.days && r.created && (Date.now() / 1000 - r.created) > +S.days * 86400) return false;
    return true;
  }
  function distOf(r) { return r.lat != null && S.home && S.home.lat != null ? haversine(S.home, r) : null; }
  function sorted(list) {
    const k = S.sort;
    const val = (r) => k === 'eur' || k === '-eur' ? (r.eur == null ? 1e12 : r.eur) : k === 'dist' ? (distOf(r) ?? 1e9) : k === 'new' ? -(r.created || 0) : r.rank;
    return list.sort((a, b) => (k === '-eur' ? val(b) - val(a) : val(a) - val(b)));
  }
  function card(r, opts = {}) {
    const d = distOf(r);
    const eur = r.eur != null && r.cur !== 'EUR' ? ` <span class="muted">≈ €${Math.round(r.eur)}</span>` : '';
    const isSaved = !!saved[r.id];
    const link = r.url || fbItemUrl(r.id);
    const src = r.siteName || 'Facebook';
    return `<article class="card ${r.isNew ? 'new' : ''}" data-id="${esc(r.id)}">
      <a class="thumb" href="${esc(link)}" target="_blank" rel="noopener">${r.img ? `<img loading="lazy" src="${esc(r.img)}" alt="">` : '<div class="noimg">no photo</div>'}</a>
      <div class="info">
        <div class="price">${esc(r.priceText || '—')}${eur}${r.isNew ? ' <span class="badge">new</span>' : ''}${r.sold ? ' <span class="badge gray">sold</span>' : ''}${r.pending ? ' <span class="badge gray">pending</span>' : ''}${r.gone ? ' <span class="badge gray" title="Not in the latest search — probably sold or removed">gone?</span>' : ''}</div>
        <a class="title" href="${esc(link)}" target="_blank" rel="noopener">${esc(r.title)}</a>
        <div class="meta"><span class="src src-${esc(r.site || 'fb')}">${esc(src)}</span> ${flag(r.cc || r.centerCC)} ${esc(r.cityName || r.city)}${d != null ? ` · ${Math.round(d)} km` : ''}${r.created ? ' · ' + ago(r.created) : ''}</div>
        <div class="actions">
          <button data-act="msg" class="primary sm">✉︎ Message</button>
          <button data-act="star" class="ghost sm" title="Save">${isSaved ? '★' : '☆'}</button>
          ${opts.saved ? '<button data-act="unsave" class="ghost sm">Remove</button>' : '<button data-act="hide" class="ghost sm" title="Hide this listing">Hide</button>'}
          <button data-act="locate" class="ghost sm" title="Show on map">⌖</button>
        </div>
      </div></article>`;
  }
  function currentList() { return sorted(Object.values(results).filter(visible)); }
  function renderList() {
    const list = currentList();
    const all = Object.keys(results).length;
    $('#cntResults').textContent = list.length;
    $('#resultsInfo').textContent = all ? `${list.length} shown · ${all - list.length} filtered out${failedCenters.size ? ' · unrecognised areas: ' + [...failedCenters].join(', ') : ''}` : '';
    $('#list').innerHTML = list.length ? list.map((r) => card(r)).join('') :
      `<div class="empty">${all ? 'Nothing matches the filters. Try switching off “Title must contain all words”, or check the spelling.' : 'Search for something above. Radar checks Facebook Marketplace in every country you pick, at 500 km around each search center.'}</div>`;
  }
  function renderSaved() {
    const list = Object.values(saved).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    $('#cntSaved').textContent = list.length;
    $('#savedList').innerHTML = list.length ? list.map((r) => card(r, { saved: true })).join('') : '<div class="empty">Star listings to keep them here.</div>';
  }
  function render() { renderList(); renderMap(); renderSaved(); renderHistory(); }

  // ------------------------------------------------------------------ map
  let map, cluster, circles, markersById = {};
  function initMap() {
    if (!window.L) { $('#mapWrap').innerHTML = '<div class="empty">Map library could not load.</div>'; return; }
    map = L.map('map', { worldCopyJump: true }).setView([50, 12], 4);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
    cluster = L.markerClusterGroup({ maxClusterRadius: 40 });
    map.addLayer(cluster);
    circles = L.layerGroup();
  }
  function renderMap() {
    if (!map) return;
    cluster.clearLayers(); markersById = {};
    const list = currentList();
    list.forEach((r) => {
      const lat = r.lat ?? null; if (lat == null) return;
      const m = L.circleMarker([r.lat, r.lng], { radius: 8, weight: 2, color: '#fff', fillColor: r.isNew ? '#16a34a' : '#2563eb', fillOpacity: 0.95 });
      m.bindTooltip(esc((r.priceText || '') + ' · ' + r.title));
      m.bindPopup(`<div class="pop">${r.img ? `<img src="${esc(r.img)}">` : ''}<b>${esc(r.priceText)}</b><br>${esc(r.title)}<br><span class="muted">${esc(r.cityName || r.city)}</span><br><a href="${esc(r.url || fbItemUrl(r.id))}" target="_blank" rel="noopener">Open on ${esc(r.siteName || 'Facebook')}</a></div>`);
      m.on('click', () => { const el = $(`.card[data-id="${CSS.escape(r.id)}"]`); if (el) { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200); } });
      markersById[r.id] = m; cluster.addLayer(m);
    });
    if (S.home && S.home.lat != null) {
      if (!map._home) map._home = L.circleMarker([S.home.lat, S.home.lng], { radius: 7, color: '#dc2626', fillOpacity: 1 }).bindTooltip('Home').addTo(map);
      else map._home.setLatLng([S.home.lat, S.home.lng]);
    }
    circles.clearLayers();
    if (S.showCircles) {
      centersFor(S.countries, S.mode).forEach((c) => L.circle([c.lat, c.lng], { radius: 500000, color: '#2563eb', weight: 1, fillOpacity: 0.04 }).bindTooltip(c.name).addTo(circles));
      circles.addTo(map);
    } else map.removeLayer(circles);
  }

  // ------------------------------------------------------------------ filters UI
  function renderCountries() {
    const box = $('#countries');
    box.innerHTML = Object.entries(GRID.regions).map(([reg, ccs]) => `<div class="region"><div class="rname">${reg}</div>${ccs.map((cc) =>
      `<label class="chip ${S.countries.includes(cc) ? 'on' : ''}" title="${esc(GRID.names[cc])}"><input type="checkbox" value="${cc}" ${S.countries.includes(cc) ? 'checked' : ''}>${flag(cc)} ${cc}</label>`).join('')}</div>`).join('');
    updateCenterInfo();
  }
  function updateCenterInfo() {
    const n = centersFor(S.countries, S.mode).length; const qn = Math.max(1, parseQueries($('#q').value).length);
    const ns = sitesFor(S.countries).length;
    $('#centerInfo').textContent = `${S.countries.length} countries → ${S.useFB ? n + ' Facebook areas (≈' + Math.ceil(n * qn * (5 + 2.2 * (+S.deep || 0)) / 60) + ' min)' : 'Facebook off'} · ${S.useOthers ? ns + ' other sites' : 'other sites off'} × ${qn} term(s)`;
    const sl = $('#siteList'); if (sl) sl.textContent = S.useOthers ? (sitesFor(S.countries).map((k) => SITES[k].name).join(', ') || (helper ? 'none for these countries' : 'install/update the helper to list sites')) : '';
  }
  function renderOtherSites() {
    const q = encodeURIComponent(parseQueries($('#q').value)[0] || S.q || '');
    const sites = [
      ['🇸🇮 Bolha', `https://www.bolha.com/?ctl=search_ads&keywords=${q}`], ['🇭🇷 Njuškalo', `https://www.njuskalo.hr/search/?keywords=${q}`],
      ['🇦🇹 willhaben', `https://www.willhaben.at/iad/kaufen-und-verkaufen/marktplatz?keyword=${q}`], ['🇩🇪 Kleinanzeigen', `https://www.kleinanzeigen.de/s-${q}/k0`],
      ['🇮🇹 Subito', `https://www.subito.it/annunci-italia/vendita/usato/?q=${q}`], ['🇪🇺 Vinted', `https://www.vinted.de/catalog?search_text=${q}`],
      ['🇳🇱 Marktplaats', `https://www.marktplaats.nl/q/${q}/`], ['🇫🇷 leboncoin', `https://www.leboncoin.fr/recherche?text=${q}`],
      ['🇪🇸 Wallapop', `https://es.wallapop.com/app/search?keywords=${q}`], ['🇵🇱 OLX', `https://www.olx.pl/oferty/q-${q}/`],
      ['🇨🇿 Bazoš', `https://www.bazos.cz/search.php?hledat=${q}`], ['🇸🇪 Blocket', `https://www.blocket.se/annonser/hela_sverige?q=${q}`],
      ['🇸🇪 Tradera', `https://www.tradera.com/search?q=${q}`], ['🇩🇰 DBA', `https://www.dba.dk/soeg/?soeg=${q}`],
      ['🇳🇴 FINN', `https://www.finn.no/bap/forsale/search.html?q=${q}`], ['🇫🇮 Tori', `https://www.tori.fi/recommerce/forsale/search?q=${q}`],
      ['🌍 eBay', `https://www.ebay.de/sch/i.html?_nkw=${q}&LH_ItemCondition=3000`], ];
    $('#otherSites').innerHTML = q ? sites.map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener">${n}</a>`).join('') : '<span class="muted small">Type a search to get links.</span>';
  }
  function bindFilters() {
    const fields = ['mode', 'strict', 'exclude', 'minEur', 'maxEur', 'days', 'newest', 'deep', 'hideSold', 'onlyNew', 'sort', 'showCircles', 'useFB', 'useOthers', 'onlyCountries', 'source', 'vinted', 'showGone'];
    fields.forEach((f) => {
      const el = $('#' + f); if (!el) return;
      if (el.type === 'checkbox') el.checked = !!S[f]; else el.value = S[f];
      el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
        S[f] = el.type === 'checkbox' ? el.checked : el.value; saveSettings(); updateCenterInfo(); render();
      });
    });
    $('#countries').addEventListener('change', (e) => {
      const cb = e.target; if (cb.type !== 'checkbox') return;
      S.countries = $$('#countries input:checked').map((x) => x.value); saveSettings(); renderCountries(); renderMap();
    });
    $$('.presets button').forEach((b) => b.addEventListener('click', () => {
      const p = b.dataset.preset; const all = Object.keys(GRID.names);
      if (p === 'all') S.countries = all; if (p === 'eu') S.countries = GRID.eu.slice(); if (p === 'none') S.countries = [];
      if (p === 'near') S.countries = all.filter((cc) => (GRID.countries[cc] || []).some((n) => haversine(S.home, CENTERS[n]) < 750));
      saveSettings(); renderCountries(); renderMap();
    }));
    $('#q').value = S.q;
    $('#q').addEventListener('input', () => { S.q = $('#q').value; saveSettings(); updateCenterInfo(); renderOtherSites(); });
  }

  function renderSourceFilter() {
    const sel = $('#source'); if (!sel) return;
    const opts = [['all', 'All sources'], ['fb', 'Facebook']].concat(Object.entries(SITES).filter(([k]) => !k.startsWith('vinted')).map(([k, s]) => [k, s.name])).concat([['vinted', 'Vinted']]);
    sel.innerHTML = opts.map(([v, n]) => `<option value="${v}" ${S.source === v ? 'selected' : ''}>${esc(n)}</option>`).join('');
    updateCenterInfo();
  }
  setInterval(() => {
    if (!job || job.fbDone || !job.steps.length) return;
    if (Date.now() - lastProgressAt > 45000) { $('#resumeBtn').classList.remove('hidden'); updateProgress('Facebook window stopped responding — press Resume'); }
  }, 5000);
  $('#resumeBtn').onclick = () => { if (job) { openWorker(job.id, job.fbCount); $('#resumeBtn').classList.add('hidden'); } };

  // ------------------------------------------------------------------ actions
  function listingById(id) { return results[id] || saved[id]; }
  function langFor(r) { return CC_LANG[r.cc || r.centerCC] || 'en'; }
  function fillTpl(tpl, r) {
    return tpl.replace(/\{title\}/g, r.title).replace(/\{price\}/g, r.priceText || '').replace(/\{shipto\}/g, S.shipTo || 'Slovenia').replace(/\{name\}/g, S.sigName || '').trim();
  }
  let modalItem = null;
  function openMessage(r) {
    modalItem = r;
    const lang = langFor(r);
    $('#mLang').innerHTML = Object.keys(TPL).map((k) => `<option value="${k}" ${k === lang ? 'selected' : ''}>${window.FRS_LANG_NAMES[k]}</option>`).join('');
    const setText = () => { const l = $('#mLang').value; $('#mText').value = fillTpl((S.templates[l] || TPL[l]), r); };
    $('#mLang').onchange = setText; setText();
    $('#mTitle').textContent = 'Message: ' + r.title;
    $('#mOpen').textContent = r.site ? 'Copy & open on ' + r.siteName : 'Open & fill on Facebook';
    $('#mHint').textContent = r.site ? 'Copies the message and opens the listing. Paste it into the seller contact form there.' : 'Opens the listing on Facebook and fills in the message. You check it and press Send yourself.';
    $('#modal').classList.remove('hidden');
  }
  $('#mCancel').onclick = () => $('#modal').classList.add('hidden');
  $('#mCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#mText').value); toast('Copied'); } catch (e) { toast('Copy failed — select the text manually'); } };
  $('#mOpen').onclick = async () => {
    if (modalItem.site) {
      try { await navigator.clipboard.writeText($('#mText').value); } catch (e) { /* ignore */ }
      window.open(modalItem.url, '_blank'); $('#modal').classList.add('hidden'); toast('Message copied — paste it on ' + modalItem.siteName); return;
    }
    const url = fbItemUrl(modalItem.id) + '#frsmsg=' + b64url($('#mText').value);
    window.open(url, '_blank');
    modalItem.messaged = Date.now(); if (saved[modalItem.id]) saved[modalItem.id].messaged = Date.now();
    $('#modal').classList.add('hidden');
    if (!helper) toast('Without the helper the text is not filled in — use Copy');
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const id = b.closest('.card').dataset.id; const r = listingById(id); if (!r) return;
    const act = b.dataset.act;
    if (act === 'msg') openMessage(r);
    if (act === 'star') { if (saved[id]) delete saved[id]; else saved[id] = Object.assign({}, r, { savedAt: Date.now() }); LS.set('saved', saved); render(); }
    if (act === 'unsave') { delete saved[id]; LS.set('saved', saved); render(); }
    if (act === 'hide') { hidden.add(id); LS.set('hidden', [...hidden]); render(); }
    if (act === 'locate') {
      const m = markersById[id];
      if (m && map) { showView('results'); document.body.classList.add('showmap'); cluster.zoomToShowLayer(m, () => m.openPopup()); }
      else toast('No map position yet for this one');
    }
  });

  // watches
  function renderWatches() {
    $('#cntWatches').textContent = watches.length;
    $('#watchList').innerHTML = watches.length ? watches.map((w) => {
      const items = Object.values(results).filter((r) => r.watch === w.id && visible(r));
      const fresh = items.filter((r) => r.isNew).length;
      return `<div class="watch" data-w="${w.id}"><div><b>${esc(w.queries.join(', '))}</b> ${fresh ? `<span class="badge">${fresh} new</span>` : ''}
        <div class="muted small">${w.countries.length} countries · ${w.mode} · ${w.maxEur ? '≤ €' + w.maxEur : 'any price'} · last checked ${w.lastRun ? new Date(w.lastRun).toLocaleString() : 'never'}</div></div>
        <span class="spacer"></span><button class="ghost sm" data-wact="load">Load</button><button class="primary sm" data-wact="run">Check now</button><button class="ghost sm danger" data-wact="del">Delete</button></div>`;
    }).join('') : '<div class="empty">No watches yet. Run a search and press “☆ Save as watch”.</div>';
  }
  function applyWatch(w) { Object.assign(S, { q: w.queries.join(', '), countries: w.countries, mode: w.mode, strict: w.strict, exclude: w.exclude, minEur: w.minEur, maxEur: w.maxEur, days: w.days }); saveSettings(); bindFilters(); renderCountries(); renderOtherSites(); }
  function watchSteps(list) { return list.flatMap((w) => planSteps(w.queries, w.countries, w.mode, Object.assign({}, w, { newest: true, watch: w.id }))); }
  $('#watchList').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-wact]'); if (!b) return;
    const w = watches.find((x) => x.id === b.closest('.watch').dataset.w);
    if (b.dataset.wact === 'del') { watches = watches.filter((x) => x !== w); LS.set('watches', watches); renderWatches(); }
    if (b.dataset.wact === 'load') { applyWatch(w); showView('results'); render(); }
    if (b.dataset.wact === 'run') { applyWatch(w); showView('results'); startSearch(w.queries, { steps: watchSteps([w]), watch: [w.id], countries: w.countries }); }
  });
  $('#runAllWatches').onclick = () => { if (!watches.length) return toast('No watches yet'); showView('results'); startSearch(watches.flatMap((w) => w.queries), { steps: watchSteps(watches), watch: watches.map((w) => w.id) }); };
  $('#saveWatch').onclick = () => {
    const qs = parseQueries($('#q').value); if (!qs.length) return toast('Type a search first');
    const w = { id: 'w' + Date.now().toString(36), queries: qs, countries: S.countries.slice(), mode: S.mode, strict: S.strict, exclude: S.exclude, minEur: S.minEur, maxEur: S.maxEur, days: S.days, lastRun: null };
    watches.push(w); LS.set('watches', watches);
    Object.values(results).forEach((r) => { if (qs.includes(r.q) && !r.watch) r.watch = w.id; }); saveResults();
    renderWatches(); toast('Saved. Find it under Watches.');
  };

  // misc toolbar
  $('#exportCsv').onclick = () => {
    const rows = [['title', 'price', 'eur', 'city', 'country', 'km_from_home', 'listed', 'source', 'url']].concat(currentList().map((r) => [r.title, r.priceText, r.eur != null ? Math.round(r.eur) : '', r.cityName || r.city, r.cc || r.centerCC, distOf(r) != null ? Math.round(distOf(r)) : '', r.created ? new Date(r.created * 1000).toISOString().slice(0, 10) : '', r.siteName || 'Facebook', r.url || fbItemUrl(r.id)]));
    const csv = rows.map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = 'marketplace-radar.csv'; a.click();
  };
  $('#clearResults').onclick = () => { results = {}; history = []; view = null; LS.set('history', history); LS.set('view', null); saveResults(); failedCenters.clear(); render(); };
  $('#toggleMap').onclick = () => { document.body.classList.toggle('showmap'); setTimeout(() => map && map.invalidateSize(), 50); };
  $('#stopBtn').onclick = () => { if (!job) return; window.postMessage({ frs: true, from: 'app', type: 'stop', id: job.id }, '*'); endJob(); toast('Stopped. Results so far are kept.'); };
  $('#searchForm').addEventListener('submit', (e) => { e.preventDefault(); startSearch(parseQueries($('#q').value)); });

  // views
  function showView(v) {
    $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    $$('.view').forEach((s) => s.classList.toggle('hidden', s.id !== 'view-' + v));
    $('#filters').classList.toggle('hidden', v === 'settings' || v === 'watches');
    if (v === 'results' && map) setTimeout(() => map.invalidateSize(), 30);
  }
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));

  // settings
  function renderSettings() {
    $('#homeName').value = S.home.name || ''; $('#shipTo').value = S.shipTo || ''; $('#sigName').value = S.sigName || '';
    $('#homeCoords').textContent = S.home.lat != null ? `${S.home.lat.toFixed(3)}, ${S.home.lng.toFixed(3)}` : 'not found';
    $('#tplEditor').innerHTML = Object.keys(TPL).map((k) => `<label class="tpl"><span>${window.FRS_LANG_NAMES[k]}</span><textarea data-lang="${k}" rows="2">${esc(S.templates[k] || TPL[k])}</textarea></label>`).join('');
  }
  $('#tplEditor').addEventListener('input', (e) => { const l = e.target.dataset.lang; if (!l) return; S.templates[l] = e.target.value; saveSettings(); });
  $('#shipTo').addEventListener('input', (e) => { S.shipTo = e.target.value; saveSettings(); });
  $('#sigName').addEventListener('input', (e) => { S.sigName = e.target.value; saveSettings(); });
  $('#homeName').addEventListener('change', async (e) => {
    const q = e.target.value.trim(); if (!q) return;
    try {
      const j = await (await fetch('https://photon.komoot.io/api/?limit=1&q=' + encodeURIComponent(q))).json();
      const f = j.features[0];
      S.home = { name: q, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] }; saveSettings(); renderSettings(); render(); toast('Home set');
    } catch (err) { toast('Could not find that place'); }
  });
  $('#wipeBtn').onclick = () => { if (!confirm('Delete all results, saved items, watches and settings?')) return; Object.keys(localStorage).filter((k) => k.startsWith('frs:')).forEach((k) => localStorage.removeItem(k)); location.reload(); };
  $('#demoBtn').onclick = () => { loadDemo(); showView('results'); };

  function loadDemo() {
    const demo = [
      ['d1', 'BetaFPV HexaCharger 1S 6-port', '€20', 20, 'München', 'BY', 'DE', 48.137, 11.575],
      ['d2', 'Hexacharger + 6 Lava 1S Akkus', '€35', 35, 'Graz', '', 'AT', 47.07, 15.44],
      ['d3', 'Caricatore HexaCharger BetaFPV', '€18', 18, 'Udine', '', 'IT', 46.06, 13.23],
      ['d4', 'BetaFPV Hexa Charger 1S', 'PLN90', 90, 'Kraków', '', 'PL', 50.06, 19.94],
      ['d5', 'Samsung wireless charger', '€30', 30, 'Milano', '', 'IT', 45.46, 9.19],
      ['d6', 'HexaCharger + Meteor75 Pro', 'SEK450', 450, 'Malmö', '', 'SE', 55.6, 13.0],
    ];
    demo.forEach(([id, title, pt, amt, city, st, cc, lat, lng], i) => {
      const m = parseMoney(pt, amt, cc);
      results[id] = { id, title, priceText: pt, amount: amt, city, cityName: city, state: st, img: '', sold: false, pending: false, created: Date.now() / 1000 - i * 86400 * 3, q: 'hexacharger', cur: m.cur, amt: m.amt, eur: toEur(m.cur, m.amt), centers: ['demo'], centerCC: cc, cc, lat, lng, rank: i, isNew: i < 2, firstSeen: Date.now() };
    });
    if (!$('#q').value) { $('#q').value = 'hexacharger'; S.q = 'hexacharger'; saveSettings(); }
    setView(['hexacharger']); saveResults(); render(); renderOtherSites(); toast('Demo data loaded — not real listings');
  }

  // ------------------------------------------------------------------ boot
  bindFilters(); renderCountries(); renderOtherSites(); renderSettings(); initMap(); render(); renderWatches(); renderHistory();
  showView('results');
  loadRates().then(() => { Object.values(results).forEach((r) => { r.eur = toEur(r.cur, r.amt); }); render(); });
  hello(); setTimeout(() => { if (!helper) hello(); }, 600); setTimeout(updateHelperNote, 1500);
  if (Object.values(results).some((r) => r.lat == null)) runGeocode();
  window.__FRS_APP = { parseQuery, titleMatches, parseMoney, planSteps, centersFor, excluded, results: () => results };
})();
