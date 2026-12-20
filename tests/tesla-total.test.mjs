import test from 'node:test';
import assert from 'node:assert/strict';
import {estimatedTotal} from '../scripts/tesla-pricing.mjs';
test('solo estima una cesta que supera el mínimo sin falsear precios',()=>{
 const c={amount:1.14,minimum:21.30};
 assert.equal(estimatedTotal(51.99,c),50.85);
 for(const p of [null,NaN,21.3,1])assert.equal(estimatedTotal(p,c),null);
 assert.equal(estimatedTotal(51.99,null),null);
 assert.equal(estimatedTotal(51.99,{...c,amount:80}),null);
});
