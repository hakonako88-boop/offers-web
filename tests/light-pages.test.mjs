import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync} from 'node:fs';
test('presupuesto de tamaño para los dos componentes compilados',()=>{
 const folder='dist/client/_next/static/chunks/';
 for(const name of ['CampaignExperience','TeslaDaily']){
   const files=readdirSync(folder).filter(f=>f.startsWith(name+'-')&&f.endsWith('.js'));
   assert.ok(files.length,name);
   assert.ok(files.reduce((n,f)=>n+statSync(folder+f).size,0)<100000,name+' supera 100 KB');
 }
});
test('el móvil no importa el catálogo entero ni el histórico Tesla',()=>{
 const read=path=>readFileSync('app/'+path,'utf8');
 assert.doesNotMatch(read('black-friday-2026/CampaignExperience.tsx'),/import \{ dealHref, type PublishedDeal \}/);
 assert.doesNotMatch(read('tesla/TeslaDaily.tsx'),/tesla-price-observations.json/);
 assert.match(read('tesla/page.tsx'),/selectTeslaDaily/);
});
