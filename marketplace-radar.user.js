// ==UserScript==
// @name         Marketplace Radar helper
// @namespace    https://pangbom.github.io/marketplace-radar/
// @version      1.1.1
// @description  Lets the Marketplace Radar web app search Facebook Marketplace and 20+ European second-hand sites (Bolha, Njuškalo, willhaben, Kleinanzeigen, Subito, Vinted, Wallapop, OLX…) with your own browser, and pre-fills messages to sellers.
// @author       pangbom
// @match        https://www.facebook.com/*
// @match        https://web.facebook.com/*
// @match        https://pangbom.github.io/marketplace-radar/*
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
  const VERSION = '1.1.1';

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
  // OTHER MARKETPLACES — fetched in the background with GM.xmlHttpRequest
  // ======================================================================
  function gmFetch(url, headers) {
    return new Promise((resolve) => {
      const fn = (G && G.xmlHttpRequest) ? G.xmlHttpRequest.bind(G) : (typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : null);
      if (!fn) return resolve({ status: 0, text: '', error: 'no_gm_xhr' });
      try {
        fn({ method: 'GET', url, headers: Object.assign({ Accept: 'text/html,application/json;q=0.9,*/*;q=0.8' }, headers || {}), timeout: 25000,
          onload: (r) => resolve({ status: r.status, text: r.responseText || '', finalUrl: r.finalUrl || url }),
          onerror: () => resolve({ status: 0, text: '', error: 'network' }),
          ontimeout: () => resolve({ status: 0, text: '', error: 'timeout' }) });
      } catch (e) { resolve({ status: 0, text: '', error: String(e) }); }
    });
  }
  const parseHTML = (t) => new DOMParser().parseFromString(t, 'text/html');
  const nextData = (t) => { const m = t.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/); return m ? JSON.parse(m[1]) : null; };
  const findFirst = (o, test) => { let hit = null; (function w(x) { if (hit || !x || typeof x !== 'object') return; if (test(x)) { hit = x; return; } for (const k in x) w(x[k]); })(o); return hit; };
  const num = (s) => { if (s == null) return null; if (typeof s === 'number') return s; let t = String(s).replace(/[^\d.,]/g, ''); if (!t) return null; if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.'); const v = parseFloat(t); return isNaN(v) ? null : v; };
  const enc = encodeURIComponent;

  const SITES = {
    bolha: { name: 'Bolha', cc: 'SI', base: 'https://www.bolha.com', url: (q) => `https://www.bolha.com/search/?keywords=${enc(q)}`, parse: parseStyria },
    njuskalo: { name: 'Njuškalo', cc: 'HR', base: 'https://www.njuskalo.hr', url: (q) => `https://www.njuskalo.hr/search/?keywords=${enc(q)}`, parse: parseStyria },
    willhaben: { name: 'willhaben', cc: 'AT', url: (q) => `https://www.willhaben.at/iad/kaufen-und-verkaufen/marktplatz?keyword=${enc(q)}&rows=60`, parse: parseWillhaben },
    kleinanzeigen: { name: 'Kleinanzeigen', cc: 'DE', url: (q) => `https://www.kleinanzeigen.de/s-${enc(q.trim().replace(/\s+/g, '-'))}/k0`, parse: parseKleinanzeigen },
    subito: { name: 'Subito', cc: 'IT', url: (q) => `https://www.subito.it/annunci-italia/vendita/usato/?q=${enc(q)}`, parse: parseSubito },
    marktplaats: { name: 'Marktplaats', cc: 'NL', base: 'https://www.marktplaats.nl', url: (q) => `https://www.marktplaats.nl/lrp/api/search?query=${enc(q)}&limit=50&offset=0`, parse: parseMarktplaats },
    '2dehands': { name: '2dehands', cc: 'BE', base: 'https://www.2dehands.be', url: (q) => `https://www.2dehands.be/lrp/api/search?query=${enc(q)}&limit=50&offset=0`, parse: parseMarktplaats },
    wallapop: { name: 'Wallapop', cc: 'ES', url: (q) => `https://api.wallapop.com/api/v3/search?keywords=${enc(q)}&latitude=40.4168&longitude=-3.7038&source=search_box&order_by=most_relevance`, headers: { 'X-DeviceOS': '0', Accept: 'application/json' }, parse: parseWallapop },
    olxpl: { name: 'OLX.pl', cc: 'PL', url: (q) => `https://www.olx.pl/api/v1/offers/?offset=0&limit=50&query=${enc(q)}`, parse: parseOLX },
    olxro: { name: 'OLX.ro', cc: 'RO', url: (q) => `https://www.olx.ro/api/v1/offers/?offset=0&limit=50&query=${enc(q)}`, parse: parseOLX },
    olxbg: { name: 'OLX.bg', cc: 'BG', url: (q) => `https://www.olx.bg/api/v1/offers/?offset=0&limit=50&query=${enc(q)}`, parse: parseOLX },
    olxpt: { name: 'OLX.pt', cc: 'PT', url: (q) => `https://www.olx.pt/api/v1/offers/?offset=0&limit=50&query=${enc(q)}`, parse: parseOLX },
    bazoscz: { name: 'Bazoš.cz', cc: 'CZ', cur: 'CZK', url: (q) => `https://www.bazos.cz/search.php?hledat=${enc(q)}&rubriky=www&hlokalita=&humkreis=25&cenaod=&cenado=&Submit=Hledat&kitx=ano`, parse: parseBazos },
    bazossk: { name: 'Bazoš.sk', cc: 'SK', cur: 'EUR', url: (q) => `https://www.bazos.sk/search.php?hledat=${enc(q)}&rubriky=www&hlokalita=&humkreis=25&cenaod=&cenado=&Submit=H%C4%BEada%C5%A5&kitx=ano`, parse: parseBazos },
    blocket: { name: 'Blocket', cc: 'SE', url: (q) => `https://www.blocket.se/recommerce/forsale/search?q=${enc(q)}`, parse: parseRecommerce },
    finn: { name: 'FINN', cc: 'NO', url: (q) => `https://www.finn.no/recommerce/forsale/search?q=${enc(q)}`, parse: parseRecommerce },
    dba: { name: 'DBA', cc: 'DK', url: (q) => `https://www.dba.dk/recommerce/forsale/search?q=${enc(q)}`, parse: parseRecommerce },
    tori: { name: 'Tori', cc: 'FI', url: (q) => `https://www.tori.fi/recommerce/forsale/search?q=${enc(q)}`, parse: parseRecommerce },
    jofogas: { name: 'Jófogás', cc: 'HU', url: (q) => `https://www.jofogas.hu/magyarorszag?q=${enc(q)}`, parse: parseJofogas },
    leboncoin: { name: 'leboncoin', cc: 'FR', url: (q) => `https://www.leboncoin.fr/recherche?text=${enc(q)}`, parse: parseLeboncoin },
    ebay: { name: 'eBay.de', cc: null, url: (q) => `https://www.ebay.de/sch/i.html?_nkw=${enc(q)}&LH_ItemCondition=3000&_ipg=60`, parse: parseEbay },
  };
  ['si', 'de', 'fr', 'it', 'es', 'pl', 'nl', 'be', 'at', 'cz', 'sk', 'lt', 'lv', 'ee', 'lu', 'pt', 'se', 'fi', 'dk', 'ro', 'hu', 'hr', 'gr', 'ie', 'co.uk'].forEach((tld) => {
    const cc = tld === 'co.uk' ? 'GB' : tld.toUpperCase();
    // a Vinted domain shows every listing a buyer in that country can order, from all countries in its shipping group
    SITES['vinted' + cc] = { name: 'Vinted', cc: null, vinted: true, base: 'https://www.vinted.' + tld, url: (q) => `https://www.vinted.${tld}/catalog?search_text=${enc(q)}`, parse: parseVinted };
  });

  function parseStyria(t, s) {
    const m = t.match(/window\.__INITIAL_STATE__=(\{[\s\S]*?\});?<\/script>/); if (!m) return null;
    const st = JSON.parse(m[1]); const pd = (st.search && st.search.pageData) || {};
    return [...(pd.promotedListings || []), ...(pd.regularListings || [])].filter((x) => x && x.title).map((x) => ({
      id: String(x.id), title: x.title, priceText: x.priceFormatted || '', amount: num(x.priceFormatted), cur: 'EUR',
      city: String(x.location || '').split(' - ').pop(), img: x.image || '', url: s.base + x.url,
      created: x.createdAt ? Date.parse(x.createdAt) / 1000 : null }));
  }
  function parseWillhaben(t) {
    const j = nextData(t); if (!j) return null;
    const list = (((j.props || {}).pageProps || {}).searchResult || {}).advertSummaryList;
    return ((list && list.advertSummary) || []).map((a) => {
      const g = (n) => { const x = (a.attributes.attribute || []).find((y) => y.name === n); return x ? String(x.values[0] == null ? '' : x.values[0]) : ''; };
      const co = g('COORDINATES').split(',').map(Number);
      const img = a.advertImageList && a.advertImageList.advertImage && a.advertImageList.advertImage[0];
      return { id: String(a.id), title: g('HEADING') || a.description, priceText: g('PRICE_FOR_DISPLAY') || (g('PRICE') ? '€ ' + g('PRICE') : ''), amount: num(g('PRICE')), cur: 'EUR',
        city: g('LOCATION'), state: g('STATE'), lat: co.length === 2 && !isNaN(co[0]) ? co[0] : null, lng: co.length === 2 ? co[1] : null,
        img: img ? (img.mainImageUrl || img.thumbnailImageUrl) : '', url: 'https://www.willhaben.at/iad/' + g('SEO_URL'), created: g('PUBLISHED') ? +g('PUBLISHED') / 1000 : null };
    });
  }
  function parseKleinanzeigen(t) {
    const doc = parseHTML(t); const arts = [...doc.querySelectorAll('article[data-adid]')]; if (!arts.length && !/kleinanzeigen/i.test(t)) return null;
    return arts.map((a) => {
      let ld = {}; try { ld = JSON.parse((a.querySelector('script[type="application/ld+json"]') || {}).textContent || '{}'); } catch (e) { /* */ }
      const link = [...a.querySelectorAll('a[href^="/s-anzeige"]')].find((x) => x.textContent.trim());
      const leaves = [...a.querySelectorAll('p,span,div')].filter((e) => !e.children.length);
      const price = (leaves.find((e) => /€|VB|verschenken/i.test(e.textContent)) || {}).textContent || '';
      const loc = (leaves.find((e) => /^\d{5}\s/.test(e.textContent.trim())) || {}).textContent || '';
      const href = a.getAttribute('data-href') || (link && link.getAttribute('href')) || '';
      return { id: a.getAttribute('data-adid'), title: (link && link.textContent.trim()) || ld.title || '', priceText: price.trim(), amount: /verschenken/i.test(price) ? 0 : num(price), cur: 'EUR',
        city: loc.trim(), img: ld.contentUrl || ((a.querySelector('img') || {}).src || ''), url: 'https://www.kleinanzeigen.de' + href, created: null };
    }).filter((x) => x.id && x.title);
  }
  function parseSubito(t) {
    const j = nextData(t); if (!j) return null;
    const list = (((((j.props || {}).pageProps || {}).initialState || {}).items || {}).originalList) || [];
    return list.map((x) => x && (x.item || x)).filter((x) => x && x.subject).map((x) => {
      const pv = x.features && x.features['/price'] && x.features['/price'].values && x.features['/price'].values[0];
      const img = x.images && x.images[0] && x.images[0].cdnBaseUrl;
      return { id: String(x.urn), title: x.subject, priceText: pv ? pv.value : '', amount: pv ? num(pv.key) : null, cur: 'EUR',
        city: (x.geo && x.geo.town && x.geo.town.value) || '', state: (x.geo && x.geo.region && x.geo.region.value) || '',
        img: img ? img + '?rule=card-mobile-new-small-1x-auto' : '', url: (x.urls && x.urls.default) || '', created: x.date ? Date.parse(x.date.replace(' ', 'T')) / 1000 : null };
    });
  }
  function parseMarktplaats(t, s) {
    let j; try { j = JSON.parse(t); } catch (e) { return null; }
    return (j.listings || []).map((x) => {
      const p = x.priceInfo || {}; const pic = (x.pictures && x.pictures[0]) || {};
      let img = pic.mediumUrl || pic.url || (x.imageUrls && x.imageUrls[0]) || ''; if (img.startsWith('//')) img = 'https:' + img;
      const amt = p.priceCents ? p.priceCents / 100 : (p.priceType === 'FREE' ? 0 : null);
      return { id: String(x.itemId), title: x.title, priceText: amt != null ? '€' + amt : (p.priceType || '').replace(/_/g, ' ').toLowerCase(), amount: amt, cur: 'EUR',
        city: (x.location && x.location.cityName) || '', lat: x.location && x.location.latitude, lng: x.location && x.location.longitude,
        img, url: s.base + x.vipUrl, created: null };
    });
  }
  function parseWallapop(t) {
    let j; try { j = JSON.parse(t); } catch (e) { return null; }
    const items = (((j.data || {}).section || {}).payload || {}).items || [];
    return items.map((x) => ({ id: String(x.id), title: x.title, priceText: x.price ? x.price.amount + ' ' + (x.price.currency === 'EUR' ? '€' : x.price.currency) : '', amount: x.price ? x.price.amount : null, cur: (x.price && x.price.currency) || 'EUR',
      city: (x.location && x.location.city) || '', lat: x.location && x.location.latitude, lng: x.location && x.location.longitude, cc: x.location && x.location.country_code,
      img: (x.images && x.images[0] && x.images[0].urls && (x.images[0].urls.medium || x.images[0].urls.small)) || '', url: 'https://es.wallapop.com/item/' + x.web_slug,
      created: x.created_at ? x.created_at / 1000 : null, sold: !!(x.reserved && x.reserved.flag) }));
  }
  function parseOLX(t) {
    let j; try { j = JSON.parse(t); } catch (e) { return null; }
    return (j.data || []).map((x) => {
      const p = ((x.params || []).find((y) => y.key === 'price') || {}).value || {};
      const ph = x.photos && x.photos[0] && x.photos[0].link;
      return { id: String(x.id), title: x.title, priceText: p.label || '', amount: p.value != null ? p.value : null, cur: p.currency || null,
        city: (x.location && x.location.city && x.location.city.name) || '', state: (x.location && x.location.region && x.location.region.name) || '',
        lat: x.map && x.map.lat, lng: x.map && x.map.lon, img: ph ? ph.replace('{width}', '400').replace('{height}', '300') : '', url: x.url,
        created: x.created_time ? Date.parse(x.created_time) / 1000 : null };
    });
  }
  function parseBazos(t, s) {
    const doc = parseHTML(t); const rows = [...doc.querySelectorAll('div.inzeraty')]; if (!rows.length && !/bazo/i.test(t)) return null;
    return rows.map((r) => {
      const a = r.querySelector('h2 a'); const href = a ? a.getAttribute('href') : '';
      const id = (href.match(/inzerat\/(\d+)/) || [])[1];
      const lok = r.querySelector('.inzeratylok'); const city = lok ? lok.innerHTML.split(/<br\s*\/?>/i)[0].replace(/<[^>]+>/g, '').trim() : '';
      const price = ((r.querySelector('.inzeratycena') || {}).textContent || '').trim();
      const d = (((r.querySelector('.velikost10') || {}).textContent || '').match(/(\d{1,2})\.(\d{1,2})\.\s?(\d{4})/));
      return { id, title: a ? a.textContent.trim() : '', priceText: price, amount: num(price), cur: s.cur, city,
        img: ((r.querySelector('img') || {}).getAttribute ? r.querySelector('img').getAttribute('src') : '') || '', url: href.startsWith('http') ? href : s.url('').split('/search')[0] + href,
        created: d ? Date.UTC(+d[3], +d[2] - 1, +d[1]) / 1000 : null };
    }).filter((x) => x.id);
  }
  function parseRecommerce(t) {
    const m = t.match(/<script type="application\/json" data-react-query-state>([\s\S]*?)<\/script>/); if (!m) return null;
    const bin = atob(m[1].trim()); const j = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    const holder = findFirst(j, (x) => Array.isArray(x.docs)); const docs = holder ? holder.docs : [];
    return docs.filter((d) => d && d.heading).map((d) => ({ id: String(d.ad_id || d.id), title: d.heading,
      priceText: d.price ? d.price.amount + ' ' + (d.price.price_unit || d.price.currency_code || '') : '', amount: d.price ? d.price.amount : null, cur: d.price ? d.price.currency_code : null,
      city: d.location || '', lat: d.coordinates && d.coordinates.lat, lng: d.coordinates && d.coordinates.lon,
      img: (d.image && d.image.url) || (d.image_urls && d.image_urls[0]) || '', url: d.canonical_url, created: d.timestamp ? d.timestamp / 1000 : null }));
  }
  function parseJofogas(t) {
    const j = nextData(t); if (!j) return null;
    const ads = ((((j.props || {}).pageProps || {}).adList || {}).ads) || [];
    return ads.map((x) => ({ id: String(x.list_id), title: x.subject, priceText: x.price ? x.price.label : '', amount: x.price ? x.price.value : null, cur: 'HUF',
      city: x.region ? x.region.label : '', lat: x.latitude, lng: x.longitude,
      img: x.images && x.images[0] && x.images[0].name ? 'https://img.jofogas.hu/620x620aspect/' + x.images[0].name : '', url: x.url,
      created: x.list_time && x.list_time.value ? +x.list_time.value : null }));
  }
  function parseLeboncoin(t) {
    const j = nextData(t); if (!j) return null;
    const holder = findFirst(j, (x) => Array.isArray(x.ads)); const ads = holder ? holder.ads : [];
    return ads.map((x) => { const pr = Array.isArray(x.price) ? x.price[0] : x.price; return { id: String(x.list_id), title: x.subject, priceText: pr != null ? pr + ' €' : '', amount: pr != null ? +pr : null, cur: 'EUR',
      city: x.location ? x.location.city : '', lat: x.location && x.location.lat, lng: x.location && x.location.lng,
      img: x.images ? (x.images.small_url || x.images.thumb_url || (x.images.urls && x.images.urls[0]) || '') : '', url: x.url,
      created: x.first_publication_date ? Date.parse(x.first_publication_date.replace(' ', 'T') + '+01:00') / 1000 : null }; });
  }
  function parseVinted(t, s) {
    const doc = parseHTML(t);
    const titles = [...doc.querySelectorAll('[data-testid$="--description-title"]')];
    if (!titles.length && /session-refresh|captcha/i.test(t)) return null;
    return titles.map((el) => {
      const id = (el.getAttribute('data-testid').match(/product-item-id-(\d+)/) || [])[1];
      const box = el.closest('[data-testid*="grid-item"]') || el.parentElement.parentElement;
      const price = ((doc.querySelector(`[data-testid="product-item-id-${id}--price-text"]`) || {}).textContent || '').trim();
      const link = box && box.querySelector('a[href*="/items/"]'); const img = box && box.querySelector('img');
      let href = link ? link.getAttribute('href') : '/items/' + id; if (!href.startsWith('http')) href = s.base + href;
      // the visible "title" is the brand; the real title is in the accessible summary ("Drona DJI mini 2, brand: DJI, …") or the URL slug
      const summary = box ? [...box.querySelectorAll('span')].map((x) => x.textContent.trim()).find((x) => /, [^,]{2,25}: /.test(x)) : null;
      const slug = (href.match(/\/items\/\d+-([^/?#]+)/) || [])[1];
      const title = (summary && summary.match(/^(.*?), [^,]{2,25}: /)[1]) || (slug ? decodeURIComponent(slug).replace(/-/g, ' ') : el.textContent.trim());
      return { id, title, priceText: price, amount: num(price), cur: /£/.test(price) ? 'GBP' : (/zł/.test(price) ? 'PLN' : (/Kč/.test(price) ? 'CZK' : (/Ft/.test(price) ? 'HUF' : (/lei/.test(price) ? 'RON' : (/kr/.test(price) ? ({ SE: 'SEK', DK: 'DKK' })[s.cc] : 'EUR'))))),
        city: '', img: img ? (img.getAttribute('src') || '') : '', url: href.split('?')[0], created: null };
    }).filter((x) => x.id);
  }
  function parseEbay(t) {
    const doc = parseHTML(t);
    return [...doc.querySelectorAll('li.s-card[data-listingid], li.s-item[data-listingid]')].map((r) => {
      const title = ((r.querySelector('.s-card__title, .s-item__title') || {}).textContent || '').replace(/(Wird in neuem Fenster oder Tab geöffnet|Neues Angebot)/g, '').trim();
      const price = ((r.querySelector('.s-card__price, .s-item__price') || {}).textContent || '').trim();
      const img = r.querySelector('img');
      return { id: r.getAttribute('data-listingid'), title, priceText: price, amount: num(price), cur: /EUR|€/.test(price) ? 'EUR' : null, city: '',
        img: img ? (img.getAttribute('src') || img.getAttribute('data-src') || '') : '', url: 'https://www.ebay.de/itm/' + r.getAttribute('data-listingid'), created: null };
    }).filter((x) => x.title && !/^Shop on eBay$/i.test(x.title));
  }
  async function scrapeSite(key, q) {
    const s = SITES[key]; if (!s) return { site: key, error: 'unknown_site', listings: [] };
    const r = await gmFetch(s.url(q), s.headers);
    if (!r.status) return { site: key, name: s.name, error: r.error || 'network', listings: [] };
    if (r.status >= 400) return { site: key, name: s.name, error: 'http_' + r.status, listings: [] };
    let list = null; try { list = s.parse(r.text, s); } catch (e) { return { site: key, name: s.name, error: 'parse: ' + e.message, listings: [] }; }
    if (list == null) return { site: key, name: s.name, error: 'blocked_or_changed', listings: [] };
    return { site: key, name: s.name, cc: s.cc, listings: list.map((l) => Object.assign({ cc: s.cc }, l, { id: key + ':' + l.id, site: key, siteName: s.name })) };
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
          await store.del('prog:' + id); await store.del('stop:' + id);
          active = null; break;
        }
        await sleep(900);
      }
      polling = false;
    }

    window.addEventListener('message', async (ev) => {
      const d = ev.data;
      if (!d || !d.frs || d.from !== 'app') return;
      if (d.type === 'hello') post({ type: 'bridge', version: VERSION, sites: Object.fromEntries(Object.entries(SITES).map(([k, s]) => [k, { name: s.name, cc: s.cc }])) });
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
      if (d.type === 'scrape') {
        // fetch other marketplaces, 4 at a time, and stream results back
        const queue = d.tasks.slice(); let running = 0;
        const next = () => {
          while (running < 4 && queue.length) {
            const task = queue.shift(); running++;
            scrapeSite(task.site, task.q).then((res) => {
              running--; res.q = task.q; res.scrapeId = d.id;
              post({ type: 'scraped', id: d.id, result: res, left: queue.length + running });
              next();
            });
          }
        };
        next();
      }
    });
    document.documentElement.setAttribute('data-frs-helper', VERSION);
    post({ type: 'bridge', version: VERSION, sites: Object.fromEntries(Object.entries(SITES).map(([k, s]) => [k, { name: s.name, cc: s.cc }])) });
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

  async function workerLoop(jobId) {
    const job = await jget('job:' + jobId, null);
    if (!job) { banner('Marketplace Radar: job not found. You can close this tab.'); return; }
    let idx = parseInt(sessionStorage.getItem('frsIdx') || '0', 10);
    const total = job.steps.length;

    const stopBtn = () => {
      const b = document.getElementById('frs-stop');
      if (b) b.onclick = async () => { await jset('stop:' + jobId, true); };
    };

    while (idx < total) {
      if (await jget('stop:' + jobId, false)) {
        await jset('prog:' + jobId, { status: 'stopped', done: idx, total });
        banner('Marketplace Radar: stopped. You can close this tab.');
        sessionStorage.removeItem('frsw');
        return;
      }
      const step = job.steps[idx];
      const url = buildStepUrl(step);
      const pending = sessionStorage.getItem('frsPending');
      banner(`<b>Marketplace Radar</b>&nbsp; searching “${escapeHtml(step.q)}” around ${escapeHtml(step.name)} &nbsp;(${idx + 1}/${total}) <button id="frs-stop" style="margin-left:8px;background:#ef4444;color:#fff;border:0;border-radius:6px;padding:4px 10px;cursor:pointer">Stop</button>`);
      stopBtn();
      await jset('prog:' + jobId, { status: 'running', done: idx, total, current: step.name, q: step.q, t: Date.now() });

      if (pending !== String(idx)) {
        sessionStorage.setItem('frsPending', String(idx));
        location.href = url;
        return; // the next page load continues
      }

      // ---- we are on the step page: collect ----
      const result = { step: idx, name: step.name, cc: step.cc, q: step.q, lat: step.lat, lng: step.lng, listings: [], error: null, resolved: '' };
      if (/\/login|checkpoint/.test(location.pathname) || document.querySelector('form#login_form, input[name="pass"]')) {
        result.error = 'not_logged_in';
        await jset('res:' + jobId + ':' + idx, result);
        await jset('prog:' + jobId, { status: 'error', error: 'not_logged_in', done: idx + 1, total });
        banner('Marketplace Radar: please log in to Facebook in this browser, then search again.');
        sessionStorage.removeItem('frsw');
        return;
      }
      if (/\/marketplace\/category\//.test(location.pathname)) result.error = 'location_not_recognised';

      let jsonText = null; const t0 = Date.now();
      while (Date.now() - t0 < 12000) {
        jsonText = findListingsScript();
        if (jsonText) break;
        if (/No listings found|Keine Angebote|Nessun annuncio|Aucune annonce|No se encontraron/i.test(document.body.innerText)) break;
        await sleep(400);
      }
      const byId = new Map();
      if (jsonText) parseListingsFromJSONText(jsonText).forEach((l) => byId.set(l.id, l));
      // extra pages: let Facebook load more by scrolling
      // (Facebook recycles tiles while scrolling, so read them after every scroll)
      const addTiles = () => parseTiles(document).forEach((l) => { if (!byId.has(l.id)) byId.set(l.id, l); });
      addTiles();
      for (let p = 0; p < (job.deep || 0); p++) {
        if (!byId.size) break;
        window.scrollTo(0, document.body.scrollHeight);
        await sleep(1800 + Math.random() * 800);
        addTiles();
      }
      result.listings = [...byId.values()];
      const lab = [...document.querySelectorAll('[role="button"][aria-label]')].map((b) => b.getAttribute('aria-label')).find((t) => /^Location:|Standort:|Posizione:|Lieu|Ubicación|Plats:|Lokalizacja/i.test(t));
      result.resolved = lab || '';
      await jset('res:' + jobId + ':' + idx, result);

      idx += 1;
      sessionStorage.setItem('frsIdx', String(idx));
      await jset('prog:' + jobId, { status: idx >= total ? 'done' : 'running', done: idx, total, current: step.name, q: step.q, t: Date.now() });
      if (idx < total) await sleep(1200 + Math.random() * 1600);
    }
    sessionStorage.removeItem('frsw'); sessionStorage.removeItem('frsIdx'); sessionStorage.removeItem('frsPending');
    banner('<b>Marketplace Radar</b>&nbsp; done — results are in the Radar tab. This tab will close.');
    setTimeout(() => { try { window.close(); } catch (e) { /* ignore */ } }, 2500);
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
    // worker detection: first page carries #frsw=<jobId>; later pages use sessionStorage
    const h = location.hash.match(/frsw=([\w-]+)(?:&from=(\d+))?/);
    if (h) {
      sessionStorage.setItem('frsw', h[1]);
      sessionStorage.setItem('frsIdx', h[2] || '0');
      sessionStorage.removeItem('frsPending');
      history.replaceState(null, '', location.pathname + location.search);
    }
    const jobId = sessionStorage.getItem('frsw');
    if (jobId) {
      // wait until the job exists (the app writes it right before opening this tab)
      for (let i = 0; i < 20 && !(await jget('job:' + jobId, null)); i++) await sleep(500);
      return workerLoop(jobId);
    }
    const m = location.hash.match(/frsmsg=([\w-]+)/);
    if (m && /\/marketplace\/item\//.test(location.pathname)) {
      let text = ''; try { text = b64urlDecode(m[1]); } catch (e) { /* ignore */ }
      history.replaceState(null, '', location.pathname + location.search);
      if (text) prefillMessage(text);
    }
    if (/^\/marketplace/.test(location.pathname)) launcherButton();
  }

  if (isFB) initFacebook();
  else initBridge();
})();
