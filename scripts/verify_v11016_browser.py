#!/usr/bin/env python3
"""Optional Chromium/Playwright branding and compact Screen Cycle regression; simulated HTTP and WebSocket only.
Run from the project root: PYTHONPATH=. python scripts/verify_v11016_browser.py
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
from jinja2 import Environment,FileSystemLoader
from tempfile import TemporaryDirectory
import re, os, base64
from temperature_dashboard.pv_config import MAIN_BLOCKS,PV_COUNT,UNIQUE_PV_COUNT,monitorable_keys,pvs_for_main,secondary_blocks,selection_key,pvs_for_selection
SELECTION_TO_PVS={k:pvs_for_selection(*k.split("::",1)) for k in monitorable_keys()}
from temperature_dashboard.settings_store import SettingsStore
root=Path.cwd();systems=[]
for main in MAIN_BLOCKS:
 subs=[dict(name=sub,key=selection_key(main,sub),pv_count=len(SELECTION_TO_PVS[selection_key(main,sub)]),pvnames=list(SELECTION_TO_PVS[selection_key(main,sub)])) for sub in secondary_blocks(main)]
 direct=None if subs else selection_key(main)
 systems.append(dict(name=main,pv_count=len(pvs_for_main(main)),secondary_count=len(subs),secondaries=subs,direct_key=direct,direct_pvnames=list(SELECTION_TO_PVS[direct]) if direct else []))
cfg=dict(systems=systems,pv_count=PV_COUNT,unique_pv_count=UNIQUE_PV_COUNT,monitorable_keys=list(monitorable_keys()),version=(root/'VERSION').read_text().strip(),title='SiriusTemp',simulation=True,backend='TEST')
html=Environment(loader=FileSystemLoader(root/'templates')).get_template('index.html').render(title=cfg['title'],version=cfg['version'],url_for=lambda endpoint,filename:'/static/'+filename)
icons=re.findall(r'<link rel="icon"[^>]*href="([^"]+)"[^>]*>',html)
assert len(icons)==1 and icons[0].startswith('data:image/svg+xml;base64,')
assert base64.b64decode(icons[0].split(',',1)[1],validate=True)==(root/'static/img/siriustemp-favicon.svg').read_bytes()
html=re.sub(r'<script\b[^>]*src="[^"]+"[^>]*></script>','',html);html=re.sub(r'<link\b[^>]*rel="stylesheet"[^>]*>','',html)
with TemporaryDirectory() as tmp,sync_playwright() as p:
 settings=SettingsStore(Path(tmp)/'settings.json').get();settings['audio']['global_enabled']=False
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox']);page=b.new_page(viewport={'width':1920,'height':1080});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(html);page.add_style_tag(content=(root/'static/css/styles.css').read_text())
 page.evaluate('''({cfg,settings,pvs})=>{const storage={};Object.defineProperty(window,'sessionStorage',{value:{getItem:k=>storage[k]??null,setItem:(k,v)=>storage[k]=String(v),removeItem:k=>delete storage[k]}});window.fetch=async url=>({ok:true,json:async()=>url==='/api/config'?cfg:url==='/api/settings'?settings:[]});window.WebSocket=class extends EventTarget{static OPEN=1;constructor(){super();this.readyState=0;setTimeout(()=>{this.readyState=1;this.dispatchEvent(new Event('open'))},0)}send(raw){const o=JSON.parse(raw);if(o.action==='subscribe')for(const k of o.selections){const names=pvs[k];const data=JSON.stringify({type:'snapshot',selection:k,pvnames:names,samples:names.map((n,i)=>({pvname:n,value:i%2?22.28:43.59,value_text:i%2?'22.28':'43.59',connected:true,severity:0}))});setTimeout(()=>this.dispatchEvent(new MessageEvent('message',{data})),0)}}close(){this.readyState=3}}}''',dict(cfg=cfg,settings=settings,pvs=SELECTION_TO_PVS))
 for f in ['vendor/echarts.min.js','js/charts.js','js/app.js']:page.add_script_tag(content=(root/'static'/f).read_text())

 page.locator('.siriustemp-wordmark').wait_for()
 assert page.title() == 'SiriusTemp'
 assert page.locator('link[rel="icon"]').get_attribute('href') == icons[0]
 assert page.evaluate('async uri => {const i = new Image(); i.src = uri; await i.decode(); return i.naturalWidth > 0;}', icons[0])
 assert page.locator('.siriustemp-wordmark').inner_text() == 'SiriusTemp'
 assert page.locator('.siriustemp-tagline').inner_text() == 'Real-time Temperature Monitoring'
 # about:blank does not serve the real static paths. Inline the original
 # packaged assets for the visual check, after validating the DOM URLs.
 logo=page.locator('.siriustemp-logo');assert logo.get_attribute('src') == '/static/img/siriustemp.svg'
 assert page.locator('.siriustemp-lnls-logo').count() == 0
 assert 'OPA Group' in page.locator('.siriustemp-signature').text_content()
 for selector,name,mime in [('.siriustemp-logo','siriustemp.svg','image/svg+xml')]:
  data='data:'+mime+';base64,'+base64.b64encode((root/'static/img'/name).read_bytes()).decode()
  page.locator(selector).evaluate('(e,src)=>e.src=src',data)
  page.wait_for_function('sel=>document.querySelector(sel).naturalWidth>0',arg=selector)
 for name in ('audio_on.png','audio_mute.png'):
  data='data:image/png;base64,'+base64.b64encode((root/'static/img'/name).read_bytes()).decode()
  page.evaluate('({name,data})=>document.querySelectorAll(`img[src="/static/img/${name}"]`).forEach(e=>e.src=data)',{'name':name,'data':data})
 background='data:image/png;base64,'+base64.b64encode((root/'static/img/cnpem_aerea.png').read_bytes()).decode()
 page.locator('.landing-view').evaluate('(e,src)=>e.style.backgroundImage=`linear-gradient(rgba(25,29,37,.70),rgba(25,29,37,.40)), url("${src}")`', background)
 widths=[]
 for width,height in [(1920,1080),(3840,2160),(1920,1200)]:
  page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(350)
  bounds=page.evaluate("""()=>{let b=document.querySelector('.landing-branding').getBoundingClientRect();let t=document.querySelector('.landing-utility-actions').getBoundingClientRect();let w=document.querySelector('.siriustemp-wordmark');return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,toolbarBottom:t.bottom,toolbarLeft:t.left,toolbarRight:t.right,font:parseFloat(getComputedStyle(w).fontSize),profile:document.documentElement.dataset.layoutProfile,bodyWidth:document.documentElement.scrollWidth}}""")
  print(width,height,bounds)
  assert bounds['left']>=0 and bounds['right']<=width and bounds['bottom']<=height,bounds
  assert bounds['bodyWidth']<=width,bounds
  assert bounds['top']>=bounds['toolbarBottom'] or bounds['right']<=bounds['toolbarLeft'] or bounds['left']>=bounds['toolbarRight'],bounds
  widths.append(bounds['font'])
  if width==1920 and height==1080 and os.environ.get('BRAND_PREVIEW'):page.screenshot(path=os.environ['BRAND_PREVIEW'])
 assert widths[1]>widths[0],widths
 page.set_viewport_size({'width':1920,'height':1080});page.wait_for_timeout(250)
 # Verify both launchers share the centered row on every subsystem selector.
 for sys in [x for x in systems if x['secondary_count']]:
  page.locator('[data-main]').filter(has=page.locator('.system-button-title',has_text=re.compile('^'+re.escape(sys['name'])+'$'))).click()
  pair=page.locator('.selector-actions')
  multi=pair.locator('[data-action="multi"]'); cycle=pair.locator('[data-action="screen-rotation"]')
  assert pair.locator('button').count()==2
  assert page.locator('.secondary-utility-actions [data-action="screen-rotation"]').count()==0
  assert page.locator('[data-action="screen-rotation"]').count()==1
  for width,height in [(1360,622),(1920,1080),(1920,1200),(3840,2160),(640,900)]:
   page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(160)
   m=multi.bounding_box(); c=cycle.bounding_box(); r=pair.bounding_box()
   assert abs(m['y']-c['y'])<1 and abs(m['height']-c['height'])<1 and abs(m['width']-c['width'])<1,(sys['name'],width,m,c)
   assert 0<=m['x'] and m['x']+m['width']<c['x'] and c['x']+c['width']<=width,(sys['name'],width,m,c)
   assert abs((m['x']+c['x']+c['width'])/2-(r['x']+r['width']/2))<1,(sys['name'],width,m,c,r)
   if sys['name']=='TB' and width==1360 and os.environ.get('SELECTOR_PREVIEW'):page.screenshot(path=os.environ['SELECTOR_PREVIEW'])
  page.set_viewport_size({'width':1920,'height':1080});page.wait_for_timeout(180)
  multi.click();assert multi.get_attribute('aria-pressed')=='true'
  multi.click();assert multi.get_attribute('aria-pressed')=='false'
  cycle.click();assert page.locator('#screen-rotation-modal').is_visible()
  page.locator('[data-action="close-rotation"]').last.click();assert page.locator('#screen-rotation-modal').is_hidden()
  page.locator('[data-action="home"]').click()
  assert page.locator('.landing-utility-actions [data-action="screen-rotation"]').count()==1
  print('Subsystem launcher layout and both actions: OK',sys['name'])
 page.locator('[data-main="BO"]').click()
 assert page.locator('.secondary-view-title').inner_text()=='BO · Temperature'
 assert page.locator('.secondary-view-subtitle').inner_text().startswith('SiriusTemp')
 # Reuse a pre-rename saved cycle exactly as stored by 1.10.15.
 page.evaluate("sessionStorage.setItem('sirius.temperature_dashboard.screen_rotation', JSON.stringify({seconds:15,items:[{key:'TS::DIPOLES',seconds:10},{key:'BO::VACUUM CHAMBER',seconds:30}]}))")
 page.locator('[data-action="screen-rotation"]').click()
 assert page.locator('#rotation-period').input_value()=='15'
 assert page.locator('[data-rotation-seconds="0"]').input_value()=='10'
 # Short first screen for automatic-transition coverage.
 page.locator('[data-rotation-seconds="0"]').fill('5')
 page.locator('#rotation-start').click()
 position=page.locator('#rotation-position');position.wait_for()
 controls=page.locator('#rotation-playback');toggle=page.locator('#rotation-progress-toggle');progress=page.locator('#rotation-progress')
 pause=page.locator('[data-rotation-action="pause"]');next_button=page.locator('[data-rotation-action="next"]');prev=page.locator('[data-rotation-action="previous"]')
 assert position.inner_text()=='1/2'
 assert page.locator('.monitor-subtitle').inner_text().startswith('SiriusTemp')
 assert controls.is_hidden() and toggle.get_attribute('aria-expanded')=='false'
 assert page.locator('#rotation-countdown').count()==0
 assert page.locator('.rotation-status').inner_text().strip()=='1/2'
 page.wait_for_function("document.getElementById('rotation-progress').value > 2")
 page.wait_for_function("document.getElementById('rotation-position')?.textContent === '2/2'",timeout=10000)
 assert controls.is_hidden(), 'Auto-transition must not reveal controls'
 # Clicking the actual progress bar, not the chart counter, reveals the menu.
 page.locator('#rotation-position').click();assert controls.is_hidden()
 progress.click();assert controls.is_visible() and toggle.get_attribute('aria-expanded')=='true'
 assert controls.locator('button').count()==5
 pause.click();assert pause.inner_text()=='RESUME'
 frozen=progress.evaluate('e=>e.value');page.wait_for_timeout(500);assert progress.evaluate('e=>e.value')==frozen
 assert progress.get_attribute('data-paused')=='true'
 # Open/close at each display profile without moving/resizing the chart.
 for width,height in [(1920,1080),(3840,2160),(1920,1200),(1280,720),(640,900)]:
  page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(250)
  assert controls.is_visible()
  before=page.locator('#monitor-grid').bounding_box(); box=controls.bounding_box();bar=progress.bounding_box()
  assert box['x']>=-0.5 and box['x']+box['width']<=width+.5,(width,box)
  assert bar['width']>40 and bar['height']>=6,(width,bar)
  progress.click();assert controls.is_hidden() and toggle.get_attribute('aria-expanded')=='false'
  after=page.locator('#monitor-grid').bounding_box()
  assert before==after,(width,before,after)
  toggle.press('Enter');assert controls.is_visible()
  assert page.locator('#rotation-position').inner_text()=='2/2'
  if width==1920 and height==1080 and os.environ.get('CYCLE_OPEN_PREVIEW'):page.screenshot(path=os.environ['CYCLE_OPEN_PREVIEW'])
  print('Compact controls bounds and stable chart geometry:',width,height,box)
 page.set_viewport_size({'width':1920,'height':1080});page.wait_for_timeout(250)
 # Keyboard dismissal and outside dismissal. The bar itself never pauses the cycle.
 toggle.press('Escape');assert controls.is_hidden() and toggle.evaluate('e=>e===document.activeElement')
 progress.click();page.locator('.monitor-title').click();assert controls.is_hidden()
 if os.environ.get('CYCLE_CLOSED_PREVIEW'):page.screenshot(path=os.environ['CYCLE_CLOSED_PREVIEW'])
 progress.click();next_button.click();assert position.inner_text()=='1/2' and controls.is_visible()
 assert pause.inner_text()=='RESUME' and progress.evaluate('e=>e.value')==0
 prev.click();assert position.inner_text()=='2/2' and controls.is_visible()
 pause.click();assert pause.inner_text()=='PAUSE'
 page.wait_for_function("document.getElementById('rotation-progress').value > 0")
 # Closing the popup while running does not pause or reset the elapsed time.
 progress.click();assert controls.is_hidden()
 running=progress.evaluate('e=>e.value');page.wait_for_function('(v)=>document.getElementById("rotation-progress").value > v',arg=running)
 progress.click();page.locator('[data-rotation-action="edit"]').click();assert page.locator('#screen-rotation-modal').is_visible()
 page.locator('#rotation-start').click();assert position.inner_text()=='1/2' and controls.is_hidden()
 progress.click();page.locator('[data-rotation-action="stop"]').click();page.locator('.siriustemp-wordmark').wait_for()
 assert page.locator('.rotation-status').count()==0
 assert not errors,errors
 b.close()
print('SiriusTemp brand, inline favicon, responsive layout and compact Screen Cycle controls: OK')
