import os, json, re, threading, http.server, functools, time
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NM = os.environ.get('NODE_MODULES', os.path.join(os.path.dirname(__file__), 'node_modules'))
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8765), functools.partial(H, directory=ROOT))
threading.Thread(target=srv.serve_forever, daemon=True).start()
USERSCRIPT = open(ROOT + '/marketplace-radar.user.js').read()
GM = {}

def listing(id, title, price, amount, city):
    return {"__typename": "GroupCommerceProductItem", "id": id, "listing_price": {"amount": str(amount), "formatted_amount": price},
            "location": {"reverse_geocode": {"city": city, "state": "", "city_page": {"display_name": city, "id": "1"}}},
            "is_pending": False, "is_sold": False, "marketplace_listing_title": title,
            "primary_listing_photo": {"image": {"uri": "data:image/gif;base64,R0lGODlhAQABAAAAACw="}, "id": "p"}, "creation_time": int(time.time()) - 86400}
FB = [listing('1001', 'VIFLY WhoopStor 3 charger', '€20', 20, 'Ljubljana'), listing('1002', 'Samsung charger', '€15', 15, 'Kranj'),
      listing('1003', 'Whoopstor V3 + batteries', '€35', 35, 'Maribor')]
RADIUS=[500]
def fb_page(loc):
    payload = {"require": [["x", "h", None, [{"__bbox": {"result": {"data": {"marketplace_search": {"feed_units": {"edges": [{"node": {"listing": l}} for l in FB]}}}}}}]]]}
    return f'<html><body><div role="button" aria-label="Location: {loc}, Within 500 km"></div><script type="application/json">{json.dumps(payload)}</script><script type="application/json">{{"x":{{"filter_radius_km":{RADIUS[0]}}}}}</script></body></html>'
ITEM = '''<html><body><div role="button" aria-label="Email seller" onclick="document.getElementById('dlg').style.display='block'">Email seller</div>
<div id="dlg" role="dialog" style="display:none"><textarea id="ta"></textarea></div></body></html>'''
BOLHA = {"search": {"pageData": {"regularListings": [
    {"id": 1, "title": "Vifly Whoopstor 3", "priceFormatted": "25 €", "image": "", "url": "/x-oglas-1", "location": "Kranj - Kranj", "createdAt": "2026-12-10T10:00:00Z"},
    {"id": 2, "title": "Polnilec za baterije", "priceFormatted": "5 €", "image": "", "url": "/y-oglas-2", "location": "Koper - Koper", "createdAt": "2026-12-10T10:00:00Z"}]}}}
MP = {"listings": [{"itemId": "m1", "title": "Whoopstor V3 lader", "priceInfo": {"priceCents": 1800}, "location": {"cityName": "Utrecht", "latitude": 52.09, "longitude": 5.12}, "vipUrl": "/v/m1", "pictures": []}]}
def gmx(source, url):
    h = urlparse(url).hostname
    if h == 'www.bolha.com': return {"status": 200, "text": '<html><title>bolha</title><script>window.__INITIAL_STATE__=' + json.dumps(BOLHA) + ';</script></html>'}
    if h == 'www.marktplaats.nl': return {"status": 200, "text": json.dumps(MP)}
    if h == 'www.kleinanzeigen.de': return {"status": 403, "text": '<title>Access denied</title>'}
    return {"status": 200, "text": '<html><title>empty</title></html>'}

def fb_route(route):
    u = urlparse(route.request.url); p = u.path
    m = re.match(r'/marketplace/([^/]+)/search/?', p)
    if m: return route.fulfill(status=200, content_type='text/html', body=fb_page(m.group(1)))
    if p.startswith('/marketplace/item/'): return route.fulfill(status=200, content_type='text/html', body=ITEM)
    return route.fulfill(status=200, content_type='text/html', body='<html><body>FB</body></html>')
