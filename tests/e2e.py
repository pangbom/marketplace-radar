import os
import json, re, threading, http.server, functools, time, sys
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); import os; NM=os.environ.get('NODE_MODULES', os.path.join(os.path.dirname(__file__), 'node_modules'))
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8765),functools.partial(H,directory=ROOT))
threading.Thread(target=srv.serve_forever,daemon=True).start()
USERSCRIPT=open(ROOT+'/marketplace-radar.user.js').read()
GMSTORE={}
def listing(id,title,price,amount,city,state=''):
    return {"__typename":"GroupCommerceProductItem","id":id,"listing_price":{"amount":str(amount),"formatted_amount":price},
      "location":{"reverse_geocode":{"city":city,"state":state,"city_page":{"display_name":city,"id":"1"}}},
      "is_hidden":False,"is_live":True,"is_pending":False,"is_sold":False,"marketplace_listing_title":title,
      "primary_listing_photo":{"image":{"uri":"data:image/gif;base64,R0lGODlhAQABAAAAACw="},"id":"p"},"creation_time":int(time.time())-86400*int(id[-1])}
DATA={
 '111980668819694':[listing('1001','BetaFPV HexaCharger 1S','€20',20,'Ljubljana'),listing('1002','Samsung charger','€15',15,'Kranj'),listing('1003','Hexa Charger + batteries','€35',35,'Maribor')],
 'salzburg':[listing('1001','BetaFPV HexaCharger 1S','€20',20,'Ljubljana'),listing('2001','Ladegerät hexacharger neu','€30',30,'Salzburg')],
 'warsaw':[listing('3001','Ładowarka HexaCharger BetaFPV','PLN90',90,'Warszawa'),listing('3002','Dodge Charger 2016','PLN77,000',77000,'Łódź')],
}
def search_page(loc,q):
    items=DATA.get(loc,DATA['111980668819694']); print('  FB search:',loc)
    if loc=='zzz': items=[]
    if not items:
        return f'<html><body><div role="button" aria-label="Location: {loc}, Within 500 km"></div><span>No listings found</span></body></html>'
    payload={"require":[["ScheduledServerJS","handle",None,[{"__bbox":{"result":{"data":{"marketplace_search":{"feed_units":{"edges":[{"node":{"listing":l}} for l in items]}}}}}}]]]}
    tiles=''.join(f'<a href="/marketplace/item/{l["id"]}/">{l["listing_price"]["formatted_amount"]}\n{l["marketplace_listing_title"]}\n{l["location"]["reverse_geocode"]["city"]}</a>' for l in items)
    return f'<html><body><div role="button" aria-label="Location: {loc}, Within 500 km"></div><script type="application/json" data-sjs>{json.dumps(payload)}</script><div style="white-space:pre">{tiles}</div></body></html>'
ITEM='''<html><body><h1>Item</h1><div role="button" aria-label="Email seller" onclick="document.getElementById('dlg').style.display='block'">Email seller</div>
<div id="dlg" role="dialog" style="display:none"><textarea id="ta"></textarea><div role="button">Send email</div></div></body></html>'''
def fb_route(route):
    u=urlparse(route.request.url); p=u.path
    m=re.match(r'/marketplace/([^/]+)/search/?',p)
    if m: return route.fulfill(status=200,content_type='text/html',body=search_page(m.group(1),parse_qs(u.query).get('query',[''])[0]))
    if p.startswith('/marketplace/item/'): return route.fulfill(status=200,content_type='text/html',body=ITEM)
    return route.fulfill(status=200,content_type='text/html',body='<html><body>FB home</body></html>')
def cdn_route(route):
    url=route.request.url
    m={'leaflet.min.js':NM+'/leaflet/dist/leaflet.js','leaflet.min.css':NM+'/leaflet/dist/leaflet.css','leaflet.markercluster.min.js':NM+'/leaflet.markercluster/dist/leaflet.markercluster.js','MarkerCluster.min.css':NM+'/leaflet.markercluster/dist/MarkerCluster.css','MarkerCluster.Default.min.css':NM+'/leaflet.markercluster/dist/MarkerCluster.Default.css'}
    for k,v in m.items():
        if url.endswith(k): return route.fulfill(path=v)
    route.fulfill(status=404,body='')
