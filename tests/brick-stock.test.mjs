import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSync} from 'esbuild';
import {createRequire} from 'node:module';
test('un prefijo de stock no elimina una ficha de bloques con nombre real',()=>{
 const offer={source:'telegram-brickclones',store:'AliExpress',date:Math.floor(Date.now()/1000),price:'107,99 €',image:'/tg/torre.jpg',url:'https://s.click.aliexpress.com/e/_test',source_product_id:'1005013841682144',title:'En stock Kit de bloques de construcción de torre de cristal'};
 const result=buildSync({entryPoints:['app/lib/deals.ts'],bundle:true,platform:'node',format:'cjs',external:['../../data/offers.json'],write:false});
 const mod={exports:{}},req=createRequire(import.meta.url);
 new Function('module','require',result.outputFiles[0].text)(mod,key=>key.endsWith('/offers.json')?[offer,{...offer,title:'En stock',source_product_id:'9999999999999',url:'https://s.click.aliexpress.com/e/_test2'}]:req(key));
 assert.equal(mod.exports.getDealById(offer.source_product_id)?.title,'Kit de bloques de construcción de torre de cristal');
 assert.equal(mod.exports.getDealById('9999999999999'),undefined);
});
