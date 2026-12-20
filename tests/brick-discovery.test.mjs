test('una tienda caída no bloquea la siguiente ni registra errores sensibles',async()=>{
 const state={};
 assert.equal(await discoverSet(state,[],async()=>{throw Error('interno')},now),null);
 assert.equal(state.catalogSearch.status,'unavailable');
 assert.equal(JSON.stringify(state).includes('interno'),false);
 assert.equal((await discoverSet(state,[],async()=>[ali],now+3600000)).key,'brick:'+ali.id);
});
test('LEGO Creator y Star Wars con referencia y sin accesorios',async()=>{
 for(const title of ['LEGO Creator 31100 Coche','LEGO Star Wars 75430 Wicket']){
   assert.ok(await discoverSet({},[],async()=>[{...amazon,title}],now));
 }
});
import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverSet} from '../scripts/brick-discovery.mjs';
const amazon={asin:'B012345678',title:'LEGO Technic 42100 Excavadora',image:'https://m.media-amazon.com/images/x.jpg',priceAmount:60,basisAmount:80,price:'60,00 €',discount:25,url:'https://www.amazon.es/dp/B012345678?tag=chollos00a-21'};
const ali={id:'1005013677058846',title:'Mould King bloques de construcción 1300 piezas',image:'https://ae01.alicdn.com/a.jpg',price:39,previousPrice:60,priceLabel:'39,00 €',url:'https://s.click.aliexpress.com/e/_own'};
const now=Date.now();
test('alterna tiendas, respeta una hora y no repite un envío registrado',async()=>{
 const state={sent:{},uncertain:{}};
 const search=async store=>store==='Amazon'?[amazon]:[ali];
 const first=await discoverSet(state,[],search,now);
 assert.equal(first.key,'brick:amazon-B012345678');
 assert.match(first.params.caption,/60,00/);
 assert.equal(await discoverSet(state,[],search,now+600000),null);
 const second=await discoverSet(state,[],search,now+3600000);
 assert.equal(second.key,'brick:'+ali.id);
 state.sent[first.key]=40;state.uncertain[second.key]=true;
 assert.equal(await discoverSet(state,[],search,now+7200000),null);
 assert.equal(await discoverSet(state,[],search,now+10800000),null);
});
test('no publica accesorios, falsificaciones, afiliación ajena ni rebaja incoherente',async()=>{
 for(const change of [{title:'Vitrina para LEGO 42100'},{title:'LEGO Technic réplica'},{url:amazon.url.replace('chollos00a','otro')},{basisAmount:62},{image:''}]){
  assert.equal(await discoverSet({},[],async()=>[{...amazon,...change}],now),null);
 }
 assert.equal(await discoverSet({},[{source_product_id:'amazon-'+amazon.asin}],async()=>[amazon],now),null);
});
