/* Marketplace Radar — the other marketplaces: how to search each one and how to read its results.
   The helper userscript only fetches the page; everything here runs in the app, so a site that
   changes its pages is fixed by updating this file. */
(function () {
  'use strict';
  const parseHTML = (t) => new DOMParser().parseFromString(t, 'text/html');
  const nextData = (t) => { const m = t.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/); return m ? JSON.parse(m[1]) : null; };
  const findFirst = (o, test) => { let hit = null; (function w(x) { if (hit || !x || typeof x !== 'object') return; if (test(x)) { hit = x; return; } for (const k in x) w(x[k]); })(o); return hit; };
  const num = (s) => { if (s == null) return null; if (typeof s === 'number') return s; let t = String(s).replace(/[^\d.,]/g, ''); if (!t) return null; if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.'); const v = parseFloat(t); return isNaN(v) ? null : v; };
  const enc = encodeURIComponent;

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
      return { id: String(a.id), title: g('HEADING') || a.description, desc: g('BODY_DYN'), priceText: g('PRICE_FOR_DISPLAY') || (g('PRICE') ? '€ ' + g('PRICE') : ''), amount: num(g('PRICE')), cur: 'EUR',
        city: g('LOCATION'), state: g('STATE'), lat: co.length === 2 && !isNaN(co[0]) ? co[0] : null, lng: co.length === 2 ? co[1] : null,
        img: img ? (img.mainImageUrl || img.thumbnailImageUrl) : '', url: 'https://www.willhaben.at/iad/' + g('SEO_URL'), created: g('PUBLISHED') ? +g('PUBLISHED') / 1000 : null };
    });
  }
  function parseKleinanzeigen(t) {
    const doc = parseHTML(t); const arts = [...doc.querySelectorAll('article[data-adid]')]; if (!arts.length && !/kleinanzeigen/i.test(t)) return null;
    return arts.map((a) => {
      let ld = {}; try { ld = JSON.parse((a.querySelector('script[type="application/ld+json"]') || {}).textContent || '{}'); } catch (e) { /* */ }
      const links = [...a.querySelectorAll('a[href^="/s-anzeige"]')].filter((x) => x.textContent.trim().length > 2 && !/^\d+$/.test(x.textContent.trim()));
      const link = a.querySelector('h2 a, h3 a') || links.sort((x, y) => y.textContent.length - x.textContent.length)[0];
      const descEl = [...a.querySelectorAll('p')].find((p) => p.textContent.trim().length > 30);
      const leaves = [...a.querySelectorAll('p,span,div')].filter((e) => !e.children.length);
      const price = (leaves.find((e) => /€|VB|verschenken/i.test(e.textContent)) || {}).textContent || '';
      const loc = (leaves.find((e) => /^\d{5}\s/.test(e.textContent.trim())) || {}).textContent || '';
      const href = a.getAttribute('data-href') || (link && link.getAttribute('href')) || '';
      return { id: a.getAttribute('data-adid'), title: (link && link.textContent.trim()) || ld.title || '', desc: ld.description || (descEl ? descEl.textContent.trim() : ''), priceText: price.trim(), amount: /verschenken/i.test(price) ? 0 : num(price), cur: 'EUR',
        city: loc.trim(), img: ld.contentUrl || ((a.querySelector('img') || {}).src || ''), url: 'https://www.kleinanzeigen.de' + href, created: null };
    }).filter((x) => x.id && x.title);
  }
  function parseSubito(t) {
    const j = nextData(t); if (!j) return null;
    const list = (((((j.props || {}).pageProps || {}).initialState || {}).items || {}).originalList) || [];
    return list.map((x) => x && (x.item || x)).filter((x) => x && x.subject).map((x) => {
      const pv = x.features && x.features['/price'] && x.features['/price'].values && x.features['/price'].values[0];
      const img = x.images && x.images[0] && x.images[0].cdnBaseUrl;
      return { id: String(x.urn), title: x.subject, desc: x.body || '', priceText: pv ? pv.value : '', amount: pv ? num(pv.key) : null, cur: 'EUR',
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
      return { id: String(x.itemId), title: x.title, desc: x.description || '', priceText: amt != null ? '€' + amt : (p.priceType || '').replace(/_/g, ' ').toLowerCase(), amount: amt, cur: 'EUR',
        city: (x.location && x.location.cityName) || '', lat: x.location && x.location.latitude, lng: x.location && x.location.longitude,
        img, url: s.base + x.vipUrl, created: null };
    });
  }
  function parseWallapop(t) {
    let j; try { j = JSON.parse(t); } catch (e) { return null; }
    const items = (((j.data || {}).section || {}).payload || {}).items || [];
    return items.map((x) => ({ id: String(x.id), title: x.title, desc: x.description || '', priceText: x.price ? x.price.amount + ' ' + (x.price.currency === 'EUR' ? '€' : x.price.currency) : '', amount: x.price ? x.price.amount : null, cur: (x.price && x.price.currency) || 'EUR',
      city: (x.location && x.location.city) || '', lat: x.location && x.location.latitude, lng: x.location && x.location.longitude, cc: x.location && x.location.country_code,
      img: (x.images && x.images[0] && x.images[0].urls && (x.images[0].urls.medium || x.images[0].urls.small)) || '', url: 'https://es.wallapop.com/item/' + x.web_slug,
      created: x.created_at ? x.created_at / 1000 : null, sold: !!(x.reserved && x.reserved.flag) }));
  }
  function parseOLX(t) {
    let j; try { j = JSON.parse(t); } catch (e) { return null; }
    return (j.data || []).map((x) => {
      const p = ((x.params || []).find((y) => y.key === 'price') || {}).value || {};
      const ph = x.photos && x.photos[0] && x.photos[0].link;
      return { id: String(x.id), title: x.title, desc: String(x.description || '').replace(/<[^>]+>/g, ' '), priceText: p.label || '', amount: p.value != null ? p.value : null, cur: p.currency || null,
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
        img: ((r.querySelector('img') || {}).getAttribute ? r.querySelector('img').getAttribute('src') : '') || '', url: href.startsWith('http') ? href : s.base + href,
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
    return ads.map((x) => ({ id: String(x.list_id), title: x.subject, desc: x.body || '', priceText: x.price ? x.price.label : '', amount: x.price ? x.price.value : null, cur: 'HUF',
      city: x.region ? x.region.label : '', lat: x.latitude, lng: x.longitude,
      img: x.images && x.images[0] && x.images[0].name ? 'https://img.jofogas.hu/620x620aspect/' + x.images[0].name : '', url: x.url,
      created: x.list_time && x.list_time.value ? +x.list_time.value : null }));
  }
  function parseLeboncoin(t) {
    const j = nextData(t); if (!j) return null;
    const holder = findFirst(j, (x) => Array.isArray(x.ads)); const ads = holder ? holder.ads : [];
    return ads.map((x) => { const pr = Array.isArray(x.price) ? x.price[0] : x.price; return { id: String(x.list_id), title: x.subject, desc: x.body || '', priceText: pr != null ? pr + ' €' : '', amount: pr != null ? +pr : null, cur: 'EUR',
      city: x.location ? x.location.city : '', lat: x.location && x.location.lat, lng: x.location && x.location.lng,
      img: x.images ? (x.images.small_url || x.images.thumb_url || (x.images.urls && x.images.urls[0]) || '') : '', url: x.url,
      created: x.first_publication_date ? Date.parse(x.first_publication_date.replace(' ', 'T') + '+01:00') / 1000 : null }; });
  }
  function parseVinted(t, s) {
    // one item = the block around its /items/<id>- link; title from the item's summary text (or the URL slug), price from the price element
    const doc = parseHTML(t);
    const links = [...doc.querySelectorAll('a[href*="/items/"]')].filter((a) => /\/items\/\d+-/.test(a.getAttribute('href')));
    if (!links.length && /session-refresh|captcha/i.test(t)) return null;
    const seen = new Set(); const out = [];
    links.forEach((a) => {
      const href = a.getAttribute('href'); const id = href.match(/\/items\/(\d+)-/)[1];
      if (seen.has(id)) return; seen.add(id);
      let box = a;
      while (box.parentElement && [...box.parentElement.querySelectorAll('a[href*="/items/"]')].every((x) => x.getAttribute('href').includes(id))) box = box.parentElement;
      const spans = [...box.querySelectorAll('span')].map((x) => x.textContent.trim()).filter((x) => x.length > 3 && !/^[€£$\d]/.test(x));
      let title = spans.sort((x, y) => y.length - x.length)[0] || '';
      title = title.replace(/, [^,]{2,25}: .*$/, '').trim();
      if (!title) { const slug = (href.match(/\/items\/\d+-([^/?#]+)/) || [])[1]; title = slug ? decodeURIComponent(slug).replace(/-/g, ' ') : ''; }
      const priceEl = box.querySelector('[data-testid$="price-text"]');
      const price = priceEl ? priceEl.textContent.trim() : (([...box.querySelectorAll('*')].find((e) => !e.children.length && /^[€£]\s?\d|^\d[\d.,\s]*\s?(€|zł|Kč|Ft|lei|kr)/.test(e.textContent.trim())) || {}).textContent || '').trim();
      const img = box.querySelector('img');
      const full = href.startsWith('http') ? href : s.base + href;
      out.push({ id, title, priceText: price, amount: num(price), cur: /£/.test(price) ? 'GBP' : (/zł/.test(price) ? 'PLN' : (/Kč/.test(price) ? 'CZK' : (/Ft/.test(price) ? 'HUF' : (/lei/.test(price) ? 'RON' : (/kr/.test(price) ? 'SEK' : 'EUR'))))),
        city: '', img: img ? (img.getAttribute('src') || '') : '', url: full.split('?')[0], created: null });
    });
    return out.filter((x) => x.title);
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

  const VINTED_TLD = { SI: 'si', FR: 'fr', DE: 'de', IT: 'it', ES: 'es', PL: 'pl', NL: 'nl', BE: 'be', AT: 'at', CZ: 'cz', SK: 'sk', LT: 'lt', LV: 'lv', EE: 'ee', LU: 'lu', PT: 'pt', SE: 'se', FI: 'fi', DK: 'dk', RO: 'ro', HU: 'hu', HR: 'hr', GR: 'gr', IE: 'ie' };
  const SOURCES = {
    bolha: { name: 'Bolha', cc: 'SI', base: 'https://www.bolha.com', url: (q) => `https://www.bolha.com/search/?keywords=${enc(q)}`, parse: parseStyria },
    njuskalo: { name: 'Njuškalo', cc: 'HR', base: 'https://www.njuskalo.hr', url: (q) => `https://www.njuskalo.hr/search/?keywords=${enc(q)}`, parse: parseStyria },
    willhaben: { name: 'willhaben', cc: 'AT', url: (q) => `https://www.willhaben.at/iad/kaufen-und-verkaufen/marktplatz?keyword=${enc(q)}&rows=60`, parse: parseWillhaben },
    kleinanzeigen: { name: 'Kleinanzeigen', cc: 'DE', url: (q) => `https://www.kleinanzeigen.de/s-${enc(q.trim().replace(/\s+/g, '-'))}/k0`, parse: parseKleinanzeigen },
    subito: { name: 'Subito', cc: 'IT', url: (q) => `https://www.subito.it/annunci-italia/vendita/usato/?q=${enc(q)}`, parse: parseSubito },
    marktplaats: { name: 'Marktplaats', cc: 'NL', base: 'https://www.marktplaats.nl', url: (q) => `https://www.marktplaats.nl/lrp/api/search?query=${enc(q)}&limit=50&offset=0`, page: (q) => `https://www.marktplaats.nl/q/${enc(q)}/`, parse: parseMarktplaats },
    '2dehands': { name: '2dehands', cc: 'BE', base: 'https://www.2dehands.be', url: (q) => `https://www.2dehands.be/lrp/api/search?query=${enc(q)}&limit=50&offset=0`, page: (q) => `https://www.2dehands.be/q/${enc(q)}/`, parse: parseMarktplaats },
    wallapop: { name: 'Wallapop', cc: 'ES', url: (q) => `https://api.wallapop.com/api/v3/search?keywords=${enc(q)}&latitude=40.4168&longitude=-3.7038&source=search_box&order_by=most_relevance`, page: (q) => `https://es.wallapop.com/app/search?keywords=${enc(q)}`, headers: { 'X-DeviceOS': '0', Accept: 'application/json' }, parse: parseWallapop },
    olxpl: { name: 'OLX.pl', cc: 'PL', url: (q) => `https://www.olx.pl/api/v1/offers/?offset=0&limit=50&query=${enc(q)}`, page: (q) => `https://www.olx.pl/oferty/q-${enc(q)}/`, parse: parseOLX },
    olxro: { name: 'OLX.ro', cc: 'RO', url: (q) => `https://www.olx.ro/api/v1/offers/?offset=0&limit=50&query=${enc(q)}`, page: (q) => `https://www.olx.ro/oferte/q-${enc(q)}/`, parse: parseOLX },
    olxbg: { name: 'OLX.bg', cc: 'BG', url: (q) => `https://www.olx.bg/api/v1/offers/?offset=0&limit=50&query=${enc(q)}`, page: (q) => `https://www.olx.bg/ads/q-${enc(q)}/`, parse: parseOLX },
    olxpt: { name: 'OLX.pt', cc: 'PT', url: (q) => `https://www.olx.pt/api/v1/offers/?offset=0&limit=50&query=${enc(q)}`, page: (q) => `https://www.olx.pt/ads/q-${enc(q)}/`, parse: parseOLX },
    bazoscz: { name: 'Bazoš.cz', cc: 'CZ', cur: 'CZK', base: 'https://www.bazos.cz', url: (q) => `https://www.bazos.cz/search.php?hledat=${enc(q)}&rubriky=www&hlokalita=&humkreis=25&cenaod=&cenado=&Submit=Hledat&kitx=ano`, parse: parseBazos },
    bazossk: { name: 'Bazoš.sk', cc: 'SK', cur: 'EUR', base: 'https://www.bazos.sk', url: (q) => `https://www.bazos.sk/search.php?hledat=${enc(q)}&rubriky=www&hlokalita=&humkreis=25&cenaod=&cenado=&Submit=H%C4%BEada%C5%A5&kitx=ano`, parse: parseBazos },
    blocket: { name: 'Blocket', cc: 'SE', url: (q) => `https://www.blocket.se/recommerce/forsale/search?q=${enc(q)}`, parse: parseRecommerce },
    finn: { name: 'FINN', cc: 'NO', url: (q) => `https://www.finn.no/recommerce/forsale/search?q=${enc(q)}`, parse: parseRecommerce },
    dba: { name: 'DBA', cc: 'DK', url: (q) => `https://www.dba.dk/recommerce/forsale/search?q=${enc(q)}`, parse: parseRecommerce },
    tori: { name: 'Tori', cc: 'FI', url: (q) => `https://www.tori.fi/recommerce/forsale/search?q=${enc(q)}`, parse: parseRecommerce },
    jofogas: { name: 'Jófogás', cc: 'HU', url: (q) => `https://www.jofogas.hu/magyarorszag?q=${enc(q)}`, parse: parseJofogas },
    leboncoin: { name: 'leboncoin', cc: 'FR', via: 'page', capture: 'next', url: (q) => `https://www.leboncoin.fr/recherche?text=${enc(q)}`, parse: parseLeboncoin },
    ebay: { name: 'eBay.de', cc: null, needs: 'DE', url: (q) => `https://www.ebay.de/sch/i.html?_nkw=${enc(q)}&LH_ItemCondition=3000&_ipg=60`, parse: parseEbay },
    vinted: { name: 'Vinted', cc: null, vinted: true, via: 'page', capture: 'vinted', url: (q, o) => `https://www.vinted.${VINTED_TLD[o.vinted] || 'si'}/catalog?search_text=${enc(q)}`, parse: parseVinted },
  };

  // Run one source: fetch through the helper, parse, and report what happened (for the status line).
  async function runSource(key, q, opts, fetchFn) {
    const s = SOURCES[key];
    const base = key === 'vinted' ? `https://www.vinted.${VINTED_TLD[opts.vinted] || 'si'}` : s.base;
    const ctx = Object.assign({}, s, { base });
    const url = s.url(q, opts);
    const r = await fetchFn(url, s.headers);
    const info = { key, name: s.name, url: s.page ? s.page(q) : url, status: r.status, bytes: (r.text || '').length, at: Date.now() };
    const t = r.text || '';
    info.pageTitle = ((t.match(/<title[^>]*>([^<]{0,120})/i) || [])[1] || '').trim();
    if (r.error || !r.status) return Object.assign(info, { error: r.error || 'network', listings: [] });
    if (r.status >= 400) return Object.assign(info, { error: 'HTTP ' + r.status, listings: [] });
    let list = null;
    try { list = s.parse(t, ctx); } catch (e) { return Object.assign(info, { error: 'unreadable page (' + e.message + ')', listings: [] }); }
    if (list == null) return Object.assign(info, { error: 'blocked or page changed', listings: [] });
    info.listings = list.filter((l) => l && l.id && l.title).map((l) => Object.assign({ cc: s.cc }, l, { desc: String(l.desc || '').slice(0, 600), id: key + ':' + l.id, src: key, srcName: s.name }));
    return info;
  }
  // a page read by the helper's search window (sites that refuse background fetches)
  function parsePage(key, page, opts) {
    const s = SOURCES[key];
    const base = key === 'vinted' ? `https://www.vinted.${VINTED_TLD[opts.vinted] || 'si'}` : s.base;
    const info = { key, name: s.name, url: page.url, status: 200, bytes: (page.html || '').length, pageTitle: page.title || '', at: Date.now() };
    let list = null;
    try { list = s.parse(page.html || '', Object.assign({}, s, { base })); } catch (e) { return Object.assign(info, { error: 'unreadable page (' + e.message + ')', listings: [] }); }
    if (list == null) return Object.assign(info, { error: 'blocked or page changed', listings: [] });
    info.listings = list.filter((l) => l && l.id && l.title).map((l) => Object.assign({ cc: s.cc }, l, { desc: String(l.desc || '').slice(0, 600), id: key + ':' + l.id, src: key, srcName: s.name }));
    return info;
  }
  window.FRS_SOURCES = { SOURCES, VINTED_TLD, runSource, parsePage };
})();
