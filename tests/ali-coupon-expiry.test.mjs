import test from 'node:test';
import assert from 'node:assert/strict';
import {couponTerms} from '../scripts/aliexpress-offers.mjs';
test('only preserve explicit terms for the same coupon and known currency',()=>{
  const info={promo_code:'ES5',code_end_time:'2027-01-02T00:00:00+01:00',code_currency:'EUR',code_value:'5',code_mini_spend:'29'};
  const run=(changes={},code='ES5')=>couponTerms({promo_code_info:{...info,...changes}},code);
  assert.deepEqual(run(),{couponExpiresAt:'2027-01-01T23:00:00.000Z',couponDiscount:5,couponMinimumSpend:29});
  assert.deepEqual(run({},'OTHER'),{});
  assert.deepEqual(run({code_end_time:'2027-01-02 00:00:00'}),{});
  assert.equal(run({code_currency:'USD'}).couponDiscount,undefined);
  assert.equal(run({code_mini_spend:null}).couponMinimumSpend,undefined);
});