VINTED = '''<html><body><div class="grid"><div class="item"><a href="/items/555-vifly-whoopstor-3-charger?referrer=catalog"><img src="x.jpg"></a><span>Vifly WhoopStor 3 charger</span>
<p data-testid="catalog-item-block--description-title">Vifly</p><span data-testid="catalog-item-block--price-text">€22.00</span></div>
<div class="item"><a href="/items/556-other-thing"><img src="y.jpg"></a><span>Other thing</span><span data-testid="catalog-item-block--price-text">€5.00</span></div></div></body></html>'''
def vinted_route(route): route.fulfill(status=200, content_type='text/html', body=VINTED)
def cdn_route(route):
    m = {'leaflet.min.js': NM + '/leaflet/dist/leaflet.js', 'leaflet.min.css': NM + '/leaflet/dist/leaflet.css', 'leaflet.markercluster.min.js': NM + '/leaflet.markercluster/dist/leaflet.markercluster.js',
         'MarkerCluster.min.css': NM + '/leaflet.markercluster/dist/MarkerCluster.css', 'MarkerCluster.Default.min.css': NM + '/leaflet.markercluster/dist/MarkerCluster.Default.css'}
    for k, v in m.items():
        if route.request.url.endswith(k): return route.fulfill(path=v)
    route.fulfill(status=404, body='')
def photon(route):
    route.fulfill(status=200, content_type='application/json', body=json.dumps({"features": [{"geometry": {"coordinates": [14.5, 46.05]}, "properties": {"countrycode": "si"}}]}))
INIT = '''(()=>{ if(!/facebook\\.com$|^127\\.0\\.0\\.1$|vinted\\.si$/.test(location.hostname)) return;
window.GM={getValue:(k)=>window.__gm('get',k,null),setValue:(k,v)=>window.__gm('set',k,v),deleteValue:(k)=>window.__gm('del',k,null),
 xmlHttpRequest:(o)=>{ window.__gmx(o.url).then(r=>o.onload({status:r.status,responseText:r.text,finalUrl:o.url})); }};
const run=()=>{ %s };
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',run); else run(); })();''' % USERSCRIPT

errors = []
def wait_done(page, limit=60):
    t0 = time.time(); page.wait_for_timeout(500)
    while time.time() - t0 < limit and page.is_visible('#progress'): page.wait_for_timeout(400)
    page.wait_for_timeout(700)
    return time.time() - t0
