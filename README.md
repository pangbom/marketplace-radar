# 📡 Marketplace Radar

Search **Facebook Marketplace and 20+ European second-hand sites at once**: Bolha, Njuškalo, willhaben, Kleinanzeigen, Subito, Marktplaats, 2dehands, Wallapop, OLX (PL/RO/BG/PT), Bazoš (CZ/SK), Blocket, FINN, DBA, Tori, Jófogás, leboncoin, Vinted and eBay.de. No 500 km limit, and no paid scraping service.

**App:** https://pangbom.github.io/marketplace-radar/

It works in **Safari, Chrome, Edge and Firefox**. The searches run in your own browser with your own Facebook login, the same way you'd do them by hand. Nothing goes through a third-party server.

## What it does

- **Other marketplaces in the background.** For every country you pick, the helper also searches that country's main classifieds site in the background, with no extra windows. Those results go into the same list and map, with a source label and filter.

- **One search, whole of Europe.** 37 countries (the UK is left out) are covered by 20 search centers, each searched at the maximum 500 km radius. Pick countries or use the presets (All Europe / EU only / Near home). "Thorough" mode uses all 61 centers to get more results for common items.
- **Search syntax.** `+radio +master +pocket` means each word must be in the title, `-case` means it must not be, and `"two words"` is an exact phrase. Commas run several searches at once.
- **Each search keeps its own results.** A new keyword shows only its own results. Earlier searches stay cached as chips above the list and open in one click. Running a search again refreshes it, and listings that no longer show up get a "gone?" badge and are hidden as probably sold or removed.
- **Exact title match.** Facebook's search is fuzzy, so "hexacharger" also returns Dodge Chargers. Radar keeps only listings whose title contains your words. It handles spacing and accents, so "hexa charger" matches "HexaCharger".
- **Map + list.** Every listing appears on a map, with distance from your home town, price converted to €, and listing age.
- **Message sellers in their language.** Templates come in 24 languages. Pressing Message opens the listing and fills in the message box, and you press Send yourself.
- **Watches.** Save a search and later "Check all watches" in one click. Listings you haven't seen before get a "new" badge.
- **Saved items, hide, CSV export, price/age filters, exclude words.**
- **Quick links** to search the same term on Bolha, Njuškalo, willhaben, Kleinanzeigen, Subito, Vinted, Marktplaats, leboncoin, Wallapop, OLX, Bazoš, Blocket, Tradera, DBA, FINN, Tori and eBay.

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
- `grid.js`: search centers (Facebook city slug or city ID), sample towns per country, per-country cover. Regenerate with `python3 tools/grid.py`, then rebuild `grid.js`.
- `marketplace-radar.user.js`: the helper. It works as a bridge on the app page, and as worker + message pre-fill on facebook.com.
- `tests/e2e.py`: Playwright end-to-end test with a mocked Facebook.
