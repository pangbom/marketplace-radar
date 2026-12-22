/* Marketplace Radar v2 — saved searches across Facebook Marketplace and Europe's second-hand sites.
   The helper userscript (a) runs the Facebook search in a small window and (b) fetches other sites' search pages. */
(function () {
  'use strict';
  const GRID = window.FRS_GRID, TPL = window.FRS_TEMPLATES, CC_LANG = window.FRS_CC_LANG;
  const { SOURCES, runSource, parsePage } = window.FRS_SOURCES;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CENTERS = Object.fromEntries(GRID.centers.map((c) => [c.name, c]));
  const ALL_CC = Object.keys(GRID.names);

  // ================================================================ storage (per key, so two tabs don't overwrite each other)
  const P = 'frs2:';
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(P + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch (e) { toast('Browser storage is full — delete an old search'); } },
    del(k) { localStorage.removeItem(P + k); },
  };
  const DEFAULT_SEARCH = () => ({ countries: GRID.eu.filter((cc) => GRID.names[cc]), mode: 'fast', fb: true, sites: true, vinted: 'SI', off: [],
    filters: { exact: true, hideGone: true, minEur: '', maxEur: '', days: '0' } });
  const G = Object.assign({ home: { name: 'Bovec, Slovenia', lat: 46.338, lng: 13.552 }, shipTo: 'Slovenia', sigName: '', templates: {}, sort: 'eur', source: 'all', showAreas: false, defaults: DEFAULT_SEARCH() }, LS.get('settings', {}));
  const saveG = () => LS.set('settings', Object.assign({}, G, { source: 'all' }));
  G.source = 'all';
  let searches = LS.get('searches', []);
  const saveSearches = () => LS.set('searches', searches);
  let starred = LS.get('starred', {});
  let hidden = new Set(LS.get('hidden', []));
  let geo = LS.get('geo', {});
  let rates = LS.get('rates', null);
  let openId = LS.get('open', null);
  let showAll = false; // temporarily ignore filters
  const resKey = (id) => 'res:' + id;
  const getRes = (id) => LS.get(resKey(id), {});
  function putRes(id, res) { LS.set(resKey(id), res); }

  // ================================================================ small helpers
  function toast(msg, ms = 3500) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), ms); }
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  function haversine(a, b) { const R = 6371, r = Math.PI / 180; const dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
  const flag = (cc) => cc ? String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '';
  function ago(ts) { if (!ts) return ''; const s = Date.now() / 1000 - ts; if (s < 90) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; if (s < 86400 * 60) return Math.round(s / 86400) + ' d ago'; return Math.round(s / 86400 / 30) + ' mo ago'; }
  function b64url(str) { const b = new TextEncoder().encode(str); let s = ''; b.forEach((x) => { s += String.fromCharCode(x); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  const fbItemUrl = (id) => 'https://www.facebook.com/marketplace/item/' + id + '/';
  const countryPoint = (cc) => { const p = (GRID.points[cc] || [])[0]; return p ? { lat: p[0], lng: p[1] } : null; };

  // ---------------- query syntax: +must -not "phrase"; without any +, all plain words are required
  function parseQuery(q) {
    const must = [], not = [], opt = [];
    String(q || '').replace(/([+-]?)(?:"([^"]+)"|(\S+))/g, (m, sign, phrase, word) => {
      const term = (phrase || word || '').trim(); if (!term || term === '+' || term === '-') return m;
      (sign === '+' ? must : sign === '-' ? not : opt).push({ term, phrase: !!phrase }); return m;
    });
    return { must, not, opt, searchText: must.concat(opt).map((t) => t.term).join(' '), hasPlus: must.length > 0 };
  }
  function termIn(n, c, t) { const tn = norm(t.term); if (!tn) return true; return t.phrase ? n.includes(tn) : (n.includes(tn) || c.includes(tn.replace(/ /g, ''))); }
  // required words may be in the title or the description; excluded words only count in the title
  function titleMatches(title, q, exact = true, desc = '') {
    const p = parseQuery(q); const tn = norm(title);
    if (p.not.some((t) => termIn(tn, tn.replace(/ /g, ''), t))) return false;
    const n = desc ? tn + ' ' + norm(desc) : tn; const c = n.replace(/ /g, '');
    if (!p.must.every((t) => termIn(n, c, t))) return false;
    if (exact && !p.hasPlus && p.opt.length) {
      const whole = norm(p.opt.map((t) => t.term).join(' ')).replace(/ /g, '');
      if (whole && c.includes(whole)) return true;
      return p.opt.every((t) => termIn(n, c, t));
    }
    return true;
  }

  // ---------------- money
  const CC_CUR = { CH: 'CHF', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', BG: 'BGN', SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK', RS: 'RSD', AL: 'ALL', MK: 'MKD', BA: 'BAM', MD: 'MDL' };
  const curOf = (cc) => CC_CUR[cc] || 'EUR';
  const FALLBACK_RATES = { EUR: 1, USD: 1.08, GBP: 0.85, CHF: 0.94, PLN: 4.3, CZK: 25, HUF: 395, RON: 5.0, BGN: 1.956, SEK: 11.2, NOK: 11.6, DKK: 7.46, ISK: 150, RSD: 117, ALL: 100, MKD: 61.5, BAM: 1.956, MDL: 19.5 };
  const rate = (c) => (rates && rates.r && rates.r[c]) || FALLBACK_RATES[c] || null;
  async function loadRates() {
    if (rates && Date.now() - rates.t < 86400e3) return;
    try { const j = await (await fetch('https://api.frankfurter.app/latest?from=EUR')).json(); rates = { t: Date.now(), r: Object.assign({ EUR: 1 }, j.rates) }; LS.set('rates', rates); } catch (e) { /* fallback */ }
  }
  function parseMoney(text, amount, cc) {
    const t = String(text || '');
    if (/^(free|gratis|kostenlos|gratuit|zdarma|brezplačno|ilmainen|zu verschenken)/i.test(t.trim())) return { cur: 'EUR', amt: 0 };
    let cur = null; const code = t.match(/[A-Z]{3}/);
    if (code) cur = code[0]; else if (t.includes('€')) cur = 'EUR'; else if (t.includes('£')) cur = 'GBP'; else if (t.includes('$')) cur = 'USD';
    else if (/zł/i.test(t)) cur = 'PLN'; else if (/Kč/.test(t)) cur = 'CZK'; else if (/Ft/.test(t)) cur = 'HUF'; else if (/lei/i.test(t)) cur = 'RON'; else if (/лв/.test(t)) cur = 'BGN';
    else if (/kr/i.test(t)) cur = ({ SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK' })[cc] || 'SEK';
    let amt = amount;
    if (amt == null || isNaN(amt)) { const m = t.replace(/\s/g, '').match(/\d[\d.,]*/); if (m) { let s = m[0]; if (/,\d{2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.'); amt = parseFloat(s); } }
    return { cur: cur || curOf(cc), amt: amt == null || isNaN(amt) ? null : amt };
  }
  const toEur = (cur, amt) => { if (amt == null) return null; const r = rate(cur); return r ? amt / r : null; };

  // one-time migration from v1 (frs:*) — each old search becomes a saved search
  (function migrate() {
    if (LS.get('migrated', false)) return;
    try {
      const oldRes = JSON.parse(localStorage.getItem('frs:results') || '{}');
      const oldHist = JSON.parse(localStorage.getItem('frs:history') || '[]');
      const qs = [...new Set(oldHist.flatMap((h) => h.queries))].slice(0, 15).reverse();
      qs.forEach((q) => {
        const s = newSearch(q, true);
        const res = {};
        Object.values(oldRes).forEach((r) => { if ((r.qs || [r.q]).includes(q)) res[r.id] = Object.assign({}, r, { src: r.site || 'fb', srcName: r.siteName || 'Facebook', isNew: false }); });
        putRes(s.id, res); s.count = Object.keys(res).length;
      });
      starred = Object.assign(JSON.parse(localStorage.getItem('frs:saved') || '{}'), starred); LS.set('starred', starred);
    } catch (e) { /* ignore */ }
    LS.set('migrated', true); saveSearches();
  })();

  // ================================================================ helper bridge
  let helper = null;
  const fetchWaiters = {};
  window.addEventListener('message', (ev) => {
    const d = ev.data; if (!d || !d.frs || d.from !== 'helper') return;
    if (d.type === 'bridge') { helper = d.version; renderHelperNote(); }
    if (d.type === 'fetched' && fetchWaiters[d.reqId]) { fetchWaiters[d.reqId](d); delete fetchWaiters[d.reqId]; }
    if (d.type === 'progress') onFbProgress(d);
  });
  const post = (m) => window.postMessage(Object.assign({ frs: true, from: 'app' }, m), '*');
  let reqN = 0;
  function helperFetch(url, headers) {
    return new Promise((resolve) => {
      const reqId = 'r' + (++reqN) + '_' + Date.now();
      const to = setTimeout(() => { delete fetchWaiters[reqId]; resolve({ status: 0, text: '', error: 'timeout' }); }, 35000);
      fetchWaiters[reqId] = (d) => { clearTimeout(to); resolve(d); };
      post({ type: 'fetch', reqId, url, headers });
    });
  }
  function renderHelperNote() {
    const n = $('#helperNote');
    $('#helperStatus').textContent = helper ? 'Helper installed (v' + helper + ').' : 'Helper not detected in this browser.';
    if (helper && helper >= '2.0.0') { n.classList.add('hidden'); return; }
    n.innerHTML = helper
      ? `<b>Update needed:</b> this version of Radar needs helper v2. <a href="marketplace-radar.user.js">Update the helper</a>, then reload this page.`
      : `<b>One-time setup:</b> install the free helper so Radar can search with your own browser.
        <a href="marketplace-radar.user.js">Install helper</a> — Safari: the free <a href="https://apps.apple.com/app/userscripts/id1463298887" target="_blank" rel="noopener">Userscripts</a> app · Chrome/Edge/Firefox: <a href="https://www.tampermonkey.net/" target="_blank" rel="noopener">Tampermonkey</a>. Then reload.`;
    n.classList.remove('hidden');
  }

  // ================================================================ searches
  function newSearch(query, silent) {
    const s = Object.assign({ id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), query, created: Date.now(), lastRun: null, count: 0, newCount: 0, status: {} }, JSON.parse(JSON.stringify(G.defaults || DEFAULT_SEARCH())));
    s.countries = s.countries.filter((cc) => GRID.names[cc]);
    searches.unshift(s); if (!silent) saveSearches();
    return s;
  }
  const cur = () => searches.find((s) => s.id === openId) || null;
  function openSearch(id) { openId = id; LS.set('open', id); showAll = false; G.source = 'all'; const s = cur(); if (s) { $('#q').value = s.query; } renderAll(); }
  function deleteSearch(id) {
    searches = searches.filter((s) => s.id !== id); saveSearches(); LS.del(resKey(id));
    if (openId === id) openSearch(searches[0] ? searches[0].id : null); else renderSearchList();
  }

  // ---------------- planning the Facebook part
  // Facebook only shows pickup listings from the same country as the search area, so each country is searched from inside itself
  function centersFor(countries, mode) {
    const set = new Set();
    countries.forEach((cc) => {
      if (mode === 'thorough') GRID.centers.forEach((c) => { if (c.cc === cc) set.add(c.name); });
      else (GRID.countries[cc] || []).forEach((n) => set.add(n));
    });
    return [...set].map((n) => CENTERS[n]).filter(Boolean);
  }
  function sourcesFor(s) {
    if (!s.sites) return [];
    return Object.keys(SOURCES).filter((k) => {
      if (s.off.includes(k)) return false;
      const src = SOURCES[k];
      if (src.vinted) return !!s.vinted;
      if (src.needs) return s.countries.includes(src.needs);
      return s.countries.includes(src.cc);
    });
  }

  function fbUrl(st) {
    const u = new URL('https://www.facebook.com/marketplace/' + encodeURIComponent(st.loc) + '/search/');
    u.searchParams.set('query', st.q); u.searchParams.set('radius', '500'); u.searchParams.set('exact', 'false');
    return u.toString();
  }
  const extraTerms = (s) => String(s.extra || '').split(',').map((x) => x.trim()).filter(Boolean);

  // ---------------- running a search
  let run = null;
  let lastFbAt = 0;
  function runSearch(sid) {
    const s = searches.find((x) => x.id === sid); if (!s) return;
    if (!helper) { renderHelperNote(); toast('Install the helper first (yellow box at the top)'); return; }
    if (helper < '2.0.0') { renderHelperNote(); toast('Update the helper first (yellow box at the top)'); return; }
    if (run) { toast('A search is already running — wait or press Stop'); return; }
    if (!s.countries.length) { toast('Pick at least one country under “Where”'); return; }
    const texts = [...new Set([parseQuery(s.query).searchText || s.query].concat(extraTerms(s)))];
    const fbSteps = s.fb ? texts.flatMap((q) => centersFor(s.countries, s.mode).map((c) => ({ type: 'fb', q, name: c.name, cc: c.cc, loc: c.loc, lat: c.lat, lng: c.lng, radius: 500 }))) : [];
    fbSteps.forEach((st) => { st.url = fbUrl(st); });
    const srcs = sourcesFor(s);
    const pageSteps = srcs.filter((k) => SOURCES[k].via === 'page').flatMap((k) => texts.map((q) => ({ type: 'page', key: k, q, name: SOURCES[k].name, capture: SOURCES[k].capture, url: SOURCES[k].url(q, { vinted: s.vinted }) })));
    const steps = fbSteps.concat(pageSteps);
    const tasks = srcs.filter((k) => SOURCES[k].via !== 'page').flatMap((k) => texts.map((q) => ({ key: k, q })));
    if (!steps.length && !tasks.length) { toast('No sources are switched on for this search'); return; }
    const prev = getRes(sid);
    Object.values(prev).forEach((r) => { r.isNew = false; }); putRes(sid, prev); // "new" = new since this run started
    run = { sid, fbJob: steps.length ? 'j' + Date.now().toString(36) : null, steps, fbDone: !steps.length, fbCount: 0, tasks, siteDone: 0, seen: new Set(), ok: new Set(), failed: {}, prevIds: new Set(Object.keys(prev)), startedAt: Date.now() };
    s.status = {}; s.running = true; saveSearches();
    if (steps.length) {
      post({ type: 'start', job: { id: run.fbJob, steps, deep: 0 } });
      openFbWindow(run.fbJob, 0);
      if (fbSteps.length) s.status.fb = { name: 'Facebook', areas: 0, total: fbSteps.length, n: 0 };
    }
    const queue = tasks.slice(); let active = 0;
    const pump = () => {
      while (active < 4 && queue.length && run && run.sid === sid) {
        const t = queue.shift(); active++;
        runSource(t.key, t.q, { vinted: s.vinted }, helperFetch).then((info) => { active--; onSiteResult(sid, info, true); pump(); });
      }
    };
    pump();
    renderAll();
  }
  function openFbWindow(id, from) {
    const st = run && run.steps[from || 0];
    const w = window.open((st ? st.url : 'https://www.facebook.com/marketplace/') + '#frsw=' + id + '&i=' + (from || 0), 'frs-worker', 'popup,width=520,height=520,left=30,top=60');
    if (!w) toast('Allow pop-ups for this page so the Facebook search can start', 7000);
    lastFbAt = Date.now();
  }
  function mergeListing(res, l, extra) {
    const prev = res[l.id];
    if (prev && prev.src === 'fb' && l.srcDom && prev.title && !prev.srcDom) { prev.lastSeen = Date.now(); prev.gone = false; return; } // keep the richer Facebook data
    const money = l.cur ? { cur: l.cur, amt: l.amount } : parseMoney(l.priceText, l.amount, l.cc || (extra && extra.centerCC));
    const r = Object.assign({}, prev || {}, l, extra || {}, {
      cur: money.cur, amt: money.amt, eur: toEur(money.cur, money.amt),
      firstSeen: (prev && prev.firstSeen) || Date.now(), lastSeen: Date.now(), gone: false,
      isNew: prev ? !!prev.isNew : (run ? run.prevIds.size > 0 : false), // "new" only once a search has been run before
    });
    if (prev && prev.lat != null && r.lat == null) { r.lat = prev.lat; r.lng = prev.lng; r.cc = r.cc || prev.cc; }
    res[l.id] = r;
  }
  function onSiteResult(sid, info, counted) {
    if (!run || run.sid !== sid) return;
    if (counted) run.siteDone++;
    const s = searches.find((x) => x.id === sid); if (!s) return;
    const res = getRes(sid);
    (info.listings || []).forEach((l, i) => {
      run.seen.add(l.id);
      const p = countryPoint(l.cc) || G.home;
      mergeListing(res, l, { cityName: l.city, clat: p.lat, clng: p.lng, rank: 1000 + i });
    });
    const prevSt = s.status[info.key];
    if (!info.error) run.ok.add(info.key);
    const n = (prevSt ? prevSt.n : 0) + (info.listings || []).length;
    const okAny = run.ok.has(info.key);
    s.status[info.key] = { name: info.name, n, error: okAny ? null : (info.error || null), url: (prevSt && prevSt.url) || info.url, http: info.status, bytes: info.bytes, pageTitle: info.pageTitle };
    putRes(sid, res); saveSearches();
    if (sid === openId) renderResults();
    renderProgress(); maybeFinish();
  }
  function onFbProgress(d) {
    if (!run || d.id !== run.fbJob) return;
    const s = searches.find((x) => x.id === run.sid); if (!s) return;
    const p = d.prog || {};
    if ((d.chunks && d.chunks.length) || (p.done || 0) !== run.fbCount) lastFbAt = Date.now();
    run.fbCount = p.done || 0;
    if (d.chunks && d.chunks.length) {
      const res = getRes(run.sid);
      const pageInfos = [];
      d.chunks.forEach((c) => {
        if (c.radiusKm != null) run.fbRadius = Math.min(run.fbRadius == null ? 9999 : run.fbRadius, c.radiusKm);
        if (c.page) { pageInfos.push(Object.assign(parsePage(c.page.key, c.page, { vinted: s.vinted }), c.error ? { error: c.error } : {})); return; }
        (c.listings || []).forEach((l, i) => {
          run.seen.add(l.id);
          mergeListing(res, Object.assign({}, l, { src: 'fb', srcName: 'Facebook', srcDom: l.src === 'dom' }), { cityName: l.cityName || l.city, clat: c.lat, clng: c.lng, centerCC: c.cc, rank: c.step * 100 + i });
        });
      });
      putRes(run.sid, res);
      pageInfos.forEach((info) => onSiteResult(run.sid, info, false));
    }
    if (s.status.fb) { s.status.fb.areas = Math.min(run.fbCount, s.status.fb.total); if (run.fbRadius != null) s.status.fb.radius = run.fbRadius; }
    if (p.status === 'error' && p.error === 'not_logged_in') { s.status.fb.error = 'not logged in to Facebook in this browser'; run.fbDone = true; }
    if (p.status === 'done' || p.status === 'stopped') { run.fbDone = true; if (p.status === 'done' && s.status.fb) run.ok.add('fb'); }
    saveSearches();
    if (run.sid === openId && d.chunks && d.chunks.length) renderResults();
    renderProgress(); maybeFinish();
  }
  setInterval(() => {
    if (!run || run.fbDone) return;
    if (Date.now() - lastFbAt > 45000) { $('#resumeBtn').classList.remove('hidden'); renderProgress('Facebook window stopped responding — press “Resume Facebook”'); }
  }, 5000);
  function maybeFinish(force) {
    if (!run) return;
    if (!force && (!run.fbDone || run.siteDone < run.tasks.length)) return;
    const s = searches.find((x) => x.id === run.sid);
    const res = getRes(run.sid);
    // listings from a source that searched fine this time but didn't come back are probably sold or removed
    let gone = 0;
    Object.values(res).forEach((r) => {
      if (run.seen.has(r.id)) return;
      if (!r.gone && run.ok.has(r.src || 'fb')) { r.gone = true; r.goneAt = Date.now(); gone++; }
    });
    putRes(run.sid, res);
    if (s) { s.running = false; s.lastRun = Date.now(); s.count = Object.values(res).filter((r) => visibleIn(s, r)).length; s.newCount = Object.values(res).filter((r) => r.isNew && visibleIn(s, r)).length; saveSearches(); }
    const failed = s ? Object.values(s.status).filter((x) => x.error).map((x) => x.name) : [];
    if (s && s.status.fb && s.status.fb.radius != null && s.status.fb.radius < 500) failed.push(`Facebook only ${s.status.fb.radius} km — set your Marketplace radius to 500 km`);
    run = null; $('#resumeBtn').classList.add('hidden');
    renderAll(); runGeocode();
    toast(`Done — ${s ? s.count : 0} listings` + (gone ? ` · ${gone} no longer listed` : '') + (failed.length ? ` · couldn't read: ${failed.join(', ')}` : ''), failed.length ? 8000 : 4000);
  }
  function stopRun() {
    if (!run) return;
    if (run.fbJob) post({ type: 'stop', id: run.fbJob });
    run.ok = new Set(); maybeFinish(true); toast('Stopped. Results so far are kept.');
  }

  // ================================================================ filtering
  function reasonHidden(s, r) {
    const f = s.filters;
    if (hidden.has(r.id)) return 'hidden by you';
    if (r.cc === 'GB' || r.cur === 'GBP') return 'UK';
    if (r.cc && !s.countries.includes(r.cc)) return 'outside your countries';
    if (f.hideGone && (r.gone || r.sold || r.pending)) return 'sold or removed';
    if (!titleMatches(r.title, s.query, f.exact, r.desc)) return 'words not in title or description';
    if (f.minEur !== '' && r.eur != null && r.eur < +f.minEur) return 'under min price';
    if (f.maxEur !== '' && r.eur != null && r.eur > +f.maxEur) return 'over max price';
    if (+f.days && r.created && (Date.now() / 1000 - r.created) > +f.days * 86400) return 'too old';
    return null;
  }
  const visibleIn = (s, r) => !reasonHidden(s, r);
  function distOf(r) { return r.lat != null && G.home && G.home.lat != null ? haversine(G.home, r) : null; }
  function sorted(list) {
    const k = G.sort;
    const val = (r) => k === 'eur' || k === '-eur' ? (r.eur == null ? 1e12 : r.eur) : k === 'dist' ? (distOf(r) ?? 1e9) : k === 'new' ? -(r.created || (r.firstSeen || 0) / 1000) : (r.rank || 0);
    return list.sort((a, b) => (k === '-eur' ? val(b) - val(a) : val(a) - val(b)));
  }
  function currentListings() {
    const s = cur(); if (!s) return { shown: [], reasons: {} };
    const reasons = {}; const shown = [];
    Object.values(getRes(s.id)).forEach((r) => {
      if (G.source !== 'all' && (r.src || 'fb') !== G.source) return;
      let why = reasonHidden(s, r);
      if (showAll && !['UK', 'hidden by you'].includes(why)) why = null;
      if (why) reasons[why] = (reasons[why] || 0) + 1; else shown.push(r);
    });
    return { shown: sorted(shown), reasons };
  }

  // ================================================================ rendering
  function renderSearchList() {
    const box = $('#searchList');
    box.innerHTML = searches.length ? searches.map((s) => `
      <div class="sitem ${s.id === openId ? 'on' : ''}" data-sid="${s.id}">
        <div class="sq">${esc(s.query)}</div>
        <div class="smeta">${s.running ? '<span class="spin"></span> searching…' : (s.lastRun ? ago(s.lastRun / 1000) : 'not run yet')} · ${s.count || 0} listings${s.newCount ? ` <span class="badge">${s.newCount} new</span>` : ''}</div>
        <div class="sbtn"><button class="ghost sm" data-act="refresh" title="Search again">↻</button><button class="ghost sm" data-act="del" title="Delete this search">✕</button></div>
      </div>`).join('') : '<div class="muted small pad">Type something above and press Search. Every search is kept here until you delete it.</div>';
  }
  function renderPanel() {
    const s = cur();
    const ss = s || G.defaults;
    $('#panelTitle').textContent = s ? 'Settings for “' + s.query + '”' : 'Settings for new searches';
    $('#countries').innerHTML = Object.entries(GRID.regions).map(([reg, ccs]) => `<div class="region"><div class="rname">${reg}</div>${ccs.filter((cc) => GRID.names[cc]).map((cc) =>
      `<label class="chip ${ss.countries.includes(cc) ? 'on' : ''}" title="${esc(GRID.names[cc])}"><input type="checkbox" value="${cc}" ${ss.countries.includes(cc) ? 'checked' : ''}>${flag(cc)} ${cc}</label>`).join('')}</div>`).join('');
    $('#whereSum').textContent = ss.countries.length + ' countries';
    $('#extra').value = ss.extra || ''; $('#extraRow').classList.toggle('hidden', !s);
    $('#mode').value = ss.mode; $('#fbOn').checked = ss.fb; $('#sitesOn').checked = ss.sites; $('#vinted').value = ss.vinted || '';
    const f = ss.filters; $('#exact').checked = f.exact; $('#hideGone').checked = f.hideGone; $('#minEur').value = f.minEur; $('#maxEur').value = f.maxEur; $('#days').value = f.days;
    const fsum = []; if (f.minEur !== '') fsum.push('≥ €' + f.minEur); if (f.maxEur !== '') fsum.push('≤ €' + f.maxEur); if (+f.days) fsum.push(f.days + ' d'); if (!f.exact) fsum.push('loose words');
    $('#filterSum').textContent = fsum.join(' · ') || 'none';
    const n = centersFor(ss.countries, ss.mode).length;
    const terms = 1 + extraTerms(ss).length;
    const noFb = ss.countries.filter((cc) => (GRID.noFacebook || []).includes(cc));
    $('#fbInfo').textContent = ss.fb ? `${n} areas of 500 km inside the chosen countries${terms > 1 ? ' × ' + terms + ' terms' : ''} · about ${Math.max(1, Math.ceil(n * terms * 4 / 60))} min · runs in one small window` + (noFb.length ? ` · Facebook Marketplace has no locations in ${noFb.join(', ')}` : '') : 'off';
    const srcs = Object.keys(SOURCES).filter((k) => { const x = SOURCES[k]; return x.vinted ? !!ss.vinted : x.needs ? ss.countries.includes(x.needs) : ss.countries.includes(x.cc); });
    $('#siteBoxes').innerHTML = srcs.length ? srcs.map((k) => `<label class="chip ${ss.off.includes(k) ? '' : 'on'}"><input type="checkbox" data-site="${k}" ${ss.off.includes(k) ? '' : 'checked'}>${esc(SOURCES[k].name)}</label>`).join('') : '<span class="muted small">No other sites for these countries.</span>';
    $('#siteBoxes').classList.toggle('dim', !ss.sites);
    $('#srcSum').textContent = [ss.fb ? 'Facebook' : null, ss.sites ? sourcesFor(ss).length + ' sites' : null].filter(Boolean).join(' + ') || 'none';
    $('#makeDefault').classList.toggle('hidden', !s);
    renderOtherLinks();
  }
  function renderOtherLinks() {
    const s = cur(); const q = s ? (parseQuery(s.query).searchText || s.query) : $('#q').value.trim();
    const e = encodeURIComponent(q);
    const links = [['Facebook', `https://www.facebook.com/marketplace/search/?query=${e}`], ['Bolha', `https://www.bolha.com/search/?keywords=${e}`], ['Njuškalo', `https://www.njuskalo.hr/search/?keywords=${e}`], ['willhaben', `https://www.willhaben.at/iad/kaufen-und-verkaufen/marktplatz?keyword=${e}`], ['Kleinanzeigen', `https://www.kleinanzeigen.de/s-${encodeURIComponent(q.replace(/\s+/g, '-'))}/k0`], ['Subito', `https://www.subito.it/annunci-italia/vendita/usato/?q=${e}`], ['Vinted', `https://www.vinted.si/catalog?search_text=${e}`], ['eBay', `https://www.ebay.de/sch/i.html?_nkw=${e}&LH_ItemCondition=3000`]];
    $('#otherSites').innerHTML = q ? links.map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener">${n}</a>`).join('') : '<span class="muted small">Type a search to get links.</span>';
  }
  function renderStatus() {
    const s = cur(); const box = $('#statusLine');
    if (!s || !Object.keys(s.status || {}).length) { box.innerHTML = ''; return; }
    const res = getRes(s.id);
    const parts = Object.entries(s.status).map(([k, st]) => {
      const all = Object.values(res).filter((r) => (r.src || 'fb') === k && !r.gone).length;
      const matched = Object.values(res).filter((r) => (r.src || 'fb') === k && visibleIn(s, r)).length;
      const radiusLow = k === 'fb' && st.radius != null && st.radius < 500;
      const tip = radiusLow ? `Facebook searched only ${st.radius} km around each area, because that is the radius in your Facebook Marketplace location setting. Open Facebook Marketplace → Location → Radius → 500 km, then refresh.` : st.error ? `${st.name}: ${st.error}${st.pageTitle ? ' — the page said: “' + st.pageTitle + '”' : ''}` : `${st.name}: ${all} listings found, ${matched} match`;
      const running = k === 'fb' && s.running && st.total ? ` (${st.areas || 0}/${st.total})` : '';
      const label = `${st.name}${running} ${st.error ? '⚠︎' : matched}${radiusLow ? ' · only ' + st.radius + ' km ⚠︎' : ''}`;
      const href = k === 'fb' ? `https://www.facebook.com/marketplace/search/?query=${encodeURIComponent(parseQuery(s.query).searchText)}` : st.url;
      return `<span class="stat ${st.error || radiusLow ? 'err' : matched ? 'hit' : ''} ${G.source === k ? 'sel' : ''}" data-src="${k}" title="${esc(tip)}">${esc(label)}<a href="${esc(href)}" target="_blank" rel="noopener" title="Open this search on the site">↗</a></span>`;
    });
    box.innerHTML = parts.join('') + (G.source !== 'all' ? ' <button class="ghost sm" id="srcAll">all sources</button>' : '');
  }
  function card(r, opts = {}) {
    const d = distOf(r);
    const eur = r.eur != null && r.cur !== 'EUR' ? ` <span class="muted">≈ €${Math.round(r.eur)}</span>` : '';
    const link = r.url || fbItemUrl(r.id);
    return `<article class="card ${r.isNew ? 'new' : ''}" data-id="${esc(r.id)}" data-sid="${esc(opts.sid || '')}">
      <a class="thumb" href="${esc(link)}" target="_blank" rel="noopener">${r.img ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(r.img)}" alt="">` : '<div class="noimg">no photo</div>'}</a>
      <div class="info">
        <div class="price">${esc(r.priceText || '—')}${eur}${r.isNew ? ' <span class="badge">new</span>' : ''}${r.gone ? ' <span class="badge gray">no longer listed</span>' : ''}${r.sold ? ' <span class="badge gray">sold</span>' : ''}${r.pending ? ' <span class="badge gray">reserved</span>' : ''}</div>
        <a class="title" href="${esc(link)}" target="_blank" rel="noopener">${esc(r.title)}</a>
        <div class="meta"><span class="src ${!r.src || r.src === 'fb' ? 'fb' : ''}">${esc(r.srcName || 'Facebook')}</span> ${flag(r.cc || r.centerCC)} ${esc(r.cityName || r.city || '')}${d != null ? ` · ${Math.round(d)} km` : ''}${r.created ? ' · ' + ago(r.created) : ''}</div>
        <div class="actions">
          <button data-act="msg" class="primary sm">✉︎ Message</button>
          <button data-act="star" class="ghost sm" title="Keep in Saved items">${starred[r.id] ? '★' : '☆'}</button>
          ${opts.saved ? '<button data-act="unstar" class="ghost sm">Remove</button>' : '<button data-act="hide" class="ghost sm" title="Hide this listing">Hide</button>'}
          <button data-act="locate" class="ghost sm" title="Show on map">⌖</button>
        </div>
      </div></article>`;
  }
  function renderResults() {
    const s = cur();
    $('#curTitle').textContent = s ? s.query : 'No search open';
    $('#curMeta').textContent = s ? (s.running ? 'searching…' : s.lastRun ? 'updated ' + ago(s.lastRun / 1000) : 'not searched yet') : '';
    $('#refreshBtn').classList.toggle('hidden', !s);
    const { shown, reasons } = currentListings();
    const hiddenN = Object.values(reasons).reduce((a, b) => a + b, 0);
    $('#filterInfo').innerHTML = s ? `<b>${shown.length}</b> shown` + (hiddenN ? ` · ${hiddenN} hidden (` + Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${esc(k)}`).join(', ') + ')' + (showAll ? ' · <a href="#" id="applyFilters">hide them again</a>' : ' · <a href="#" id="showAllBtn">show them anyway</a>') : '') : '';
    $('#list').innerHTML = !s ? '<div class="empty">Search for something above. Radar searches Facebook Marketplace (500 km around each area) and the main second-hand site of every country you pick, and keeps each search in the list on the left until you delete it.</div>'
      : shown.length ? shown.map((r) => card(r, { sid: s.id })).join('')
        : `<div class="empty">${s.running ? 'Searching…' : Object.keys(s.status || {}).length ? 'No matching listings. The line above shows what each site returned — hover a site for details, ↗ opens the same search on that site.' : 'Press Search (↻) to run this search.'}</div>`;
    renderStatus(); renderMap(shown);
  }
  function renderSaved() {
    const list = Object.values(starred).sort((a, b) => (b.starredAt || 0) - (a.starredAt || 0));
    $('#cntSaved').textContent = list.length;
    $('#savedList').innerHTML = list.length ? list.map((r) => card(r, { saved: true })).join('') : '<div class="empty">Star listings to keep them here.</div>';
  }
  function renderProgress(label) {
    if (!run) { $('#progress').classList.add('hidden'); renderSearchList(); return; }
    const total = run.steps.length + run.tasks.length, done = run.fbCount + run.siteDone;
    $('#progress').classList.remove('hidden');
    $('#progFill').style.width = (total ? 100 * done / total : 0) + '%';
    const parts = []; if (run.steps.length) parts.push(`search window ${run.fbCount}/${run.steps.length} pages`); if (run.tasks.length) parts.push(`background sites ${run.siteDone}/${run.tasks.length}`);
    $('#progText').textContent = parts.join(' · ') + (label ? ' · ' + label : '');
    renderSearchList();
  }
  function renderAll() { renderSearchList(); renderPanel(); renderResults(); renderSaved(); renderProgress(); }

  // ================================================================ map
  let map, cluster, areas, markersById = {};
  function initMap() {
    if (!window.L) { $('#mapWrap').innerHTML = '<div class="empty">Map could not load.</div>'; return; }
    map = L.map('map', { worldCopyJump: true }).setView([50, 12], 4);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
    cluster = L.markerClusterGroup({ maxClusterRadius: 40 }); map.addLayer(cluster); areas = L.layerGroup();
  }
  function renderMap(list) {
    if (!map) return;
    cluster.clearLayers(); markersById = {};
    list.forEach((r) => {
      if (r.lat == null) return;
      const m = L.circleMarker([r.lat, r.lng], { radius: 8, weight: 2, color: '#fff', fillColor: r.isNew ? '#16a34a' : '#2563eb', fillOpacity: 0.95 });
      m.bindTooltip(esc((r.priceText || '') + ' · ' + r.title));
      m.bindPopup(`<div class="pop">${r.img ? `<img referrerpolicy="no-referrer" src="${esc(r.img)}">` : ''}<b>${esc(r.priceText)}</b><br>${esc(r.title)}<br><span class="muted">${esc(r.srcName || 'Facebook')} · ${esc(r.cityName || r.city || '')}</span><br><a href="${esc(r.url || fbItemUrl(r.id))}" target="_blank" rel="noopener">Open listing</a></div>`);
      m.on('click', () => { const el = $(`#list .card[data-id="${CSS.escape(r.id)}"]`); if (el) { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200); } });
      markersById[r.id] = m; cluster.addLayer(m);
    });
    if (!map._home && G.home.lat != null) map._home = L.circleMarker([G.home.lat, G.home.lng], { radius: 7, color: '#dc2626', fillOpacity: 1 }).bindTooltip('Home').addTo(map);
    areas.clearLayers();
    const s = cur();
    if (G.showAreas && s && s.fb) { centersFor(s.countries, s.mode).forEach((c) => L.circle([c.lat, c.lng], { radius: 500000, color: '#2563eb', weight: 1, fillOpacity: 0.04 }).bindTooltip(c.name).addTo(areas)); areas.addTo(map); } else map.removeLayer(areas);
  }

  // ================================================================ geocoding (Photon / OpenStreetMap)
  let geoBusy = false, geoAgain = false;
  const geoKey = (r) => norm((r.cityName || r.city) + ' ' + (r.state || '')) + '|' + (r.cc || r.centerCC || '');
  async function runGeocode() {
    if (geoBusy) { geoAgain = true; return; } geoBusy = true; geoAgain = false;
    try {
      for (const s of searches) {
        const todo = Object.values(getRes(s.id)).filter((r) => r.lat == null && (r.city || r.cityName));
        if (!todo.length) continue;
        const keys = [...new Set(todo.map(geoKey))].filter((k) => !(k in geo));
        for (let i = 0; i < keys.length; i += 4) {
          await Promise.all(keys.slice(i, i + 4).map(async (k) => {
            const r = todo.find((x) => geoKey(x) === k);
            const q = (r.cityName || r.city) + (r.state && !/,/.test(r.cityName || '') ? ', ' + r.state : '');
            const bias = r.clat != null ? `&lat=${r.clat}&lon=${r.clng}&location_bias_scale=0.5` : '';
            try {
              const j = await (await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=1${bias}&layer=city&layer=district&layer=locality&layer=county`)).json();
              const f = j.features && j.features[0];
              geo[k] = f ? { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], cc: (f.properties.countrycode || '').toUpperCase() } : null;
            } catch (e) { /* network */ }
          }));
        }
        LS.set('geo', geo);
        if (run && run.sid === s.id) continue; // the running search writes its own results
        const fresh = getRes(s.id);
        Object.values(fresh).forEach((r) => { if (r.lat != null) return; const g = geo[geoKey(r)]; if (g) { r.lat = g.lat; r.lng = g.lng; r.cc = r.cc || g.cc; } });
        putRes(s.id, fresh);
        if (s.id === openId) renderResults();
      }
    } finally { geoBusy = false; if (geoAgain) setTimeout(runGeocode, 50); }
  }

  // ================================================================ events
  $('#searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#q').value.trim(); if (!q) { $('#q').focus(); return; }
    let s = searches.find((x) => x.query.toLowerCase() === q.toLowerCase());
    if (!s) s = newSearch(q);
    else { searches = [s].concat(searches.filter((x) => x !== s)); saveSearches(); }
    openSearch(s.id); showView('results'); runSearch(s.id);
  });
  $('#refreshBtn').onclick = () => { const s = cur(); if (s) runSearch(s.id); };
  $('#stopBtn').onclick = stopRun;
  $('#resumeBtn').onclick = () => { if (run && run.fbJob) { openFbWindow(run.fbJob, run.fbCount); $('#resumeBtn').classList.add('hidden'); } };
  $('#newSearchBtn').onclick = () => { openId = null; LS.set('open', null); $('#q').value = ''; $('#q').focus(); renderAll(); };
  $('#searchList').addEventListener('click', (e) => {
    const item = e.target.closest('.sitem'); if (!item) return;
    const sid = item.dataset.sid; const btn = e.target.closest('button'); const act = btn && btn.dataset.act;
    if (act === 'del') {
      if (btn.dataset.armed) deleteSearch(sid);
      else { btn.dataset.armed = '1'; btn.textContent = 'delete?'; btn.classList.add('danger'); setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = '✕'; btn.classList.remove('danger'); } }, 3000); }
      return;
    }
    openSearch(sid); showView('results');
    if (act === 'refresh') runSearch(sid);
  });
  // the settings panel edits the open search (or the defaults for new searches)
  const editTarget = () => cur() || G.defaults;
  const saveTarget = () => { if (cur()) saveSearches(); else saveG(); };
  function panelChanged() { saveTarget(); renderPanel(); renderResults(); renderSearchList(); }
  $('#countries').addEventListener('change', () => { editTarget().countries = $$('#countries input:checked').map((x) => x.value); panelChanged(); });
  $$('.presets button').forEach((b) => b.addEventListener('click', () => {
    const t = editTarget(); const p = b.dataset.preset;
    if (p === 'eu') t.countries = GRID.eu.filter((cc) => GRID.names[cc]);
    if (p === 'all') t.countries = ALL_CC.slice();
    if (p === 'near') t.countries = ALL_CC.filter((cc) => (GRID.countries[cc] || []).some((n) => CENTERS[n] && haversine(G.home, CENTERS[n]) < 750));
    if (p === 'none') t.countries = [];
    panelChanged();
  }));
  $('#mode').addEventListener('change', (e) => { editTarget().mode = e.target.value; panelChanged(); });
  $('#extra').addEventListener('change', (e) => { editTarget().extra = e.target.value; saveTarget(); renderPanel(); });
  $('#vinted').addEventListener('change', (e) => { editTarget().vinted = e.target.value; panelChanged(); });
  $('#fbOn').addEventListener('change', (e) => { editTarget().fb = e.target.checked; panelChanged(); });
  $('#sitesOn').addEventListener('change', (e) => { editTarget().sites = e.target.checked; panelChanged(); });
  $('#exact').addEventListener('change', (e) => { editTarget().filters.exact = e.target.checked; panelChanged(); });
  $('#hideGone').addEventListener('change', (e) => { editTarget().filters.hideGone = e.target.checked; panelChanged(); });
  ['minEur', 'maxEur'].forEach((id) => $('#' + id).addEventListener('input', (e) => { editTarget().filters[id] = e.target.value; saveTarget(); renderResults(); renderSearchList(); }));
  $('#days').addEventListener('change', (e) => { editTarget().filters.days = e.target.value; panelChanged(); });
  $('#siteBoxes').addEventListener('change', (e) => { const k = e.target.dataset.site; if (!k) return; const t = editTarget(); t.off = e.target.checked ? t.off.filter((x) => x !== k) : t.off.concat(k); panelChanged(); });
  $('#makeDefault').onclick = () => { const s = cur(); if (!s) return; G.defaults = JSON.parse(JSON.stringify({ countries: s.countries, mode: s.mode, fb: s.fb, sites: s.sites, vinted: s.vinted, off: s.off, filters: s.filters })); saveG(); toast('New searches will start with these settings'); };
  $('#sort').addEventListener('change', (e) => { G.sort = e.target.value; saveG(); renderResults(); });
  $('#showAreas').addEventListener('change', (e) => { G.showAreas = e.target.checked; saveG(); renderResults(); });
  document.addEventListener('click', (e) => {
    if (e.target.id === 'showAllBtn') { e.preventDefault(); showAll = true; renderResults(); }
    if (e.target.id === 'applyFilters') { e.preventDefault(); showAll = false; renderResults(); }
    if (e.target.id === 'srcAll') { G.source = 'all'; saveG(); renderResults(); }
    const st = e.target.closest('.stat');
    if (st && !e.target.closest('a')) { G.source = G.source === st.dataset.src ? 'all' : st.dataset.src; saveG(); renderResults(); }
  });
  // card actions
  function findListing(id, sid) { if (sid) { const r = getRes(sid)[id]; if (r) return r; } return starred[id] || (cur() && getRes(cur().id)[id]); }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b || !b.closest('.card')) return;
    const c = b.closest('.card'); const id = c.dataset.id; const r = findListing(id, c.dataset.sid); if (!r) return;
    const act = b.dataset.act;
    if (act === 'msg') openMessage(r);
    if (act === 'star') { if (starred[id]) delete starred[id]; else starred[id] = Object.assign({}, r, { starredAt: Date.now() }); LS.set('starred', starred); renderResults(); renderSaved(); }
    if (act === 'unstar') { delete starred[id]; LS.set('starred', starred); renderSaved(); renderResults(); }
    if (act === 'hide') { hidden.add(id); LS.set('hidden', [...hidden]); renderResults(); }
    if (act === 'locate') { const m = markersById[id]; if (m && map) { showView('results'); document.body.classList.add('showmap'); cluster.zoomToShowLayer(m, () => m.openPopup()); } else toast('No map position for this one yet'); }
  });
  // messages
  let modalItem = null;
  const langFor = (r) => CC_LANG[r.cc || r.centerCC] || 'en';
  const fillTpl = (tpl, r) => tpl.replace(/\{title\}/g, r.title).replace(/\{price\}/g, r.priceText || '').replace(/\{shipto\}/g, G.shipTo || 'Slovenia').replace(/\{name\}/g, G.sigName || '').trim();
  function openMessage(r) {
    modalItem = r; const lang = langFor(r);
    $('#mLang').innerHTML = Object.keys(TPL).map((k) => `<option value="${k}" ${k === lang ? 'selected' : ''}>${window.FRS_LANG_NAMES[k]}</option>`).join('');
    const set = () => { const l = $('#mLang').value; $('#mText').value = fillTpl(G.templates[l] || TPL[l], r); };
    $('#mLang').onchange = set; set();
    const isFb = !r.src || r.src === 'fb';
    $('#mTitle').textContent = 'Message: ' + r.title;
    $('#mOpen').textContent = isFb ? 'Open & fill on Facebook' : 'Copy & open on ' + r.srcName;
    $('#mHint').textContent = isFb ? 'Opens the listing on Facebook and fills in the message. You check it and press Send yourself.' : 'Copies the message and opens the listing. Paste it into the seller contact form there.';
    $('#modal').classList.remove('hidden');
  }
  $('#mCancel').onclick = () => $('#modal').classList.add('hidden');
  $('#mCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#mText').value); toast('Copied'); } catch (e) { toast('Copy failed — select the text manually'); } };
  $('#mOpen').onclick = async () => {
    const r = modalItem; const isFb = !r.src || r.src === 'fb';
    if (!isFb) { try { await navigator.clipboard.writeText($('#mText').value); } catch (e) { /* ignore */ } window.open(r.url, '_blank'); toast('Message copied — paste it on ' + r.srcName); }
    else window.open(fbItemUrl(r.id) + '#frsmsg=' + b64url($('#mText').value), '_blank');
    $('#modal').classList.add('hidden');
  };
  // toolbar
  $('#exportCsv').onclick = () => {
    const rows = [['title', 'price', 'eur', 'city', 'country', 'km_from_home', 'listed', 'source', 'url']].concat(currentListings().shown.map((r) => [r.title, r.priceText, r.eur != null ? Math.round(r.eur) : '', r.cityName || r.city, r.cc || r.centerCC || '', distOf(r) != null ? Math.round(distOf(r)) : '', r.created ? new Date(r.created * 1000).toISOString().slice(0, 10) : '', r.srcName || 'Facebook', r.url || fbItemUrl(r.id)]));
    const csv = rows.map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = 'marketplace-radar.csv'; a.click();
  };
  $('#toggleMap').onclick = () => { document.body.classList.toggle('showmap'); setTimeout(() => map && map.invalidateSize(), 50); };
  $('#togglePanel').onclick = () => document.body.classList.toggle('showpanel');
  function showView(v) {
    $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    $$('.view').forEach((s) => s.classList.toggle('hidden', s.id !== 'view-' + v));
    if (v === 'results' && map) setTimeout(() => map.invalidateSize(), 30);
  }
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
  $$('details[data-k]').forEach((d) => { const st = LS.get('fold:' + d.dataset.k, null); if (st != null) d.open = st; d.addEventListener('toggle', () => LS.set('fold:' + d.dataset.k, d.open)); });
  // settings page
  function renderSettings() {
    $('#homeName').value = G.home.name || ''; $('#shipTo').value = G.shipTo || ''; $('#sigName').value = G.sigName || '';
    $('#homeCoords').textContent = G.home.lat != null ? `${G.home.lat.toFixed(3)}, ${G.home.lng.toFixed(3)}` : 'not found';
    $('#tplEditor').innerHTML = Object.keys(TPL).map((k) => `<label class="tpl"><span>${window.FRS_LANG_NAMES[k]}</span><textarea data-lang="${k}" rows="2">${esc(G.templates[k] || TPL[k])}</textarea></label>`).join('');
  }
  $('#tplEditor').addEventListener('input', (e) => { const l = e.target.dataset.lang; if (l) { G.templates[l] = e.target.value; saveG(); } });
  $('#shipTo').addEventListener('input', (e) => { G.shipTo = e.target.value; saveG(); });
  $('#sigName').addEventListener('input', (e) => { G.sigName = e.target.value; saveG(); });
  $('#homeName').addEventListener('change', async (e) => {
    const q = e.target.value.trim(); if (!q) return;
    try { const f = (await (await fetch('https://photon.komoot.io/api/?limit=1&q=' + encodeURIComponent(q))).json()).features[0]; G.home = { name: q, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] }; saveG(); renderSettings(); renderResults(); toast('Home set'); } catch (err) { toast('Could not find that place'); }
  });
  $('#wipeBtn').onclick = (e) => { const b = e.target; if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Press again to delete everything'; return; } Object.keys(localStorage).filter((k) => k.startsWith(P) || k.startsWith('frs:')).forEach((k) => localStorage.removeItem(k)); location.reload(); };
  // another Radar tab changed something: pick it up
  window.addEventListener('storage', (e) => {
    if (!e.key || !e.key.startsWith(P)) return;
    if (e.key === P + 'searches' && !run) searches = LS.get('searches', []);
    if (e.key === P + 'starred') starred = LS.get('starred', {});
    if (!run) renderAll();
  });

  // ================================================================ boot
  renderSettings(); initMap();
  $('#sort').value = G.sort; $('#showAreas').checked = !!G.showAreas;
  if (!cur() && searches[0]) openId = searches[0].id;
  if (cur()) $('#q').value = cur().query;
  if (searches.some((s) => s.running)) { searches.forEach((s) => { s.running = false; }); saveSearches(); }
  renderAll(); showView('results');
  loadRates().then(() => { if (cur()) renderResults(); });
  const hello = () => post({ type: 'hello' }); hello(); setTimeout(() => { if (!helper) hello(); }, 700); setTimeout(renderHelperNote, 1500);
  runGeocode();
  window.__FRS_APP = { parseQuery, titleMatches, centersFor, sourcesFor, searches: () => searches, getRes, helperFetch, runSource, reasonHidden };
})();
