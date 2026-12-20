import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {staticPage} from '../scripts/static-page.mjs';
test('la tienda exportada contiene el título y canonical en head sin JavaScript',async()=>{
 const page=await (await staticPage(worker,'/ofertas/amazon',{},{waitUntil(){}})).text();
 const head=page.split('</head>')[0];
 assert.ok(head.includes('<title>Ofertas Amazon'));
 assert.ok(head.includes('rel="canonical" href="https://chollosaldia.com/ofertas/amazon/"'));
});
