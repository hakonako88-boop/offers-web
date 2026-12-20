import test from 'node:test';
import assert from 'node:assert/strict';
import {report} from '../scripts/recorrido.mjs';
test('no confundir un aviso con una publicación independiente ni contar fechas futuras',()=>{
 const now=Date.now(), row={publishedAt:new Date(now).toISOString(),store:'Amazon',status:'pending',id:'a'};
 const data=report([row,{...row,id:'b',publishedAt:new Date(now+10000).toISOString()}],[{store:'Amazon',message_id:123,date:now/1000,coupon:'ABC'}],now);
 assert.deepEqual(data.Amazon,{received:1,pending:1,published:0,duplicate:0,rejected:0,ignored:0,other:0,catalogue:1,coupons:1});
});
