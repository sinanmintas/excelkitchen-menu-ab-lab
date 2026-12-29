import fs from 'node:fs';import vm from 'node:vm';import test from 'node:test';import assert from 'node:assert/strict';
function railCase(variant,observer,rtl){
 const code=fs.readFileSync(variant==='candidate'?'observer-candidate.js':'rail-baseline.js','utf8'),start=code.indexOf('function te({enabled:'),end=code.indexOf('function re(){',start);assert.ok(start>0&&end>start);
 let reads=0,width=300;const callbacks=[],listeners={},range={textContent:''},buttons=[-1,1].map(x=>({dataset:{bakeryRailMove:String(x)},disabled:false,addEventListener(k,f){this[k]=f}}));
 const bounds=rtl?[{left:100,right:300},{left:-100,right:100}]:[{left:0,right:200},{left:200,right:400}];
 const controls={matches:()=>true,hasAttribute:()=>false,querySelectorAll:()=>buttons,querySelector:()=>range,dataset:{}};
 const track={dataset:{},children:bounds.map(b=>({getBoundingClientRect(){reads++;return b}})),nextElementSibling:controls,hasAttribute:()=>false,get clientWidth(){reads++;return width},get scrollWidth(){reads++;return 400},scrollLeft:0,tabIndex:-1,getBoundingClientRect(){reads++;return {left:0,right:width}},addEventListener(k,f){listeners[k]=f},scrollTo(p){this.scrollLeft=p.left}};
 const d={readyState:'complete',body:{matches:()=>true},querySelector:()=>null,querySelectorAll:s=>s==='[data-bakery-rail]'?[track]:[]};
 const ctx={document:d,window:{...(observer?{ResizeObserver:true}:{}),addEventListener(k,f){listeners[k]=f}},ResizeObserver:class{constructor(fn){callbacks.push(fn)}observe(){}},matchMedia:()=>({matches:false}),getComputedStyle:()=>({direction:rtl?'rtl':'ltr',columnGap:'0px'}),requestAnimationFrame:f=>{f();return 1},cancelAnimationFrame(){}};
 vm.runInNewContext(code.slice(start,end),ctx);
 assert.equal(reads===0,variant==='candidate'&&observer,'only candidate observer path skips forced immediate reads');
 if(observer)callbacks[0]();
 assert.equal(range.textContent,'1–2 / 2');assert.equal(track.tabIndex,0);assert.equal(buttons[0].disabled,true);assert.equal(buttons[1].disabled,false);buttons[1].click();assert.equal(track.scrollLeft,rtl?-200:200);
 width=500;track.scrollLeft=0;(observer?callbacks[0]:listeners.resize)();assert.equal(controls.dataset.overflow,'false');assert.equal(track.tabIndex,-1);assert.equal(buttons.every(b=>b.disabled),true);
}
for(const variant of ['baseline','candidate'])for(const observer of [true,false])for(const rtl of [true,false])test(`${variant} ${observer?'observer':'fallback'} ${rtl?'RTL':'LTR'} initial reads, controls, arrows and resize`,()=>railCase(variant,observer,rtl));
test('Actual observer bundle reverses byte-for-byte with only one edit',()=>{const a='"ResizeObserver"in window?new ResizeObserver(g).observe(n):window.addEventListener("resize",g,{passive:!0}),g()',b='"ResizeObserver"in window?new ResizeObserver(g).observe(n):(window.addEventListener("resize",g,{passive:!0}),g())',base=fs.readFileSync('rail-baseline.js','utf8'),next=fs.readFileSync('observer-candidate.js','utf8');assert.equal(next.split(b).length-1,1);assert.equal(next.replace(b,a),base);});
