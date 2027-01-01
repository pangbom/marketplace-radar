// ==UserScript==
// @name         Marketplace Radar helper
// @namespace    https://pangbom.github.io/marketplace-radar/
// @version      2.4.0
// @description  Lets the Marketplace Radar web app search Facebook Marketplace and 20+ European second-hand sites from your own browser (fetches their public search pages), and pre-fills messages to sellers.
// @author       pangbom
// @match        https://www.facebook.com/*
// @match        https://web.facebook.com/*
// @match        https://www.leboncoin.fr/*
// @include      https://www.vinted.*/*
// @match        https://pangbom.github.io/marketplace-radar/*
// @match        https://fynd.johannes-bergfors.workers.dev/*
// @match        http://localhost/*
// @match        http://127.0.0.1/*
// @grant        GM.getValue
// @grant        GM.xmlHttpRequest
// @grant        GM_xmlhttpRequest
// @connect      www.bolha.com
// @connect      www.njuskalo.hr
// @connect      www.willhaben.at
// @connect      www.kleinanzeigen.de
// @connect      www.subito.it
// @connect      www.marktplaats.nl
// @connect      www.2dehands.be
// @connect      api.wallapop.com
// @connect      www.olx.pl
// @connect      www.olx.ro
// @connect      www.olx.bg
// @connect      www.olx.pt
// @connect      www.bazos.cz
// @connect      www.bazos.sk
// @connect      www.blocket.se
// @connect      www.finn.no
// @connect      www.dba.dk
// @connect      www.tori.fi
// @connect      www.jofogas.hu
// @connect      www.leboncoin.fr
// @connect      www.ebay.de
// @connect      www.vinted.de
// @connect      www.vinted.si
// @connect      www.vinted.lv
// @connect      www.vinted.ee
// @connect      www.vinted.fr
// @connect      www.vinted.it
// @connect      www.vinted.es
// @connect      www.vinted.pl
// @connect      www.vinted.nl
// @connect      www.vinted.be
// @connect      www.vinted.at
// @connect      www.vinted.cz
// @connect      www.vinted.sk
// @connect      www.vinted.lt
// @connect      www.vinted.lu
// @connect      www.vinted.pt
// @connect      www.vinted.se
// @connect      www.vinted.fi
// @connect      www.vinted.dk
// @connect      www.vinted.ro
// @connect      www.vinted.hu
// @connect      www.vinted.hr
// @connect      www.vinted.gr
// @connect      www.vinted.ie
// @connect      www.vinted.co.uk
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @run-at       document-end
// @noframes
// @downloadURL  https://pangbom.github.io/marketplace-radar/marketplace-radar.user.js
// @updateURL    https://pangbom.github.io/marketplace-radar/marketplace-radar.user.js
// ==/UserScript==