COORDS={'ljubljana':(46.05,14.5,'si'),'kranj':(46.24,14.35,'si'),'maribor':(46.55,15.64,'si'),'salzburg':(47.8,13.04,'at'),'warszawa':(52.23,21.0,'pl'),'łódź':(51.76,19.45,'pl')}
def photon(route):
    q=parse_qs(urlparse(route.request.url).query)['q'][0].split(',')[0].strip().lower()
    c=COORDS.get(q)
    feats=[{"geometry":{"coordinates":[c[1],c[0]]},"properties":{"countrycode":c[2]}}] if c else []
    route.fulfill(status=200,content_type='application/json',body=json.dumps({"features":feats}))
INIT='''(()=>{ if(!/facebook\\.com$|^127\\.0\\.0\\.1$/.test(location.hostname)) return;
window.GM={getValue:(k)=>window.__gm('get',k,null),setValue:(k,v)=>window.__gm('set',k,v),deleteValue:(k)=>window.__gm('del',k,null)};
const run=()=>{ %s };
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',run); else run(); })();''' % USERSCRIPT
errors=[]
with sync_playwright() as pw:
    b=pw.chromium.launch()
    ctx=b.new_context(viewport={'width':1400,'height':900})
    def gm(source,op,k,v):
        if op=='get': return GMSTORE.get(k)
        if op=='set': GMSTORE[k]=v
        if op=='del': GMSTORE.pop(k,None)
    ctx.expose_binding('__gm',gm)
    ctx.add_init_script(INIT)
    ctx.route('https://www.facebook.com/**',fb_route)
    ctx.route('https://cdnjs.cloudflare.com/**',cdn_route)
    ctx.route('https://photon.komoot.io/**',photon)
    ctx.route('https://api.frankfurter.app/**',lambda r:r.fulfill(status=200,content_type='application/json',body=json.dumps({"rates":{"PLN":4.25,"SEK":11.0}})))
    ctx.route('https://*.tile.openstreetmap.org/**',lambda r:r.fulfill(status=200,content_type='image/gif',body=b'GIF89a\x01\x00\x01\x00\x00\x00\x00;'))
    page=ctx.new_page()
    page.on('pageerror',lambda e:errors.append('app: '+str(e)))
    ctx.on('page',lambda p:p.on('pageerror',lambda e:errors.append('fb: '+str(e))))
    page.goto('http://127.0.0.1:8765/index.html')
    page.wait_for_timeout(1500)
    assert page.is_hidden('#helperNote'), 'helper not detected'
    print('helper detected:', page.text_content('#helperStatus'))
    page.click('[data-preset=none]')
    for cc in ['SI','AT','PL']: page.click(f'.chip:has-text("{cc}")')
    print('center info:', page.text_content('#centerInfo'))
    page.fill('#q','hexacharger')
    with ctx.expect_page() as popinfo:
        page.click('#goBtn')
    pop=popinfo.value
    page.wait_for_selector('#progress:not(.hidden)')
    t0=time.time()
    while time.time()-t0<60:
        if page.is_hidden('#progress'): break
        page.wait_for_timeout(500)
    print('search took %.1fs'%(time.time()-t0))
    page.wait_for_timeout(2500)
    titles=page.eval_on_selector_all('.card .title','els=>els.map(e=>e.textContent)')
    print('results:', titles)
    print('info:', page.text_content('#resultsInfo'))
    assert 'Samsung charger' not in titles and 'Dodge Charger 2016' not in titles, 'strict filter failed'
    assert set(titles)>={'BetaFPV HexaCharger 1S','Hexa Charger + batteries','Ladegerät hexacharger neu','Ładowarka HexaCharger BetaFPV'}, 'missing results'
    metas=page.eval_on_selector_all('.card .meta','els=>els.map(e=>e.textContent)')
    print('metas:', metas)
    prices=page.eval_on_selector_all('.card .price','els=>els.map(e=>e.textContent)')
    print('prices:', prices)
    nm=page.evaluate('document.querySelectorAll(".leaflet-marker-icon").length')
    print('map markers/clusters:', nm)
    page.screenshot(path='/tmp/shot_results.png')
    # strict off shows junk
    page.uncheck('#strict'); n2=page.eval_on_selector_all('.card','e=>e.length'); page.check('#strict')
    print('with strict off:', n2)
    # message flow
    page.click('.card:has-text("Ładowarka") button[data-act=msg]')
    print('msg lang:', page.input_value('#mLang')); print('msg text:', page.input_value('#mText'))
    page.screenshot(path='/tmp/shot_modal.png')
    with ctx.expect_page() as ip:
        page.click('#mOpen')
    item=ip.value
    item.wait_for_timeout(2500)
    print('prefilled:', item.input_value('#ta'))
    assert 'HexaCharger' in item.input_value('#ta')
    # save watch + star
    page.click('.card:has-text("Ljubljana") button[data-act=star]')
    page.click('#saveWatch')
    page.click('.tabs button[data-view=watches]')
    print('watch:', page.text_content('#watchList').strip()[:120])
    page.click('.tabs button[data-view=saved]')
    print('saved count:', page.text_content('#cntSaved'))
    page.click('.tabs button[data-view=results]')
    page.click('[data-preset=all]'); page.check('#showCircles'); page.wait_for_timeout(500); print('all europe:', page.text_content('#centerInfo')); page.select_option('#mode','thorough'); print('thorough:', page.text_content('#centerInfo')); page.select_option('#mode','fast')
    page.screenshot(path='/tmp/shot_circles.png')
    # query syntax
    chk=page.evaluate('''() => { const A=window.__FRS_APP; return [
      A.titleMatches('RadioMaster Pocket ELRS', '+radio +master +pocket'),
      A.titleMatches('Radio pocket knife', '+radio +master +pocket'),
      A.titleMatches('Radiomaster pocket case', '+radio +master +pocket -case'),
      A.titleMatches('BetaFPV HexaCharger', 'hexa charger'),
      A.titleMatches('Hexa Charger battery', '"hexa charger" -battery'),
      A.parseQuery('+radio +master -case "x y"').searchText ] }''')
    print('syntax:', chk)
    assert chk[:5]==[True,False,False,True,False], 'query syntax'
    # reload in the middle of a search: results must still arrive
    page.click('[data-preset=none]')
    for cc in ['SI','AT','PL']: page.click(f'.chip:has-text("{cc}")')
    with ctx.expect_page() as p2: page.click('#goBtn')
    page.wait_for_timeout(1500); page.reload(); page.wait_for_timeout(1000)
    print('after reload progress visible:', page.is_visible('#progress'))
    t0=time.time()
    while time.time()-t0<40 and page.is_visible('#progress'): page.wait_for_timeout(500)
    page.wait_for_timeout(1500)
    n3=page.eval_on_selector_all('.card','e=>e.length'); print('results after mid-search reload:', n3)
    assert n3>=4, 'resume failed'
    # per-search view + history + gone detection
    def run(q):
        page.fill('#q', q)
        page.click('#goBtn'); page.wait_for_timeout(600)
        print('  toast:', page.text_content('#toast'), '| prog:', page.is_visible('#progress'))
        t0=time.time()
        while time.time()-t0<40 and page.is_visible('#progress'): page.wait_for_timeout(400)
        page.wait_for_timeout(800)
        return page.eval_on_selector_all('.card .title','els=>els.map(e=>e.textContent)')
    page.uncheck('#useOthers')
    t1=run('hexacharger'); t2=run('betafpv')
    print('ids:', page.evaluate('''() => [...document.querySelectorAll('.card')].map(c=>c.dataset.id+'|'+c.querySelector('.src').textContent)'''))
    print('view betafpv:', t2, '| history:', page.text_content('#history').strip()[:120])
    assert all('beta' in x.lower() for x in t2) and len(t2)>=1
    for k in list(DATA): DATA[k]=[l for l in DATA[k] if l['id']!='1003']
    t3=run('hexacharger')
    print('after 1003 removed:', t3)
    assert 'Hexa Charger + batteries' not in t3
    page.check('#showGone'); page.wait_for_timeout(300)
    gone=page.evaluate('''() => [...document.querySelectorAll('.card')].filter(c=>c.textContent.includes('gone?')).map(c=>c.querySelector('.title').textContent)''')
    print('gone shown:', gone); assert 'Hexa Charger + batteries' in gone
    page.uncheck('#showGone')
    # mobile
    m=b.new_page(viewport={'width':390,'height':844}); m.goto('http://127.0.0.1:8765/index.html'); m.wait_for_timeout(800); m.click('[data-view=results]'); m.screenshot(path='/tmp/shot_mobile.png',full_page=False)
    print('GM keys left:', [k for k in GMSTORE if not k.startswith('job:')])
    print('errors:', errors)
    b.close()
srv.shutdown()
