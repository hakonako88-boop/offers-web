import test from 'node:test';
import assert from 'node:assert/strict';
import { observe } from '../scripts/ali-observe.mjs';
import { rankAli } from '../scripts/ali-radar.mjs';
const id = '1005010045009932';
const offers = [{store:'AliExpress',source_product_id:id,date:1797000000}];
const product = {product_id:id,target_sale_price:'32.99',target_sale_price_currency:'EUR'};
const day = '2026-12-14';
test('solo una muestra al día por ficha, sin publicar',async()=>{
  const state = {};
  let calls = 0;
  const request = async()=> { calls++; return [product]; };
  await observe(offers,state,day,request);
  await observe(offers,state,day,request);
  assert.equal(calls,1);
  assert.deepEqual(state[id],[{date:day,price:32.99}]);
});
test('descarta otra ficha, otra moneda y precios ambiguos',async()=>{
  for (const change of [{product_id:'123'}, {target_sale_price_currency:'USD'}, {target_sale_price:'10-30'}, {target_sale_price:'0'}]) {
    const state = {};
    await observe(offers,state,day,async()=>[{...product,...change}]);
    assert.deepEqual(state,{});
  }
});
test('usa dos días del catálogo sin contar hoy ni descontar el cupón',()=>{
  const state = {[id]:[{date:'2026-12-12',price:100},{date:'2026-12-13',price:110},{date:day,price:50}]};
  const order = price => rankAli([{id:'other',price:10},{id,price,cataloguePrice:price+10,couponApplied:true,couponDiscount:10}],{},[],Date.parse(day),state)[0].id;
  assert.equal(order(85),id);
  assert.equal(order(89),'other');
});
