import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import {pageFunctions} from 'lighthouse/core/lib/page-functions.js';
import {stability,decide} from './gate.mjs';
import {installSdkCounter} from './tracking.mjs';
import {summarizeTrace} from './trace-summary.mjs';
import {interceptionPatterns} from './network-policy.mjs';

const experiment=process.env.LAB_EXPERIMENT||'menu';assert.ok(['menu','rail','observer'].includes(experiment));
const origin='https://excelkitchen.com',target=origin+(experiment!=='menu'?'/build/assets/app-BCnfThmR.js':'/js/storefront-mobile-menu.js?v=20261116');
const expected=experiment!=='menu'?{baseline:'52925f7b6db2862aa4d0a5cfa184642623c1b74600b46271aae5ea6c17e93428',candidate:experiment==='observer'?'401ea3dca2ea8ee71f55a8c932ff8def0a64c0c836456c0e8b94c3a11f72326f':'f05845062702af609a9195d6acde31f1cdbb0f3410be37c40fe9942a46dc9d20'}:{baseline:'a9b6fbaeffb5816658b1ac30f1cc338f0ce75e2463b15bd5e1506f4ab899d595',candidate:'7862460ac8a8320f933e8e67295a45380c368c6668fed14239e92c2f4b2b80cd'};
const sources=Object.fromEntries(Object.keys(expected).map(k=>[k,fs.readFileSync((experiment==='observer'&&k==='candidate'?'observer-':experiment!=='menu'?'rail-':'')+k+'.js')]));
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const report={status:'STARTING',production_deployment:false,source_hashes:expected,calibration:[],regressions:[],runs:[],invalid_attempts:[],machine:{platform:os.platform(),arch:os.arch(),cpus:os.cpus().length,cpu_model:os.cpus()[0].model,total_memory_mb:Math.round(os.totalmem()/1048576)},policy:{minimum_pairs_per_device:5,benchmark_cv_max:0.10,benchmark_max_min_ratio:1.25,paired_benchmark_ratio_max:1.20,median_lcp_and_tbt_must_not_increase:true,pair_lcp_max_increase:0.05,cls_median_delta_max:0.005,cls_absolute_max:0.1,tbt_improvement_all_5_pairs:true,tbt_median_reduction_min:0.05,tbt_absolute_reduction_min_ms:10,no_production_forms_or_writes:true,max_unscored_transport_retry_per_run:1,no_security_or_scored_metric_retry:true}};
report.experiment=experiment;
let active;
const cpu=()=>os.cpus().reduce((a,c)=>({idle:a.idle+c.times.idle,total:a.total+Object.values(c.times).reduce((s,v)=>s+v,0)}),{idle:0,total:0});
const machineLoad=(a,z)=>({cpu_percent:100*(1-(z.idle-a.idle)/(z.total-a.total)),free_memory_mb:Math.round(os.freemem()/1048576),loadavg:os.loadavg()});
async function launch(){const b=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,protocolTimeout:45000,args:['--no-first-run','--disable-dev-shm-usage']});active=b;const v=await b.version();if(report.chrome)assert.equal(v,report.chrome,'Chrome version changed within cycle');else report.chrome=v;return b;}
async function close(b){await b.close();if(active===b)active=null;}
async function intercept(p,variant){
  const c=await p.createCDPSession(),state={substitutions:0,blocked_writes:0,errors:[],served_sha:expected[variant],document_failures:[],document_responses:[]},requests=new Map();
  await c.send('Network.enable');await c.send('Network.setCacheDisabled',{cacheDisabled:true});
  c.on('Network.requestWillBeSent',e=>requests.set(e.requestId,{url:e.request.url,type:e.type}));
  c.on('Network.loadingFailed',e=>{const r=requests.get(e.requestId);if(r?.type==='Document'&&r.url===origin+'/en')state.document_failures.push({error:e.errorText,blockedReason:e.blockedReason??null})});
  c.on('Network.responseReceived',e=>{if(e.type==='Document'&&e.response.url===origin+'/en')state.document_responses.push({status:e.response.status,protocol:e.response.protocol,fromDiskCache:e.response.fromDiskCache})});
  await c.send('Fetch.enable',{patterns:interceptionPatterns(target)});
  c.on('Fetch.requestPaused',async e=>{try{
    if(e.responseStatusCode===undefined){
      if(e.request.method!=='GET'||/google-analytics\.com|\/g\/collect|\/collect\?|\/api\/v1\/analytics|\/api\/v1\/visitor|doubleclick\.net|googleadservices\.com|facebook\.com\/tr/.test(e.request.url)){state.blocked_writes++;await c.send('Fetch.fulfillRequest',{requestId:e.requestId,responseCode:204});}
      else await c.send('Fetch.continueRequest',{requestId:e.requestId});
      return;
    }
    assert.equal(e.request.url,target);assert.equal(e.responseStatusCode,200,'Menu response not HTTP 200');
    const raw=await c.send('Fetch.getResponseBody',{requestId:e.requestId});const original=raw.base64Encoded?Buffer.from(raw.body,'base64'):Buffer.from(raw.body);
    assert.equal(hash(original),expected.baseline,'Production menu differs from verified baseline');
    const headers=(e.responseHeaders||[]).filter(h=>!['content-length','content-encoding','transfer-encoding','etag'].includes(h.name.toLowerCase()));
    state.substitutions++;await c.send('Fetch.fulfillRequest',{requestId:e.requestId,responseCode:200,responseHeaders:headers,body:sources[variant].toString('base64')});
  }catch(err){state.errors.push({message:String(err.message),url:e.request.url,status:e.responseStatusCode??null,method:e.request.method});await c.send('Fetch.failRequest',{requestId:e.requestId,errorReason:'Failed'}).catch(()=>{});}});
  return state;
}
async function calibrate(){
  const b=await launch();try{const p=await b.newPage();await p.goto('about:blank');await p.evaluate(pageFunctions.computeBenchmarkIndex);
    for(let i=0;i<5;i++){const a=cpu(),start=Date.now(),index=await p.evaluate(pageFunctions.computeBenchmarkIndex),z=cpu();const row={index,duration_ms:Date.now()-start,...machineLoad(a,z)};report.calibration.push(row);console.log('CALIBRATION',JSON.stringify(row));}
    report.calibration_stability=stability(report.calibration.map(r=>r.index));
    return report.calibration_stability.pass;
  }finally{await close(b);}
}
async function functional(device,lang,variant,reducedMotion=false){
  const b=await launch();try{const p=await b.newPage(),errors=[],sdkResponses=[],failedGets=[];p.on('pageerror',e=>errors.push(e.message));p.on('response',r=>{if(/googletagmanager\.com/.test(r.url()))sdkResponses.push({url:r.url(),status:r.status()})});p.on('requestfailed',r=>{if(r.method()==='GET'&&!/collect/.test(r.url()))failedGets.push({url:r.url(),error:r.failure()?.errorText})});
    await p.setViewport(device==='mobile'?{width:390,height:844,isMobile:true,hasTouch:true}:{width:1280,height:800});
    await p.emulateMediaFeatures([{name:'prefers-reduced-motion',value:reducedMotion?'reduce':'no-preference'}]);
    await p.evaluateOnNewDocument(installSdkCounter);
    const s=await intercept(p,variant);
    await p.evaluateOnNewDocument(()=>{window.__initialMenuWrites=0;const set=CSSStyleDeclaration.prototype.setProperty;CSSStyleDeclaration.prototype.setProperty=function(){if(Error().stack.includes('storefront-mobile-menu.js'))window.__initialMenuWrites++;return set.apply(this,arguments)}});
    const response=await p.goto(origin+'/'+lang,{waitUntil:'load',timeout:60000});assert.equal(response.status(),200,'Public page blocked/unavailable');
    await p.waitForSelector('#ek-rational-newyear',{timeout:20000});
    await p.waitForFunction(()=>{const s=window.__ekLabSdkScripts?.();return s?.gtm===1&&s.gtag===1},{timeout:20000}).catch(async e=>{report.blocking_diagnostic={device,lang,variant,source:s,sdkResponses,failedGets,errors,page:await p.evaluate(()=>({url:location.href,title:document.title,ready:document.readyState,alpine:!!window.Alpine,analytics:!!window.DestpekaAnalytics,transport:window.DestpekaAnalyticsConfig?.transport,consent:window.DestpekaAnalyticsConfig?.consent,gtmScripts:[...document.scripts].filter(s=>s.src.includes('googletagmanager.com')).map(s=>s.src),banner:!!document.querySelector('#ek-rational-newyear'),menuBound:document.querySelector('[data-storefront-mobile-menu-open]')?.dataset.mobileMenuBound}))};throw e;});
    const before=await p.evaluate(()=>{const d=document.querySelector('[data-storefront-mobile-menu-drawer]'),b=document.querySelector('#ek-rational-newyear'),w=getComputedStyle(b.querySelector('.ek-rny-santa-hand'));return {writes:window.__initialMenuWrites,closed:d.hidden&&getComputedStyle(d).display==='none',expanded:document.querySelector('[data-storefront-mobile-menu-open]').getAttribute('aria-expanded'),banner_height:b.getBoundingClientRect().height,wave:w.animationName,wave_duration:w.animationDuration,overflow:document.documentElement.scrollWidth>innerWidth,...window.__ekLabSdkScripts()}});
    before.reduced_motion=await p.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);report.functional_snapshot={device,lang,variant,...before};assert.equal(before.reduced_motion,reducedMotion);
    assert.equal(before.closed,true);assert.equal(before.expanded,'false');assert.equal(before.overflow,false);assert.equal(before.wave,reducedMotion?'none':'ek-rny-hand-wave');assert.equal(before.banner_height,device==='mobile'?104:102);assert.equal(before.writes,experiment==='menu'&&variant==='candidate'?0:9);
    if(experiment!=='menu'){
      await p.waitForFunction(()=>[...document.querySelectorAll('[data-bakery-rail]')].every(t=>{const c=t.nextElementSibling;return !c?.matches('[data-bakery-rail-controls]')||c.hidden||c.dataset.overflow!==undefined}));
      const rails=await p.evaluate(()=>[...document.querySelectorAll('[data-bakery-rail]')].map(t=>{const c=t.nextElementSibling,r=c?.querySelector('[data-bakery-range]');return {count:t.children.length,overflow:t.scrollWidth>t.clientWidth+2,controlOverflow:c?.dataset.overflow,range:r?.textContent,tabIndex:t.tabIndex,width:t.clientWidth}}));
      for(const r of rails){assert.ok(r.count>0);assert.equal(r.controlOverflow,String(r.overflow));assert.equal(r.tabIndex,r.overflow?0:-1);if(r.range)assert.match(r.range,new RegExp(' / '+r.count+'$'));}
      assert.equal(rails.length,2,'Verified homepage has category and product rails');before.rails=rails;
      const first=await p.$('[data-bakery-rail][data-bakery-products]');assert.ok(first);await first.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      const initial=await first.evaluate(el=>Math.abs(el.scrollLeft));
      await first.evaluate(el=>el.nextElementSibling.querySelector('[data-bakery-rail-move="1"]').click());
      await p.waitForFunction(()=>Math.abs(document.querySelector('[data-bakery-rail][data-bakery-products]').scrollLeft)>10,{timeout:10000});
      await first.focus();await p.keyboard.press('Home');await p.waitForFunction(()=>Math.abs(document.querySelector('[data-bakery-rail][data-bakery-products]').scrollLeft)<3,{timeout:10000});
      before.rail_arrow_keyboard='PASS';before.rail_initial_scroll=initial;
      await p.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
    }
    if(await p.$('[data-google-consent="denied"]'))await p.evaluate(()=>document.querySelector('[data-google-consent="denied"]')?.click());
    if(device==='mobile'){
      const open=async()=>{await p.click('[data-storefront-mobile-menu-open]');await p.waitForFunction(()=>document.querySelector('[data-storefront-mobile-menu-open]').getAttribute('aria-expanded')==='true');};
      await open();const box=await p.evaluate(()=>{const r=document.querySelector('[data-storefront-mobile-menu-drawer]').getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,overflow:document.body.style.overflow}});assert.equal(box.overflow,'hidden');assert.ok(Math.abs(box.width-335.4)<1);assert.ok(Math.abs(lang==='ar'?box.right-390:box.left)<1);
      await p.keyboard.press('Escape');await p.waitForFunction(()=>document.querySelector('[data-storefront-mobile-menu-drawer]').hidden);
      await open();await p.click('[data-storefront-mobile-menu-close]');await p.waitForFunction(()=>document.querySelector('[data-storefront-mobile-menu-drawer]').hidden);
    }
    await p.waitForFunction(()=>{const e=document.querySelector('.ek-rny-close'),r=e.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.ek-rny-close')===e});
    await p.click('.ek-rny-close');await p.waitForFunction(()=>!document.querySelector('#ek-rational-newyear'));
    assert.equal(await p.evaluate(()=>sessionStorage.getItem('ek-rational-newyear-2027-dismissed')),'1');await p.reload({waitUntil:'load'});assert.equal(await p.$('#ek-rational-newyear'),null);
    if(device==='mobile'){const rfq=await p.goto(origin+'/'+lang+'/rfq',{waitUntil:'load',timeout:60000});assert.equal(rfq.status(),200);await p.waitForFunction(()=>!!window.Alpine&&!!window.DestpekaAnalytics);}
    assert.equal(errors.length,0);assert.equal(s.errors.length,0);assert.ok(s.substitutions>=2);
    const result={device,lang,variant,...before,rfq_access:device==='mobile'?'PASS':'not_run',close_and_reload:'PASS',errors,source_verified:true};report.regressions.push(result);console.log('REGRESSION',JSON.stringify(result));
  }finally{await close(b);}
}
async function run(device,pair,variant,attempt=0){
  const b=await launch();try{const p=await b.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'no-preference'}]);await p.evaluateOnNewDocument(installSdkCounter);await p.goto('about:blank');
    const pre=await p.evaluate(pageFunctions.computeBenchmarkIndex),s=await intercept(p,variant),start=Date.now(),a=cpu();
    const result=await lighthouse(origin+'/en',{onlyCategories:['performance'],logLevel:'error',maxWaitForLoad:45000},device==='desktop'?desktopConfig:undefined,p);
    report.run_snapshot={device,pair,variant,source:s,page_errors:errors,final_url:result?.lhr.finalDisplayedUrl,metrics:result?{lcp:result.lhr.audits['largest-contentful-paint']?.numericValue,tbt:result.lhr.audits['total-blocking-time']?.numericValue,cls:result.lhr.audits['cumulative-layout-shift']?.numericValue}:null};
    if(!result||result.lhr.runtimeError){const failure={device,pair,variant,attempt,error:result?.lhr.runtimeError??{message:'No Lighthouse result'},source:s,page_url:p.url(),scored:false};report.invalid_attempts.push(failure);console.log('UNSCORED_FAILURE',JSON.stringify(failure));const allowed=new Set(['net::ERR_CONNECTION_CLOSED','net::ERR_CONNECTION_RESET','net::ERR_HTTP2_PROTOCOL_ERROR','net::ERR_QUIC_PROTOCOL_ERROR','net::ERR_NETWORK_CHANGED','net::ERR_TIMED_OUT']);const retryable=s.document_failures.length>0&&s.document_failures.every(x=>allowed.has(x.error)&&!x.blockedReason)&&s.errors.length===0&&!s.document_responses.some(x=>x.status>=400);if(attempt===0&&retryable){await close(b);return run(device,pair,variant,1);}report.navigation_failure=failure;throw Error('Unscored navigation failure; no retry for unknown, security, HTTP-block or scored-metric outcomes');}assert.equal(s.substitutions,1,'Exact menu override not exercised once');assert.equal(s.errors.length,0);
    const audits=result.lhr.audits;
    assert.equal(result.lhr.finalDisplayedUrl,origin+'/en');
    const state=await p.evaluate(()=>({bannerHeight:document.querySelector('#ek-rational-newyear')?.getBoundingClientRect().height,wave:document.querySelector('.ek-rny-santa-hand')&&getComputedStyle(document.querySelector('.ek-rny-santa-hand')).animationName,reduced_motion:matchMedia('(prefers-reduced-motion: reduce)').matches,...window.__ekLabSdkScripts(),overflow:document.documentElement.scrollWidth>innerWidth}));
    assert.equal(state.reduced_motion,false);assert.equal(state.wave,'ek-rny-hand-wave');assert.equal(state.gtm,1);assert.equal(state.gtag,1);assert.equal(state.overflow,false);assert.equal(errors.length,0);
    if(process.env.LAB_MODE==='traces'||(experiment!=='menu'&&device==='mobile'&&pair===1)){
      const keys=Object.keys(result.artifacts);const trace=result.artifacts.Trace??result.artifacts.traces?.defaultPass;
      assert.ok(trace,'Chrome trace missing: '+keys.join(','));
      (report.trace_diagnostics??=[]).push({device,pair,variant,trace:summarizeTrace(trace),audits:Object.fromEntries(Object.entries(audits).filter(([k])=>/mainthread-work|bootup|forced-reflow|lcp-breakdown|third-part|dom-size|render-block|network-dependency/.test(k))),timing:await p.evaluate(()=>({navigation:performance.getEntriesByType('navigation')[0]?.toJSON(),hero:[...document.images].filter(x=>x.closest('.atelier-photo-main')).map(x=>({src:x.currentSrc,width:x.naturalWidth})),resources:performance.getEntriesByType('resource').filter(x=>/googletagmanager|build\/assets|snow|rational|responsive\/home/.test(x.name)).map(x=>x.toJSON())}))});
    }
    await p.goto('about:blank');const post=await p.evaluate(pageFunctions.computeBenchmarkIndex),z=cpu();
    const row={device,pair,variant,score:Math.round(result.lhr.categories.performance.score*100),lcp:audits['largest-contentful-paint'].numericValue,tbt:audits['total-blocking-time'].numericValue,cls:audits['cumulative-layout-shift'].numericValue,benchmark:result.lhr.environment.benchmarkIndex,pre_benchmark:pre,post_benchmark:post,source_verified:true,source_sha256:s.served_sha,errors,elapsed_ms:Date.now()-start,load:machineLoad(a,z),observed_ttfb:audits['server-response-time']?.numericValue??null,long_tasks:audits['long-tasks']?.details?.items??[],state,settings:{formFactor:result.lhr.configSettings.formFactor,throttling:result.lhr.configSettings.throttling,throttlingMethod:result.lhr.configSettings.throttlingMethod,screenEmulation:result.lhr.configSettings.screenEmulation},lighthouse_version:result.lhr.lighthouseVersion,run_warnings:result.lhr.runWarnings};
    report.runs.push(row);console.log('RUN',JSON.stringify({device,pair,variant,lcp:row.lcp,tbt:row.tbt,cls:row.cls,score:row.score,benchmark:row.benchmark,pre,post}));
    assert.ok(stability([pre,row.benchmark,post]).pass,'Within-run actual benchmark unstable');
    assert.ok(stability(report.runs.map(r=>r.benchmark)).pass,'Actual Lighthouse benchmark changed across runs');
    const other=report.runs.find(r=>r.device===device&&r.pair===pair&&r.variant!==variant);
    if(other)assert.ok(Math.max(other.benchmark,row.benchmark)/Math.min(other.benchmark,row.benchmark)<=1.20,'Paired benchmark drift');
  }finally{if(active===b)await close(b);}
}
async function diagnoseInvalidations(){
 const b=await launch();try{const p=await b.newPage();await p.setViewport({width:412,height:823,isMobile:true,hasTouch:true,deviceScaleFactor:1.75});await p.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'no-preference'}]);await p.evaluateOnNewDocument(installSdkCounter);const source=await intercept(p,'baseline');
 const c=await p.createCDPSession();await c.send('Emulation.setCPUThrottlingRate',{rate:4});
 await p.tracing.start({screenshots:false,categories:['devtools.timeline','disabled-by-default-devtools.timeline','disabled-by-default-devtools.timeline.invalidationTracking','v8.execute','loading','disabled-by-default-v8.cpu_profiler']});
 const response=await p.goto(origin+'/en',{waitUntil:'load',timeout:60000});assert.equal(response.status(),200);
 await p.waitForSelector('#ek-rational-newyear');await p.waitForFunction(()=>{const s=window.__ekLabSdkScripts();return s.gtm===1&&s.gtag===1},{timeout:20000});await new Promise(r=>setTimeout(r,1000));
 const raw=JSON.parse(Buffer.from(await p.tracing.stop()).toString()),events=raw.traceEvents;
 const module=events.find(e=>e.name==='v8.evaluateModule'&&e.args?.data?.url?.endsWith('app-BCnfThmR.js'));
 const reads=events.filter(e=>e.name==='UpdateLayoutTree'&&module&&e.pid===module.pid&&e.tid===module.tid&&e.ts>=module.ts&&e.ts<module.ts+module.dur).sort((a,b)=>(b.dur??0)-(a.dur??0)).slice(0,6);
 const invalidations=events.filter(e=>/InvalidationTracking|ScheduleStyleRecalculation|InvalidateLayout/.test(e.name));
 const duringModule=invalidations.filter(e=>module&&e.pid===module.pid&&e.tid===module.tid&&e.ts>=module.ts&&e.ts<module.ts+module.dur);
 report.invalidation_diagnostic={settings:{cpu_rate:4,network:'unthrottled diagnostic, not Lighthouse A/B',viewport:'412x823 DPR1.75'},source,trace:summarizeTrace(raw),invalidation_event_count:invalidations.length,module,module_invalidation_count:duringModule.length,module_invalidations:[...duringModule.slice(0,80),...duringModule.slice(-80)],app_stack_invalidations:invalidations.filter(e=>JSON.stringify(e.args).includes('app-BCnfThmR.js')).slice(0,160),forced_read_contexts:reads.map(e=>({read:e,prior_invalidations:invalidations.filter(x=>x.pid===e.pid&&x.tid===e.tid&&x.ts<=e.ts&&x.ts>=e.ts-500000).slice(-100)}))};
 assert.equal(source.substitutions,1);assert.equal(source.errors.length,0);report.status='INVALIDATION_DIAGNOSTICS_ONLY_NOT_RELEASE';
 }finally{await close(b);}
}
function emit(){
  fs.mkdirSync('results',{recursive:true});fs.writeFileSync('results/report.json',JSON.stringify(report,null,2));
  const encoded=Buffer.from(JSON.stringify(report)).toString('base64');for(let i=0;i<encoded.length;i+=8000)console.log('EK_REPORT_PART:'+Math.floor(i/8000)+':'+encoded.slice(i,i+8000));console.log('EK_REPORT_END');
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,`## Menu A/B decision\n\nStatus: **${report.status}**\n\nProduction deployment: **NONE**\n\n${report.reason||report.decision?.reason||''}\n\nCompleted Lighthouse runs: ${report.runs.length}/20.\n`);
}
try{
  for(const k of Object.keys(expected))assert.equal(hash(sources[k]),expected[k]);
  if(!await calibrate()){report.status='BLOCKED_ENVIRONMENT';report.reason='Five actual benchmark samples failed predefined stability limits';}
  else if(process.env.LAB_MODE==='invalidations'){
    await diagnoseInvalidations();
  }else if(process.env.LAB_MODE==='traces'){
    report.mode='trace_diagnostics';await run('mobile',1,'baseline');await run('mobile',2,'baseline');report.status='TRACE_DIAGNOSTICS_ONLY_NOT_RELEASE';
  }else if(process.env.LAB_MODE==='diagnostic'){
    report.mode='diagnostic';await run('mobile',1,'baseline');await run('mobile',1,'candidate');report.status='DIAGNOSTIC_ONLY_NOT_RELEASE';
  }else{
    for(const device of ['mobile','desktop'])for(const lang of ['en','ar'])await functional(device,lang,'candidate');
    await functional('mobile','en','baseline');
    await functional('mobile','en','candidate',true);
    for(let pair=1;pair<=5;pair++)for(const device of ['mobile','desktop'])for(const variant of (pair%2?['baseline','candidate']:['candidate','baseline']))await run(device,pair,variant);
    report.decision=decide(report.runs);report.status=report.decision.eligible?'ELIGIBLE_FOR_SAFE_RELEASE':'HOLD_NO_REPEATABLE_BENEFIT';
  }
}catch(e){report.status='BLOCKED';report.reason=String(e.message).slice(0,700);console.error('CYCLE_STOPPED',report.reason);}
finally{if(active)await close(active).catch(()=>{});emit();}
