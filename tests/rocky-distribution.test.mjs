import test from 'node:test';
import assert from 'node:assert/strict';
import {notice,isolated,sendSafely} from '../scripts/rocky-distribution.mjs';
const now=new Date('2026-12-18T16:00:00Z');
const offers=[{date:now/1000-3600,message_id:7}];
test('una alerta por parón, nunca en descanso ni por fechas futuras',()=>{
 assert.equal(notice(offers,{},now).key,'idle:7');
 assert.equal(notice(offers,{alert:'idle:7'},now),null);
 assert.equal(notice(offers,{},new Date('2026-12-18T23:20Z')),null);
 assert.equal(notice([...offers,{date:now/1000+60,message_id:9}],{},now).key,'idle:7');
 assert.equal(notice([{date:now/1000-90,message_id:8}],{},now),null);
});
test('parte diario una vez antes de medianoche en Madrid',()=>{
 const late=new Date('2026-12-18T22:35Z');
 assert.equal(notice(offers,{},late).key,'daily:2026-12-18');
 assert.equal(notice(offers,{daily:'daily:2026-12-18'},late),null);
});
test('el fallo de un canal no bloquea los demás',async()=>{
 const visited=[];
 const failed=await isolated({hogar:1,tech:2,brick:3},async name=>{visited.push(name);if(name==='hogar')throw Error('fallo')});
 assert.deepEqual(visited,['hogar','tech','brick']);
 assert.deepEqual(failed,['hogar']);
});
test('solo reintenta rechazo explícito, no timeout',async()=>{
 let count=0;
 const send=async()=>{if(!count++)throw Object.assign(Error(),{retryAfter:1});return {message_id:4}};
 assert.equal((await sendSafely(send,async()=>{})).message_id,4);
 assert.equal(count,2);
 let tries=0;
 await assert.rejects(sendSafely(async()=>{tries++;throw Error('timeout')}));
 assert.equal(tries,1);
});
