import test from 'node:test';
import assert from 'node:assert/strict';
import {weekly} from '../scripts/tesla-week.mjs';
const now=Date.now(),row={productId:'1234567890123',store:'AliExpress',name:'Organizador Tesla Model Y',priceBasis:'product',currency:'EUR',listedPrice:9,originalUrl:'https://s.click.aliexpress.com/e/_abc',checkedAt:new Date(now).toISOString()};
test('no promocionar códigos ocultos o antiguos',()=>{
 const stamp=days=>new Date(now+days*86400000).toISOString().slice(0,19).replace('T',' ');
 const coupon={code_value:'get EUR 1 off',code_mini_spend:5,promo_code:'TEST123',code_availabletime_start:stamp(-2),code_availabletime_end:stamp(2)};
 const input={items:[{...row,coupon}]};
 const html='id="tesla-'+row.productId+'" '+row.originalUrl;
 assert.equal(weekly(input,html,now),null);
 assert.match(weekly(input,html+' TEST123',now),/<code>TEST123<\/code>/);
 coupon.code_availabletime_start=stamp(-10);
 assert.equal(weekly(input,html+' TEST123',now),null);
});
const data={items:[row],priceHistory:{[row.productId]:[{price:10,currency:'EUR',basis:'product',checkedAt:new Date(now-86400000).toISOString()}]}};
test('solo bajadas recientes, visibles y de bajo riesgo',()=>{
 const html='id="tesla-'+row.productId+'" '+row.originalUrl;
 assert.match(weekly(data,html,now),/9,00 €/);
 assert.equal(weekly(data,'',now),null);
 assert.equal(weekly(data,html,now+86400001),null);
 for(const change of [{listedPrice:10},{name:'Tesla Model Y freno'},{originalUrl:'https://example.org'}])
   assert.equal(weekly({...data,items:[{...row,...change}]},html,now),null);
});