with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={'width': 1400, 'height': 900})
    def gm(source, op, k, v):
        if op == 'get': return GM.get(k)
        if op == 'set': GM[k] = v
        if op == 'del': GM.pop(k, None)
    ctx.expose_binding('__gm', gm); ctx.expose_binding('__gmx', gmx)
    ctx.add_init_script(INIT)
    ctx.route('https://www.facebook.com/**', fb_route); ctx.route('https://cdnjs.cloudflare.com/**', cdn_route)
    ctx.route('https://photon.komoot.io/**', photon); ctx.route('https://www.vinted.si/**', vinted_route)
    ctx.route('https://api.frankfurter.app/**', lambda r: r.fulfill(status=200, content_type='application/json', body='{"rates":{"PLN":4.25}}'))
    ctx.route('https://*.tile.openstreetmap.org/**', lambda r: r.fulfill(status=200, content_type='image/gif', body=b'GIF89a\x01\x00\x01\x00\x00\x00\x00;'))
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append('app: ' + str(e)))
    ctx.on('page', lambda p: p.on('pageerror', lambda e: errors.append('fb: ' + str(e))))
    page.goto('http://127.0.0.1:8765/index.html'); page.wait_for_timeout(1500)
    assert page.is_hidden('#helperNote'), 'helper not detected'
    # defaults: EU only, no UK
    page.click('details[data-k=where] summary')
    print('defaults:', page.text_content('#whereSum'), '| GB chip:', page.locator('.chip:has-text("GB")').count())
    # limit to SI + NL + DE for speed
    page.click('[data-preset=none]')
    for cc in ['SI', 'NL', 'DE']: page.click(f'#countries .chip:has-text("{cc}")')
    page.fill('#q', 'whoopstor')
    with ctx.expect_page() as pop: page.click('#goBtn')
    took = wait_done(page)
    titles = page.eval_on_selector_all('#list .card .title', 'e=>e.map(x=>x.textContent)')
    print('took %.1fs, results:' % took, titles)
    print('status:', page.text_content('#statusLine'))
    print('filter:', page.text_content('#filterInfo'))
    assert 'Samsung charger' not in titles and 'Polnilec za baterije' not in titles
    assert {'VIFLY WhoopStor 3 charger', 'Vifly Whoopstor 3', 'Whoopstor V3 lader', 'Vifly WhoopStor 3 charger'} <= set(titles), 'missing sources'
    assert 'Kleinanzeigen' in page.text_content('#statusLine')
    # saved search list
    print('search list:', page.text_content('#searchList').strip()[:100])
    # second search keeps the first, list shows only its own results
    page.fill('#q', '+whoopstor +v3')
    page.click('#goBtn')
    wait_done(page)
    t2 = page.eval_on_selector_all('#list .card .title', 'e=>e.map(x=>x.textContent)')
    print('second search:', t2)
    assert set(t2) == {'Whoopstor V3 + batteries', 'Whoopstor V3 lader'}, t2
    assert page.locator('.sitem').count() == 2
    # go back to the first search: cached results immediately
    page.click('.sitem:has-text("whoopstor") >> nth=1')
    page.wait_for_timeout(300)
    back = page.eval_on_selector_all('#list .card .title', 'e=>e.map(x=>x.textContent)')
    print('back to first:', back); assert 'Vifly Whoopstor 3' in back
    # radius warning
    RADIUS[0]=40; page.click('#refreshBtn'); wait_done(page)
    print('radius warning:', page.text_content('#statusLine')); assert 'only 40 km' in page.text_content('#statusLine')
    RADIUS[0]=500
    # sold/removed: drop 1003 from Facebook and refresh the first search
    FB[:] = [l for l in FB if l['id'] != '1003']
    page.click('#refreshBtn')
    wait_done(page)
    page.wait_for_timeout(500)
    t3 = page.eval_on_selector_all('#list .card .title', 'e=>e.map(x=>x.textContent)')
    print('after removal:', t3, '|', page.text_content('#filterInfo'))
    assert 'Whoopstor V3 + batteries' not in t3 and 'sold or removed' in page.text_content('#filterInfo')
    # message flow (Facebook)
    page.click('#list .card:has-text("VIFLY") button[data-act=msg]')
    with ctx.expect_page() as ip: page.click('#mOpen')
    item = ip.value; item.wait_for_timeout(2500)
    print('prefilled:', item.input_value('#ta')[:60]); assert 'WhoopStor' in item.input_value('#ta')
    # filters reason + show anyway
    page.click('details[data-k=filters] summary'); page.fill('#maxEur', '19'); page.wait_for_timeout(200)
    print('max €19:', page.text_content('#filterInfo'))
    page.click('#showAllBtn'); print('show anyway count:', page.locator('#list .card').count())
    page.fill('#maxEur', '')
    # delete search (two clicks)
    page.click('.sitem.on button[data-act=del]'); page.click('.sitem.on button[data-act=del]'); page.wait_for_timeout(200)
    print('after delete:', page.locator('.sitem').count()); assert page.locator('.sitem').count() == 1
    page.screenshot(path='/tmp/shot_v2.png')
    m = b.new_page(viewport={'width': 390, 'height': 844}); m.goto('http://127.0.0.1:8765/index.html'); m.wait_for_timeout(800); m.screenshot(path='/tmp/shot_v2_mobile.png')
    print('errors:', errors)
    assert not errors
    b.close()
srv.shutdown()
print('ALL OK')
