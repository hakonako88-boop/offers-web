import test from 'node:test';
import assert from 'node:assert/strict';
import {guide} from '../scripts/channel-guide.mjs';
test('el directorio se publica una vez y si falla el anclaje se recupera',async()=>{
 const state={},calls=[];
 const api=async(method,{chat_id})=>{
  calls.push(method);
  if(method==='getChat')return {id:chat_id,type:'channel',username:chat_id==='@aldiachollos'?'aldiachollos':'topic'+Math.abs(chat_id)};
  if(method==='sendMessage')return {message_id:123};
  if(calls.filter(x=>x==='pinChatMessage').length===1)throw Error('fallo');
 };
 await assert.rejects(guide(api,state,()=>{}));
 await guide(api,state,()=>{});
 await guide(api,state,()=>{});
 assert.equal(calls.filter(x=>x==='sendMessage').length,1);
 assert.equal(state.directory.pinned,true);
});
