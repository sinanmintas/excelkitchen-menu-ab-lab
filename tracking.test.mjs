import {test} from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {installSdkCounter} from './tracking.mjs';
function count(urls){const w={};vm.runInNewContext('('+installSdkCounter.toString()+')()',{window:w,document:{scripts:urls.map(src=>({src}))},URL});return JSON.parse(JSON.stringify(w.__ekLabSdkScripts()));}
const primary='https://www.googletagmanager.com/gtm.js?id=GTM-TEST',tag='https://www.googletagmanager.com/gtag/js?id=GT-TEST';
test('observed empty is_td auxiliary URL is separate from the primary SDK count',()=>assert.deepEqual(count([primary,tag,primary+'&is_td=1&v=3']),{gtm:1,gtag:1,gtm_auxiliary:1,gtag_auxiliary:0}));
test('two real primary container script loads are still detected',()=>assert.equal(count([primary,primary+'&l=otherLayer',tag]).gtm,2));
test('unrelated host containing a GTM-like pathname is not a Google SDK',()=>assert.equal(count(['https://example.com/gtm.js?id=GTM-TEST',primary,tag]).gtm,1));
