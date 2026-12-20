import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
test('enlaces y contenido de ahorro disponibles sin ejecutar JavaScript',async()=>{
 for(const [path,words] of [
   ['/',['Recibir alertas gratis por Telegram','/ofertas/pccomponentes/']],
   ['/ofertas/amazon/',['Amazon España','/tesla/#amazon','/tesla/#comparar']],
   ['/ofertas/aliexpress/',['cupones de descuento','/tesla/#productos-recibidos']],
   ['/black-friday-2026/',['campaign26Method','Un descuento grande no siempre es un buen chollo.']],
   ['/tesla/',['Comparar el precio final','/ofertas/aliexpress/','/ofertas/amazon/']]
 ]){
   const r=await worker.fetch(new Request('https://chollosaldia.com'+path,{headers:{accept:'text/html'}}),{ASSETS:{fetch:async()=>new Response('',{status:404})}},{waitUntil(){}});
   assert.equal(r.status,200);
   const html=(await r.text()).replace(/<script[^>]*>[\s\S]*?<\/script>/g,'');
   for(const word of words)assert.ok(html.includes(word),path+' '+word);
   assert.equal(html.match(/<h1\b/g)?.length,1,path);
   assert.ok(html.includes('https://chollosaldia.com'+path),path);
 }
});