(function () {
  'use strict';
  const VERSION = '2.4.0';

  // ---------- storage shared between the app tab and the Facebook tab ----------
  const G = (typeof GM !== 'undefined' && GM && GM.getValue) ? GM : null;
  const store = {
    async get(k, d) {
      try {
        if (G) { const v = await G.getValue(k); return v === undefined ? d : v; }
        if (typeof GM_getValue === 'function') { const v = GM_getValue(k); return v === undefined ? d : v; }
      } catch (e) { /* ignore */ }
      return d;
    },
    async set(k, v) {
      if (G) return G.setValue(k, v);
      if (typeof GM_setValue === 'function') return GM_setValue(k, v);
    },
    async del(k) {
      try {
        if (G && G.deleteValue) return G.deleteValue(k);
        if (typeof GM_deleteValue === 'function') return GM_deleteValue(k);
      } catch (e) { /* ignore */ }
    },
  };
  // values are stored as JSON strings for maximum compatibility (Safari Userscripts)
  const jget = async (k, d) => { const v = await store.get(k, null); if (v == null) return d; try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return d; } };
  const jset = (k, v) => store.set(k, JSON.stringify(v));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const host = location.hostname;
  const isFB = /(^|\.)facebook\.com$/.test(host);

  // ======================================================================
  // Parsing helpers (pure; also used by tests)
  // ======================================================================
  function parseListingsFromJSONText(text) {
    let j; try { j = JSON.parse(text); } catch (e) { return []; }
    const out = [];
    (function walk(o) {
      if (!o || typeof o !== 'object') return;
      if (o.marketplace_listing_title && o.id && (o.listing_price || o.primary_listing_photo)) { out.push(normalizeListing(o)); return; }
      for (const k in o) walk(o[k]);
    })(j);
    return out;
  }
  // some titles arrive form-encoded ("FPV+Cinewhoop+mit+DJI")
  function cleanTitle(t) { t = String(t); return (t.includes('+') && !t.includes(' ')) ? t.replace(/\+/g, ' ') : t; }
  const PRICE_RE = /^(?:(?:€|£|\$|[A-Z]{3}|kr\.?|zł|Kč|Ft|lei|лв\.?)\s?\d[\d.,\s]*|\d[\d.,\s]*\s?(?:€|£|\$|[A-Z]{3}|kr\.?|zł|Kč|Ft|lei|лв\.?|,-))$/;
  const FREE_RE = /^(?:free|gratis|kostenlos|gratuit|zdarma|brezplačno|ilmainen)$/i;
  function normalizeListing(l) {
    const rg = (l.location && l.location.reverse_geocode) || {};
    const p = l.listing_price || {};
    const photo = l.primary_listing_photo && (l.primary_listing_photo.image ? l.primary_listing_photo.image.uri : l.primary_listing_photo.photo_image_url);
    return {
      id: String(l.id),
      title: cleanTitle(l.marketplace_listing_title || l.custom_title || ''),
      priceText: p.formatted_amount || '',
      amount: p.amount != null ? parseFloat(p.amount) : null,
      city: rg.city || (rg.city_page && rg.city_page.display_name) || '',
      state: rg.state || '',
      cityName: (rg.city_page && rg.city_page.display_name) || '',
      img: photo || '',
      sold: !!l.is_sold, pending: !!l.is_pending,
      created: l.creation_time || null,
      delivery: l.delivery_types || null,
      src: 'json',
    };
  }
  function parseTiles(doc) {
    const out = [];
    const seen = new Set();
    doc.querySelectorAll('a[href*="/marketplace/item/"]').forEach((a) => {
      const m = a.getAttribute('href').match(/\/marketplace\/item\/(\d+)/);
      if (!m || seen.has(m[1])) return;
      seen.add(m[1]);
      const lines = (a.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean);
      if (!lines.length) return;
      const isPrice = (s) => s.length < 25 && (PRICE_RE.test(s) || FREE_RE.test(s));
      let i = 0; const prices = [];
      while (i < lines.length && isPrice(lines[i])) prices.push(lines[i++]);
      const title = lines[i] || '';
      const loc = lines[i + 1] || '';
      const img = a.querySelector('img');
      out.push({ id: m[1], title: cleanTitle(title), priceText: prices[0] || '', amount: null, city: loc, state: '', cityName: loc,
        img: img ? img.src : '', sold: /sold|verkauft|venduto|vendu/i.test(lines.join(' ')), pending: false, created: null, delivery: null, src: 'dom' });
    });
    return out;
  }
  if (typeof window !== 'undefined') window.__FRS_PARSE = { parseListingsFromJSONText, parseTiles };

  // ======================================================================
  // FETCH PROXY — the app asks for a marketplace search page, the helper fetches it with
  // GM.xmlHttpRequest (no CORS limits, your own cookies) and hands back the raw text.
  // The app does the parsing, so a site that changes its pages can be fixed without updating this helper.
  // Only GET, only these sites, only their public search pages.
  // ======================================================================
  const ALLOW = [
    [/^www\.bolha\.com$/, /^\/search\//], [/^www\.njuskalo\.hr$/, /^\/search\//],
    [/^www\.willhaben\.at$/, /^\/iad\/kaufen-und-verkaufen\/marktplatz/], [/^www\.kleinanzeigen\.de$/, /^\/s-/],
    [/^www\.subito\.it$/, /^\/annunci-/], [/^www\.(marktplaats\.nl|2dehands\.be)$/, /^\/(lrp\/api\/search|q\/)/],
    [/^api\.wallapop\.com$/, /^\/api\/v3\/search/], [/^www\.olx\.(pl|ro|bg|pt)$/, /^\/(api\/v1\/offers\/|oferty|d\/oferte|ads|anuncios)/],
    [/^www\.bazos\.(cz|sk)$/, /^\/search\.php/], [/^www\.(blocket\.se|finn\.no|dba\.dk|tori\.fi)$/, /^\/recommerce\/forsale\/search/],
    [/^www\.jofogas\.hu$/, /^\/magyarorszag/], [/^www\.leboncoin\.fr$/, /^\/recherche/], [/^www\.ebay\.de$/, /^\/sch\//],
    [/^www\.vinted\.[a-z.]+$/, /^\/catalog/],
  ];
  function allowed(url) {
    try { const u = new URL(url); return u.protocol === 'https:' && ALLOW.some(([h, p]) => h.test(u.hostname) && p.test(u.pathname)); } catch (e) { return false; }
  }
  function gmFetch(url, headers) {
    return new Promise((resolve) => {
      const fn = (G && G.xmlHttpRequest) ? G.xmlHttpRequest.bind(G) : (typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : null);
      if (!fn) return resolve({ status: 0, text: '', error: 'no_gm_xhr' });
      try {
        fn({ method: 'GET', url, timeout: 25000,
          headers: Object.assign({ Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8', 'Accept-Language': navigator.language || 'en' }, headers || {}),
          onload: (r) => resolve({ status: r.status, text: r.responseText || '', finalUrl: r.finalUrl || url }),
          onerror: () => resolve({ status: 0, text: '', error: 'network' }),
          ontimeout: () => resolve({ status: 0, text: '', error: 'timeout' }) });
      } catch (e) { resolve({ status: 0, text: '', error: String(e) }); }
    });
  }

  // ======================================================================
  // APP SIDE (bridge)
  // ======================================================================
  function initBridge() {
    const post = (msg) => window.postMessage(Object.assign({ frs: true, from: 'helper' }, msg), '*');
    let active = null; // job id
    let sentChunks = new Set();
    let polling = false;

    async function poll() {
      if (polling) return; polling = true;
      while (active) {
        const id = active;
        const prog = await jget('prog:' + id, null);
        const total = prog ? prog.total : 0;
        const fresh = [];
        for (let i = 0; i < total; i++) {
          if (sentChunks.has(i)) continue;
          const c = await jget('res:' + id + ':' + i, null);
          if (c) { sentChunks.add(i); fresh.push(c); }
        }
        post({ type: 'progress', id, prog, chunks: fresh });
        if (prog && (prog.status === 'done' || prog.status === 'error' || prog.status === 'stopped') && sentChunks.size >= prog.done) {
          // clean up storage
          for (let i = 0; i < total; i++) await store.del('res:' + id + ':' + i);
          await store.del('prog:' + id); await store.del('stop:' + id); await store.del('sell:' + id);
          active = null; break;
        }
        await sleep(900);
      }
      polling = false;
    }

    window.addEventListener('message', async (ev) => {
      const d = ev.data;
      if (!d || !d.frs || d.from !== 'app') return;
      if (d.type === 'hello') post({ type: 'bridge', version: VERSION });
      if (d.type === 'start') {
        await jset('job:' + d.job.id, d.job);
        await jset('currentJob', d.job.id);
        await jset('prog:' + d.job.id, { status: 'waiting', done: 0, total: d.job.steps.length, t: Date.now() });
        active = d.job.id; sentChunks = new Set();
        post({ type: 'started', id: d.job.id });
        poll();
      }
      if (d.type === 'stop' && d.id) {
        await jset('stop:' + d.id, true);
        if (active === d.id) active = null;
        await store.del('currentJob'); await store.del('prog:' + d.id);
      }
      if (d.type === 'fetch') {
        const url = String(d.url || '');
        const res = allowed(url) ? await gmFetch(url, d.headers) : { status: 0, text: '', error: 'not_allowed' };
        post({ type: 'fetched', reqId: d.reqId, status: res.status, text: res.text, finalUrl: res.finalUrl, error: res.error });
      }
    });
    document.documentElement.setAttribute('data-frs-helper', VERSION);
    post({ type: 'bridge', version: VERSION });
    // resume a search that was running when this page was (re)loaded
    (async () => {
      const id = await jget('currentJob', null);
      if (!id || active) return;
      const prog = await jget('prog:' + id, null);
      const dead = !prog || ['done', 'stopped', 'error'].includes(prog.status) || Date.now() - (prog.t || 0) > 3 * 60000;
      if (dead) {
        // forget an old search instead of waiting for it forever
        for (let i = 0; i < ((prog && prog.total) || 0); i++) await store.del('res:' + id + ':' + i);
        await store.del('prog:' + id); await store.del('currentJob'); await store.del('job:' + id);
        return;
      }
      active = id; sentChunks = new Set();
      post({ type: 'resume', id, total: prog.total });
      poll();
    })();
  }

  // ======================================================================
  // FACEBOOK SIDE: worker + message prefill + launcher button
  // ======================================================================
  function buildStepUrl(s) {
    const u = new URL('https://www.facebook.com/marketplace/' + encodeURIComponent(s.loc) + '/search/');
    u.searchParams.set('query', s.q);
    u.searchParams.set('radius', String(s.radius || 500));
    u.searchParams.set('exact', 'false');
    if (s.sortBy) u.searchParams.set('sortBy', s.sortBy);
    if (s.days) u.searchParams.set('daysSinceListed', String(s.days));
    if (s.minPrice != null) u.searchParams.set('minPrice', String(s.minPrice));
    if (s.maxPrice != null) u.searchParams.set('maxPrice', String(s.maxPrice));
    return u.toString();
  }

  function banner(html, id) {
    let b = document.getElementById(id || 'frs-banner');
    if (!b) {
      b = document.createElement('div');
      b.id = id || 'frs-banner';
      b.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:12px;transform:translateX(-50%);background:#111827;color:#fff;font:14px/1.4 -apple-system,system-ui,sans-serif;padding:10px 14px;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.35);max-width:92vw;display:flex;gap:10px;align-items:center';
      document.body.appendChild(b);
    }
    b.innerHTML = html;
    return b;
  }

  function findListingsScript() {
    const scripts = document.querySelectorAll('script[type="application/json"]');
    for (const s of scripts) if (s.textContent.includes('marketplace_listing_title')) return s.textContent;
    return null;
  }

  // ---------------- the search window: one step per page load (Facebook areas, and pages of sites that need a real browser)
  async function goToStep(job, jobId, i) {
    const url = job.steps[i].url;
    await jset('expect', { host: new URL(url).host, job: jobId, idx: i, t: Date.now() });
    location.href = url + '#frsw=' + jobId + '&i=' + i;
  }
  async function collectFb(step, idx, job) {
    const result = { step: idx, name: step.name, cc: step.cc, q: step.q, lat: step.lat, lng: step.lng, listings: [], error: null, resolved: '' };
    if (/\/login|checkpoint/.test(location.pathname) || document.querySelector('form#login_form, input[name="pass"]')) { result.error = 'not_logged_in'; return result; }
    if (/\/marketplace\/category\//.test(location.pathname)) result.error = 'location_not_recognised';
    let jsonText = null; const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      jsonText = findListingsScript(); if (jsonText) break;
      if (/No listings found|Keine Angebote|Nessun annuncio|Aucune annonce|No se encontraron/i.test(document.body.innerText)) break;
      await sleep(400);
    }
    const byId = new Map();
    if (jsonText) parseListingsFromJSONText(jsonText).forEach((l) => byId.set(l.id, l));
    const addTiles = () => parseTiles(document).forEach((l) => { if (!byId.has(l.id)) byId.set(l.id, l); });
    addTiles();
    for (let p = 0; p < (job.deep || 0); p++) { if (!byId.size) break; window.scrollTo(0, document.body.scrollHeight); await sleep(1800 + Math.random() * 800); addTiles(); }
    result.listings = [...byId.values()];
    const lab = [...document.querySelectorAll('[role="button"][aria-label]')].map((b) => b.getAttribute('aria-label')).find((t) => /^Location:|Standort:|Posizione:|Lieu|Ubicación|Plats:|Lokalizacja/i.test(t));
    result.resolved = lab || '';
    // the radius Facebook really used (it comes from your Marketplace location setting, not from the link)
    for (const sc of document.querySelectorAll('script[type="application/json"]')) {
      const m = sc.textContent.match(/"filter_radius_km":(\d+)/); if (m) { result.radiusKm = +m[1]; break; }
    }
    return result;
  }
  // Vinted's own page data: price with fee and the seller's number for each ad
  function vintedItems() {
    const h = [...document.querySelectorAll('script')].map((x) => x.textContent).filter((x) => x.includes('productItem')).join('').replace(/\\"/g, '"');
    return h.split('"productItem":{').slice(1).map((c) => {
      const g = (x) => (c.match(x) || [])[1];
      return { id: g(/^"id":(\d+)/), u: g(/"user":\{"id":(\d+)/), t: g(/"title":"(.*?)","/), p: +g(/"price":\{"amount":"([\d.]+)/), tot: +g(/"totalItemPrice":\{"amount":"([\d.]+)/), biz: /"isBusiness":true/.test(c.slice(0, 3000)) };
    }).filter((x) => x.id && x.u);
  }
  // Beta: read the public bundle discount of a few sellers, slowly. Stops as soon as Vinted asks to slow down.
  async function collectSellers(step, idx, jobId) {
    const plain = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0142/g, 'l');
    const items = await jget('sell:' + jobId, []), skip = new Set(step.skip || []), todo = [], sellers = []; let limited = false;
    for (const x of items) { const t = plain(x.t); if (!x.biz && !skip.has(x.u) && !todo.includes(x.u) && (step.words || []).some((q) => q.every((w) => t.includes(w)))) todo.push(x.u); }
    for (const u of todo.slice(0, Math.min(step.max || 15, 20))) {
      try {
        const r = await fetch(location.origin + '/api/v2/users/' + u, { headers: { accept: 'application/json' } });
        if (r.status === 403 || r.status === 429) { limited = true; break; }
        if (r.ok) { const j = (await r.json()).user || {}, b = j.bundle_discount;
          sellers.push({ id: u, login: j.login, cc: j.country_code, n: j.item_count, rep: j.feedback_reputation, fc: j.feedback_count, d: b && b.enabled ? (b.discounts || []).map((x) => [x.minimal_item_count, Math.round(x.fraction * 100)]) : [] }); }
      } catch (e) { break; }
      await sleep(1600 + Math.random() * 1000);
    }
    await store.del('sell:' + jobId);
    return { step: idx, name: step.name, q: step.q, listings: [], sellers, limited, left: Math.max(0, todo.length - sellers.length), error: null };
  }
  async function collectPage(step, idx, jobId) {
    // wait until the site has rendered its results, then hand the page back to the app to read
    const ready = () => step.capture === 'next' ? document.getElementById('__NEXT_DATA__')
      : step.capture === 'vinted' ? (document.querySelector('[data-testid$="--description-title"]') || /no results|ni rezultatov|keine ergebnisse|aucun résultat/i.test(document.body.innerText)) : true;
    const t0 = Date.now(); while (Date.now() - t0 < 15000 && !ready()) await sleep(400);
    await sleep(800);
    let items = [];
    if (step.capture === 'vinted') { try { items = vintedItems(); } catch (e) { /* the page still works without */ } if (jobId && items.length) await jset('sell:' + jobId, (await jget('sell:' + jobId, [])).concat(items)); }
    let html;
    if (step.capture === 'next') { const el = document.getElementById('__NEXT_DATA__'); html = el ? '<script id="__NEXT_DATA__" type="application/json">' + el.textContent + '</script>' : ''; }
    else { const b = document.body.cloneNode(true); b.querySelectorAll('script,style,svg,noscript,iframe,link').forEach((x) => x.remove()); html = '<html><body>' + b.innerHTML + '</body></html>'; }
    return { step: idx, name: step.name, q: step.q, page: { key: step.key, html, items, url: location.href.split('#')[0], title: document.title }, listings: [], error: html ? null : 'empty_page' };
  }
  async function workerStep(jobId, idx) {
    let job = null; for (let i = 0; i < 20 && !(job = await jget('job:' + jobId, null)); i++) await sleep(500);
    if (!job) { banner('Marketplace Radar: this search is no longer running. You can close this window.'); return; }
    const total = job.steps.length;
    const stopped = async (i) => { await jset('prog:' + jobId, { status: 'stopped', done: i, total, t: Date.now() }); await store.del('expect'); banner('Marketplace Radar: stopped. You can close this window.'); };
    if (await jget('stop:' + jobId, false)) return stopped(idx);
    const step = job.steps[idx];
    banner(`<b>Marketplace Radar</b>&nbsp; “${escapeHtml(step.q)}” · ${escapeHtml(step.name)} &nbsp;(${idx + 1}/${total}) <button id="frs-stop" style="margin-left:8px;background:#ef4444;color:#fff;border:0;border-radius:6px;padding:4px 10px;cursor:pointer">Stop</button>`);
    const sb = document.getElementById('frs-stop'); if (sb) sb.onclick = async () => { await jset('stop:' + jobId, true); };
    await jset('prog:' + jobId, { status: 'running', done: idx, total, current: step.name, q: step.q, t: Date.now() });
    const result = step.type === 'sellers' ? await collectSellers(step, idx, jobId) : step.type === 'page' ? await collectPage(step, idx, jobId) : await collectFb(step, idx, job);
    await jset('res:' + jobId + ':' + idx, result);
    if (result.error === 'not_logged_in') {
      await jset('prog:' + jobId, { status: 'error', error: 'not_logged_in', done: idx + 1, total, t: Date.now() });
      banner('Marketplace Radar: please log in to Facebook in this browser, then search again.'); return;
    }
    const next = idx + 1;
    await jset('prog:' + jobId, { status: next >= total ? 'done' : 'running', done: next, total, current: step.name, q: step.q, t: Date.now() });
    if (next >= total) {
      await store.del('expect');
      banner('<b>Marketplace Radar</b>&nbsp; done — the results are in the Radar tab. This window closes itself.');
      setTimeout(() => { try { window.close(); } catch (e) { /* ignore */ } }, 2000);
      return;
    }
    await sleep(1000 + Math.random() * 1500);
    if (await jget('stop:' + jobId, false)) return stopped(next);
    goToStep(job, jobId, next);
  }
  async function initWorkerPage() {
    // a step page carries #frsw=<job>&i=<n>; if a site redirected and dropped it, "expect" (set just before navigating) tells us
    const h = location.hash.match(/frsw=([\w-]+)&i=(\d+)/);
    if (h) { history.replaceState(null, '', location.pathname + location.search); return workerStep(h[1], +h[2]); }
    const ex = await jget('expect', null);
    if (ex && ex.host === location.host && Date.now() - ex.t < 90000) {
      if (/session-refresh|captcha|challenge/i.test(location.pathname)) return; // the site is refreshing its session and will come back
      return workerStep(ex.job, ex.idx);
    }
    return false;
  }

  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  // ---- message prefill on an item page ----
  function b64urlDecode(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
    const bin = atob(s); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function setNativeValue(el, value) {
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      el.focus();
      document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, value);
    }
  }
  async function prefillMessage(text) {
    const showFallback = (why) => {
      const b = banner(`<span><b>Marketplace Radar</b> ${why}</span><button id="frs-copy" style="background:#2563eb;color:#fff;border:0;border-radius:6px;padding:4px 10px;cursor:pointer">Copy message</button><button id="frs-x" style="background:#374151;color:#fff;border:0;border-radius:6px;padding:4px 8px;cursor:pointer">✕</button>`, 'frs-msg');
      b.querySelector('#frs-copy').onclick = async () => { try { await navigator.clipboard.writeText(text); b.querySelector('#frs-copy').textContent = 'Copied ✓'; } catch (e) { prompt('Copy this message:', text); } };
      b.querySelector('#frs-x').onclick = () => b.remove();
    };
    const findBox = () => {
      const dlg = document.querySelector('[role="dialog"]');
      const scope = dlg || document;
      const tas = [...scope.querySelectorAll('textarea, [contenteditable="true"][role="textbox"]')].filter((e) => e.offsetParent !== null && !/search/i.test(e.getAttribute('aria-label') || ''));
      return tas[0] || null;
    };
    const t0 = Date.now();
    let clicked = false;
    while (Date.now() - t0 < 15000) {
      let box = findBox();
      if (box) {
        setNativeValue(box, text);
        box.style.outline = '3px solid #22c55e';
        banner('<b>Marketplace Radar</b>&nbsp; message filled in — check it and press Send yourself.', 'frs-msg');
        return;
      }
      if (!clicked) {
        const btn = [...document.querySelectorAll('[role="button"], button')].find((b) => {
          const t = ((b.getAttribute('aria-label') || '') + ' ' + (b.innerText || '')).trim();
          return /^(Message|Send seller a message|Message seller|Email seller|Send message|Nachricht|Verkäufer|Messaggio|Contatta|Envoyer un message|Contacter|Enviar mensaje|Skicka meddelande|Mejla säljaren|Wyślij wiadomość)/i.test(t);
        });
        if (btn) { btn.click(); clicked = true; }
      }
      await sleep(500);
    }
    showFallback('couldn’t find the message box. Copy the text and paste it in.');
  }

  function launcherButton() {
    if (document.getElementById('frs-launch')) return;
    const a = document.createElement('a');
    a.id = 'frs-launch';
    a.href = 'https://pangbom.github.io/marketplace-radar/';
    a.target = '_blank';
    a.textContent = '📡 Radar';
    a.title = 'Search all of Europe with Marketplace Radar';
    a.style.cssText = 'position:fixed;z-index:2147483646;right:16px;bottom:16px;background:#111827;color:#fff;font:600 13px -apple-system,system-ui,sans-serif;padding:8px 12px;border-radius:999px;text-decoration:none;box-shadow:0 4px 16px rgba(0,0,0,.3)';
    document.body.appendChild(a);
  }

  async function initFacebook() {
    const m = location.hash.match(/frsmsg=([\w-]+)/);
    if (m && /\/marketplace\/item\//.test(location.pathname)) {
      let text = ''; try { text = b64urlDecode(m[1]); } catch (e) { /* ignore */ }
      history.replaceState(null, '', location.pathname + location.search);
      if (text) prefillMessage(text);
    }
    if (/^\/marketplace/.test(location.pathname)) launcherButton();
  }

  const isApp = /^(pangbom\.github\.io|fynd\.johannes-bergfors\.workers\.dev|localhost|127\.0\.0\.1)$/.test(host);
  if (isApp) initBridge();
  else initWorkerPage().then((w) => { if (w === false && isFB) initFacebook(); });
})();
