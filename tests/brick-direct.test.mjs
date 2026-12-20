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
test('admite el segundo dominio de fotos del catálogo sin aceptar dominios parecidos',async()=>{
 const photo='https://ae-pic-a1.aliexpress-media.com/kf/test.jpg';
 assert.equal((await run({},{...product,product_main_image_url:photo}))?.params.photo,photo);
 assert.equal(await run({},{...product,product_main_image_url:photo.replace('.com/','.com.example.net/')}),null);
});
test('regenera con la API para el mismo identificador si el enlace del catálogo no sirve',async t=>{
 const original=globalThis.fetch;
 t.after(()=>{globalThis.fetch=original});
 const canonical='https://www.aliexpress.com/item/'+product.product_id+'.html';
 const calls=[];
 globalThis.fetch=async input=>{
  const u=new URL(input);
  if(u.href===item.merchantUrl)return Response.redirect(canonical);
  const method=u.searchParams.get('method');
  calls.push(method);
  const detail=method==='aliexpress.affiliate.productdetail.get';
  if(!detail)assert.equal(u.searchParams.get('source_values'),canonical);
  const result=detail?{products:{product:[{...product,promotion_link:item.merchantUrl}]}}:{promotion_links:{promotion_link:[{promotion_link:product.promotion_link}]}};
  return Response.json({[method.replaceAll('.','_')+'_response']:{resp_result:{result}}});
 };
 const post=await directBrick([item],{},{trackingId:'chollosaldia88id',appKey:'test',appSecret:'test'});
 assert.equal(post?.params.reply_markup.inline_keyboard[0][0].url,product.promotion_link);
 assert.equal(calls.length,2);
});
test('recupera solo una vez los rechazos anteriores por foto y afiliado',async()=>{
 const state={brickChecks:{a:{time:Date.now(),status:'review',reasons:['affiliate','photo']}}};
 let calls=0;
 const retry=()=>directBrick([item],state,{trackingId:'chollosaldia88id'},async()=>{calls++;return {...product,promotion_link:'',product_main_image_url:''}});
 await retry();await retry();
 assert.equal(calls,1);
});
test('solo usa datos de la ficha si el título de la fuente no se confirma',async()=>{
 const title='Bloques de construcción Robot espacial 1872 piezas';
 const post=await run({},{...product,product_title:title},{...item,text:item.text.replace('Torre de los Vengadores','Robot')});
 assert.match(post.params.caption,/Robot/);
 const generic=await run({},{...product,product_title:title},{...item,text:item.text.replace('Torre de los Vengadores','Robot X').replace(' - 76269','')});
 assert.match(generic.params.caption,/Robot espacial/);
 assert.doesNotMatch(generic.params.caption,/76269|Robot X/);
});
test('diagnóstico de modelos conserva el nombre comercial, nunca el enlace',async()=>{
 const state={};
 await run(state,{...product,product_title:'Bloques de construcción Castillo 120 piezas'});
 assert.equal(state.brickChecks.a.catalogTitle,'Bloques de construcción Castillo 120 piezas');
 assert.equal(JSON.stringify(state).includes('https:'),false);
});
test('modelos genéricos: usa solo la ficha de la tienda sin atribuir licencias',async()=>{
 for(const [title,expected] of [
   ['830 piezas, set de modelo de vehículo espacial creativo para escritorio, ladrillos de nave espacial','Nave espacial'],
   ['2503 piezas, bloques de construcción de robot de acción Mecha, Robot Mech Squad Leader','Robot Mech Squad Leader']
 ]){
   const row={...item,text:item.text.replace('Torre de los Vengadores',expected==='Nave espacial'?'Proyecto Salvación':'Fortnite: Líder del equipo meca')};
   const post=await run({},{...product,product_title:title},row);
   assert.ok(post.params.caption.includes(expected));
   assert.doesNotMatch(post.params.caption,/Vengadores|76269|Fortnite|Salvación/);
   assert.equal(await run({},{...product,product_title:title+' instrucciones'},row),null);
 }
});
test('Hubble y trofeo usan identidad del catálogo sin atribuir licencias',async()=>{
 const title='Set de construcción del Telescopio Espacial Hubble, 1252 piezas';
 const check=(name,product_title)=>run({},{...product,product_title},{...item,text:item.text.replace('Torre de los Vengadores - 76269',name)});
 const hubble=await check('Telescopio Espacial Hubble - 11382',title);
 assert.match(hubble.params.caption,/1252 piezas/);
 assert.doesNotMatch(hubble.params.caption,/11382/);
 const cup='FIFA 43020 Trofeo de la Copa, bloques de construcción del mundo, regalo coleccionable';
 const post=await check('Trofeo Oficial de la Copa Mundial de la FIFA - 43020',cup);
 assert.match(post.params.caption,/43020/);
 assert.doesNotMatch(post.params.caption,/oficial|LEGO/i);
 assert.equal(await check('Trofeo Oficial de la Copa Mundial de la FIFA - 99999',cup),null);
 assert.equal(await check('Puente de la Torre - 21067','piezas, modelo detallado de puente colgante, realista'),null);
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
