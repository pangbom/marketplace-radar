# 📡 Marketplace Radar

Search **Facebook Marketplace and 20+ European second-hand sites at once**: Bolha, Njuškalo, willhaben, Kleinanzeigen, Subito, Marktplaats, 2dehands, Wallapop, OLX (PL/RO/BG/PT), Bazoš (CZ/SK), Blocket, FINN, DBA, Tori, Jófogás, leboncoin, Vinted and eBay.de. No 500 km limit, and no paid scraping service.

**App:** https://pangbom.github.io/marketplace-radar/

It works in **Safari, Chrome, Edge and Firefox**. The searches run in your own browser with your own Facebook login, the same way you'd do them by hand. Nothing goes through a third-party server.

## What it does

- **Saved searches.** Every search stays in "My searches" on the left until you delete it. Open one to see its cached results instantly, or press ↻ to refresh it. Listings that are new since the last run are marked "new". Listings that no longer show up are treated as sold or removed and hidden.
- **Facebook Marketplace across Europe.** EU countries by default. Facebook only shows pickup listings from the same country as the search area, so every country is searched from areas inside it, 500 km each (Facebook's maximum). Facebook takes the radius from your own Marketplace location setting, not from the link, so keep that at 500 km; Radar warns you if it's lower. Facebook Marketplace has no locations in Serbia, Bosnia, Montenegro, North Macedonia or Kosovo. Far-north Sweden/Norway, Galicia and western Brittany fall outside every area. This runs in one small search window, which also visits Vinted and leboncoin since those refuse background requests.
- **The main second-hand site of every chosen country, in the background:** Bolha, Njuškalo, willhaben, Kleinanzeigen, Subito, Marktplaats, 2dehands, Wallapop, OLX (PL/RO/BG/PT), Bazoš (CZ/SK), Blocket, FINN, DBA, Tori, Jófogás, leboncoin, eBay.de and Vinted (searched as a buyer in Slovenia's shipping group by default).
- **Also search for:** Facebook's search misses some listings, for example "whoopstor" doesn't find a listing titled "Vifly Whoopstor 3" while "vifly" does. Each saved search can list extra words; Radar searches them too and still only shows listings matching the main search.
- **A status line per site** shows what each site returned, or why it couldn't be read. ↗ opens the same search on that site.
- **Search syntax:** `+word` must be in the title, `-word` must not, `"two words"` is an exact phrase. Without any `+`, all words are required.
- **Filters with an explanation.** You always see how many listings are hidden and why ("3 over max price"), and you can show them anyway.
- **Map and list**, distance from home, prices converted to €, listing age.
- **Message sellers** with templates in 24 languages. On Facebook the message box is filled in for you; on other sites the message is copied for you to paste.
- **Saved items** (starred listings), CSV export.

## Install

The app needs a small free helper (a userscript), because a web page isn't allowed to read Facebook on its own.

### Safari (Mac)
1. Install the free **[Userscripts](https://apps.apple.com/app/userscripts/id1463298887)** app from the App Store and open it once.
2. In Safari → Settings → Extensions, turn on **Userscripts** and allow it on **facebook.com** and **pangbom.github.io** (or "All websites").
3. Open **https://pangbom.github.io/marketplace-radar/marketplace-radar.user.js**, click the Userscripts toolbar icon and choose **Install**.
4. Open the app and allow pop-ups for pangbom.github.io when Safari asks.

### Chrome / Edge / Brave / Firefox
1. Install **[Tampermonkey](https://www.tampermonkey.net/)** or **[Violentmonkey](https://violentmonkey.github.io/)**. In Chrome, also turn on *Allow User Scripts* (or Developer mode) for the extension.
2. Open **https://pangbom.github.io/marketplace-radar/marketplace-radar.user.js** and click **Install**.
3. Open the app and allow pop-ups for pangbom.github.io.

## How it works

1. You press **Search Europe**. The app hands the search plan to the helper and opens a Facebook tab.
2. In that tab, the helper opens the normal Marketplace search page for each search center, e.g. `facebook.com/marketplace/vienna/search?query=…&radius=500`. It reads the listings Facebook shows there, waits 1–3 seconds, and moves to the next center. A banner in that tab shows progress and has a Stop button.
3. Results stream back to the app tab, get filtered and placed on the map (place names are geocoded with OpenStreetMap / Photon). When the search is done, the Facebook tab closes itself.

Everything (results, watches, saved items, settings) is stored in your browser only.

## Notes and limits

- You must be **logged in to Facebook** in the same browser.
- Each search center returns roughly the first page of results (~24 listings). For niche items that's everything. For common items, use "Depth per center" or narrow the search with price and age filters.
- Facebook can change its pages at any time, and that can break the helper. Check for updates (Tampermonkey/Userscripts update from the URL above).
- **iPhone / iPad:** the Userscripts app also exists for iOS. However, Facebook on mobile Safari redirects to the mobile site, which this helper doesn't read yet, so use a Mac or PC for searching. The app itself (results, map, saved items) works on the phone.
- Far-north Norway (Bodø/Tromsø) and the Atlantic islands are outside every 500 km circle.
- Facebook's terms restrict automated access. This tool works at human pace in your own session, but use it for personal shopping, not bulk harvesting.

## Development

- `index.html`, `app.js`, `style.css`, `templates.js`: the web app (static, GitHub Pages).
- `sources.js`: how each marketplace is searched and parsed. The helper only fetches the page, so a site that changes is fixed here without a helper update.
- `grid.js`: search centers (Facebook city slug or city ID), sample towns per country, per-country cover. Regenerate with `python3 tools/grid.py`, then rebuild `grid.js`.
- `marketplace-radar.user.js`: the helper. It works as a bridge on the app page, and as worker + message pre-fill on facebook.com.
- `tests/e2e.py`: Playwright end-to-end test with a mocked Facebook.
