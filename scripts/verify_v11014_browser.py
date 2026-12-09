#!/usr/bin/env python3
"""Optional Chromium/Playwright regression; simulated HTTP and WebSocket only.
Run from the project root: PYTHONPATH=. python scripts/verify_v11014_browser.py
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
from jinja2 import Environment,FileSystemLoader
from tempfile import TemporaryDirectory
import re, os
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
html=re.sub(r'<script\b[^>]*src="[^"]+"[^>]*></script>','',html);html=re.sub(r'<link\b[^>]*href="[^"]+"[^>]*>','',html)
with TemporaryDirectory() as tmp,sync_playwright() as p:
 settings=SettingsStore(Path(tmp)/'settings.json').get();settings['audio']['global_enabled']=False
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox']);page=b.new_page(viewport={'width':1920,'height':1080});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(html);page.add_style_tag(content=(root/'static/css/styles.css').read_text())
 page.evaluate('''({cfg,settings,pvs})=>{const storage={};Object.defineProperty(window,'sessionStorage',{value:{getItem:k=>storage[k]??null,setItem:(k,v)=>storage[k]=String(v),removeItem:k=>delete storage[k]}});window.fetch=async url=>({ok:true,json:async()=>url==='/api/config'?cfg:url==='/api/settings'?settings:[]});window.WebSocket=class extends EventTarget{static OPEN=1;constructor(){super();this.readyState=0;setTimeout(()=>{this.readyState=1;this.dispatchEvent(new Event('open'))},0)}send(raw){const o=JSON.parse(raw);if(o.action==='subscribe')for(const k of o.selections){const names=pvs[k];const data=JSON.stringify({type:'snapshot',selection:k,pvnames:names,samples:names.map((n,i)=>({pvname:n,value:i%2?22.28:43.59,value_text:i%2?'22.28':'43.59',connected:true,severity:0}))});setTimeout(()=>this.dispatchEvent(new MessageEvent('message',{data})),0)}}close(){this.readyState=3}}}''',dict(cfg=cfg,settings=settings,pvs=SELECTION_TO_PVS))
 for f in ['vendor/echarts.min.js','js/charts.js','js/app.js']:page.add_script_tag(content=(root/'static'/f).read_text())
 # Both launchers use the same CSS box and icon size.
 sizes=page.evaluate("""()=>{const r=document.querySelector('.rotation-launcher'),m=document.querySelector('.multiview-launcher-button');return [r,m,r.querySelector('svg'),m.querySelector('svg')].map(e=>[e.getBoundingClientRect().width,e.getBoundingClientRect().height]);}""");print('Launcher dimensions',sizes);assert sizes[0]==sizes[1] and sizes[2]==sizes[3],sizes
 for viewport in [(1920,1080),(3840,2160)]:
  page.set_viewport_size(dict(width=viewport[0],height=viewport[1]));page.wait_for_timeout(200)
  styles=page.evaluate('''()=>['.rotation-launcher','.multiview-launcher-button'].map(sel=>{const svg=document.querySelector(sel+' svg'),s=getComputedStyle(svg);return {width:s.width,height:s.height,stroke:s.stroke,weight:s.strokeWidth,frame:svg.querySelector('rect').getAttribute('width')}})''')
  assert styles[0]==styles[1],styles
 page.set_viewport_size(dict(width=1920,height=1080));page.wait_for_timeout(200)
 page.locator('[data-main="BO"]').click()
 secondary_sizes=page.evaluate("""()=>{const r=document.querySelector('.rotation-launcher'),m=document.querySelector('.multiview-launcher-button');return [r,m,r.querySelector('svg'),m.querySelector('svg')].map(e=>[e.getBoundingClientRect().width,e.getBoundingClientRect().height]);}""");print('Subsystem launcher dimensions',secondary_sizes);assert secondary_sizes[0]==secondary_sizes[1] and secondary_sizes[2]==secondary_sizes[3],secondary_sizes
 page.evaluate("sessionStorage.setItem('sirius.temperature_dashboard.screen_rotation', JSON.stringify({seconds:15,items:[{key:'TS::DIPOLES',seconds:10}]}))")
 page.locator('[data-action="screen-rotation"]').click();assert page.locator('#rotation-period').input_value()=='15';assert page.locator('[data-rotation-key="TS::DIPOLES"]').is_checked();assert page.locator('[data-rotation-seconds="0"]').input_value()=='10';page.locator('[data-rotation-seconds="0"]').fill('');assert page.locator('#rotation-title').inner_text()=='SCREEN CYCLE';assert page.locator('#rotation-start').inner_text()=='START CYCLE';assert int(page.locator('#rotation-choices .global-multiview-system-name').first.evaluate('e=>getComputedStyle(e).fontWeight'))>=700;page.locator('[data-rotation-key="TS::DIPOLES"]').check();page.locator('[data-rotation-key="BO::VACUUM CHAMBER"]').check();assert int(page.locator('#rotation-order .rotation-order-name strong').first.evaluate('e=>getComputedStyle(e).fontWeight'))>=700;page.locator('#rotation-period').fill('5');page.locator('#rotation-start').click();page.locator('#rotation-position').wait_for();assert page.locator('#rotation-position').inner_text()=='1/2';page.wait_for_function("document.getElementById('rotation-position')?.textContent === '2/2'",timeout=9000);page.locator("#rotation-progress").click();page.locator('[data-rotation-action="previous"]').click();assert page.locator('[data-rotation-action="pause"]').inner_text()=='PAUSE';page.locator('[data-rotation-action="pause"]').click();assert page.locator('[data-rotation-action="pause"]').inner_text()=='RESUME';assert page.locator('[data-rotation-action="pause"]').get_attribute('aria-pressed')=='true';page.locator('[data-rotation-action="next"]').click();print('next',page.locator('#rotation-position').inner_text());page.locator('[data-rotation-action="previous"]').click();print('previous',page.locator('#rotation-position').inner_text());page.locator('[data-rotation-action="pause"]').click();assert page.locator('[data-rotation-action="pause"]').inner_text()=='PAUSE';assert page.locator('[data-rotation-action="pause"]').get_attribute('aria-pressed')=='false';page.locator('[data-rotation-action="pause"]').click();page.wait_for_timeout(500)
 # Real ECharts geometry with fonts and viewport representative of Figure 1.
 out=page.evaluate('''()=>{const c=echarts.getInstanceByDom(document.querySelector('.chart-canvas'));const model=c.getModel().getSeriesByIndex(0),data=model.getData();const rect=c.getModel().getComponent('grid').coordinateSystem.getRect();const shapes=[];for(let i=0;i<data.count();i++){let e=data.getItemGraphicEl(i);if(e)shapes.push({x:e.shape.x,w:e.shape.width});}return {rect:{x:rect.x,y:rect.y,w:rect.width,h:rect.height},shapes,global:!!document.querySelector('.global-audio-scope'),local:!!document.querySelector('.local-audio-button'),errors:[]}}''');print(out)
 assert out['global'] and out['local'];assert len(out['shapes'])>=2
 for x,y in zip(out['shapes'],out['shapes'][1:]):assert abs((y['x']-x['x']-x['w'])/(y['x']-x['x'])-0.10)<0.001,(x,y)
 # exercise actual canvas render at large fonts, short panel, clipped/negative values
 result=page.evaluate("""async()=>{const panel=document.createElement('section');panel.style.cssText='position:fixed;left:0;top:0;width:1100px;z-index:9999';panel.innerHTML='<div class="chart-panel-title"></div><div class="threshold-summary"></div><div style="position:relative"><div class="chart-canvas" style="width:1100px;height:190px;min-height:0"></div><div class="external-label-layer"></div></div><div class="hover-info"></div>';document.body.append(panel);const names=Array.from({length:8},(_,i)=>'TS-Fam:PS-B:HeatSinkTemperatureIIBMod'+(i+1)+'-Mon');const t=new TempCharts.TemperatureChart(panel,'TS::DIPOLES','TEST',names,{font_family:'Arial',font_scale:11});t.setOperationMode('mode_2');t.updateSamples(names.map((n,i)=>({pvname:n,connected:true,value:[43.59,44.12,43.28,37.9,22.46,22.65,-8,0][i]})));const cases=[];for(const [height,font,lo,hi,width,mode] of [[190,48,0,50,1100,'mode_2'],[280,72,-10,50,1100,'mode_2'],[430,36,20,45,1100,'mode_2'],[210,48,35,42,1100,'mode_2'],[100,72,0,50,1100,'mode_2'],[600,72,0,50,1920,'mode_1'],[240,72,-10,50,450,'mode_1'],[210,48,20,25,450,'mode_2'],[1050,72,-10,50,3840,'mode_1']]){panel.style.width=width+'px';t.canvas.style.width=width+'px';t.setOperationMode(mode);t.canvas.style.height=height+'px';t.resize();t.setDisplay({font_family:'Arial',x_axis_font_size:font,y_axis_font_size:font,show_bar_values:true,axis_pv_fields:['first','middle','last']});t.setLimits({bottom_limit:lo,top_limit:hi});await new Promise(r=>setTimeout(r,100));const g=t.chart.getModel().getComponent('grid').coordinateSystem.getRect();const d=t.chart.getModel().getSeriesByIndex(0).getData();let bad=[],visible=0;for(let i=0;i<d.count();i++){const e=d.getItemGraphicEl(i),txt=e&&e.getTextContent();if(!txt||txt.ignore||txt.invisible)continue;const r=txt.getBoundingRect().clone();if(txt.getComputedTransform())r.applyTransform(txt.getComputedTransform());visible++;if(r.y<g.y-1||r.y+r.height>g.y+g.height+1)bad.push({i,y:r.y,h:r.height,top:g.y,bottom:g.y+g.height});}const base=t.canvas.getBoundingClientRect();for(const label of panel.querySelectorAll('.external-reading-text')){const r=label.getBoundingClientRect();visible++;if(r.top<base.top+g.y-1||r.bottom>base.top+g.y+g.height+1)bad.push({external:true,y:r.top-base.top,h:r.height,top:g.y,bottom:g.y+g.height});}const title=t.chart.getZr().storage.getDisplayList().filter(e=>e.style?.text==='Temperature [°C]');const titleBounds=title.map(e=>{const r=e.getBoundingRect().clone();if(e.getComputedTransform())r.applyTransform(e.getComputedTransform());return {x:r.x,y:r.y,w:r.width,h:r.height};});cases.push({height,font,visible,bad,titleBounds,width:t.canvas.clientWidth});}t.dispose();panel.remove();return cases;}""");print('Label geometry:',result);assert all(not x['bad'] for x in result),result
 for case in result:
  assert case['titleBounds'] or case['height']<=100,case
  for r in case['titleBounds']:
   assert r['x']>=-0.5 and r['y']>=-0.5 and r['x']+r['w']<=case['width']+0.5 and r['y']+r['h']<=case['height']+0.5,case
 # X-axis clipping regression: dense BO vacuum chamber PVs, zoom, aliases, long text and narrow tiles.
 xresult=page.evaluate("""async()=>{
  const panel=document.createElement('section');panel.style.cssText='position:fixed;left:0;top:0;width:1920px;z-index:9999';
  panel.innerHTML='<div class="chart-panel-title"></div><div class="threshold-summary"></div><div style="position:relative"><div class="chart-canvas" style="width:1920px;height:600px;min-height:0"></div><div class="external-label-layer"></div></div><div class="hover-info"></div>';document.body.append(panel);
  const names=Array.from({length:150},(_,i)=>'BO-'+String(i+1).padStart(3,'0')+'U:VA-PT100-BG:Temperature-Mon');
  const t=new TempCharts.TemperatureChart(panel,'BO::VACUUM CHAMBER','TEST',names,{font_family:'Arial',font_scale:11});
  t.updateSamples(names.map(n=>({pvname:n,connected:true,value:24})));
  const results=[];
  for(const [w,h,xf,yf,gap,zoom,thermal,show] of [[1920,600,24,24,5,[0,100],false,true],[1920,600,36,24,5,[0,100],false,true],[1100,430,48,36,3,[0,100],true,true],[3840,1050,72,72,5,[0,100],false,true],[850,320,24,11,1,[20,45],false,true],[450,210,36,48,2,[60,85],true,true],[450,210,36,48,2,[60,85],true,false],[100,90,72,72,1,[0,100],false,true]]){
   panel.style.width=w+'px';t.canvas.style.width=w+'px';t.canvas.style.height=h+'px';t.resize();
   t.setOperationMode(thermal?'mode_2':'mode_1');t.setDisplay({font_family:'Arial',x_axis_font_size:xf,y_axis_font_size:yf,axis_pv_fields:['first','middle','last'],axis_label_gap:gap,show_x_axis_labels:show,pv_aliases:{[names[0]]:'BO-ALIAS · VERY LONG SENSOR NAME'}});t._setZoom(zoom);await new Promise(r=>setTimeout(r,150));
   const g=t.chart.getModel().getComponent('grid').coordinateSystem.getRect();const bad=[];let count=0;
   for(const e of t.chart.getZr().storage.getDisplayList()){
    const text=e.style?.text;if(typeof text!=='string'||!text.startsWith('BO-')||e.ignore||e.invisible)continue;
    const r=e.getBoundingRect().clone();if(e.getComputedTransform())r.applyTransform(e.getComputedTransform());count++;
    if(r.x<-.5||r.x+r.width>w+.5||r.y<g.y+g.height-.5||r.y+r.height>h+.5)bad.push({text,x:r.x,y:r.y,w:r.width,h:r.height});
   }
   results.push({w,h,xf,show,count,bad,grid:{left:g.x,bottom:g.y+g.height}});
  }
  t.dispose();panel.remove();return results;
 }""");print('X-axis bounds:',xresult)
 for case in xresult:
  assert not case['bad'],case
  if case['show'] and case['w']>=450: assert case['count']>0,case
  if not case['show']: assert case['count']==0,case
 page.locator('[data-rotation-action="stop"]').click();page.locator('.landing-view').wait_for();assert not errors,errors;b.close()
print('Browser Screen Cycle + saved sequence compatibility + 10% bar gaps + X/Y axis geometry + audio scopes OK')
