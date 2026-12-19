test('solo dos comprobaciones por turno y sin repetir durante una hora',async()=>{
 const state={},rows=[1,2,3].map(id=>({...item,id}));
 let calls=0;
 const check=()=>directBrick(rows,state,{trackingId:'chollosaldia88id'},async()=>{calls++;return null});
 await check();assert.equal(calls,2);
 await check();assert.equal(calls,3);
 await check();assert.equal(calls,3);
 assert.equal(await run({},{...product,product_title:'Bloques de construcción Castillo 120 piezas'}),null);
});
test('diagnóstico múltiple y nueva consulta única de revisiones sin detalle',async()=>{
 const state={brickChecks:{a:{time:Date.now(),status:'review'}}};
 assert.equal(await run(state,{...product,target_sale_price:'32.99',promotion_link:''}),null);
 const check=state.brickChecks.a;
 assert.deepEqual(check.reasons,['price-mismatch','affiliate']);
 assert.equal(check.sourceCents,3579);
 assert.equal(check.apiCents,3299);
 assert.equal(await run(state),null);
 assert.equal(JSON.stringify(state).includes('https:'),false);
});
test('normaliza enlaces oficiales HTTP a HTTPS y compara el enlace original normalizado',async()=>{
 assert.equal((await run({},{...product,promotion_link:product.promotion_link.replace('https:','http:')}))?.params.reply_markup.inline_keyboard[0][0].url,product.promotion_link);
 assert.equal(await run({},{...product,promotion_link:item.merchantUrl.replace('https:','http:')}),null);
});
import test from 'node:test';
import assert from 'node:assert/strict';
import {directBrick} from '../scripts/brick-direct.mjs';
const item={id:'a',source:'telegram-brickclones',sourceUrl:'https://t.me/BrickClones/123',status:'pending',store:'AliExpress',publishedAt:new Date().toISOString(),merchantUrl:'https://s.click.aliexpress.com/e/_abc',text:'🎁 Torre de los Vengadores - 76269 🎈 #AliExpress ✅ Ahora: 35,79 €'};
const product={product_id:'1005013677058846',product_title:'Bloques de construcción Torre de los Vengadores 1872 piezas',target_sale_price:'35.79',target_sale_price_currency:'EUR',product_main_image_url:'https://ae01.alicdn.com/a.jpg',promotion_link:'https://s.click.aliexpress.com/e/_own'};
const run=(state={},p=product,row=item)=>directBrick([row],state,{trackingId:'chollosaldia88id'},async()=>p);
test('Brick publica una ficha independiente y evita duplicados o envíos inciertos',async()=>{
 const post=await run();
 assert.match(post.params.caption,/35,79/);
 assert.equal(post.params.photo,product.product_main_image_url);
 assert.equal(post.params.reply_markup.inline_keyboard[0][0].url,product.promotion_link);
 for(const field of ['sent','uncertain'])assert.equal(await run({[field]:{[post.key]:1}}),null);
});
test('Brick bloquea precio distinto, moneda, foto, enlace y antigüedad incorrectos',async()=>{
 for(const delta of [{target_sale_price:5},{target_sale_price_currency:'USD'},{product_main_image_url:''},{promotion_link:item.merchantUrl},{promotion_link:'https://example.org'},{product_title:'Cable USB'}])
   assert.equal(await run({},{...product,...delta}),null);
 assert.equal(await run({},product,{...item,publishedAt:'2020-01-01'}),null);
});
