import test from 'node:test';
import assert from 'node:assert/strict';
import {deliverBrick} from '../scripts/brick-delivery.mjs';
const offer={source:'telegram-brickclones',source_url:'https://t.me/BrickClones/24537',store:'AliExpress',brickAffiliate:true,title:'Bloques de construcción 5201 piezas',price:'109,39 €',image:'/tg/aliexpress-1005013722019284.jpg',message_id:9536,coupon:'TEST10'};
const items=[{source:offer.source,sourceUrl:offer.source_url,text:'🎁 Marvel: Torre de los Vengadores - 76269 🎈 #AliExpress'}];
const buttons={inline_keyboard:[[{text:'Comprar',url:'https://example.com/product'}],[{text:'Cupón',copy_text:{text:'TEST10'}}]]};
const params={chat_id:-1005984399695,reply_markup:buttons,caption:'Título y condiciones',message_id:9536,from_chat_id:'@aldiachollos'};
test('envía la foto con botones y sin duplicar tras timeout',async()=>{
 const log=[];
 const send=async(method,body)=>{log.push({method,body});throw Error('timeout')};
 await assert.rejects(deliverBrick(offer,items,send,params,true),/timeout/);
 assert.equal(log.length,1);
 assert.equal(log[0].method,'sendPhoto');
 const form=log[0].body;
 assert.deepEqual(JSON.parse(form.get('reply_markup')),buttons);
 assert.equal(form.get('caption'),params.caption);
 assert.equal(form.get('photo').type,'image/jpeg');
});
test('desactivado o sin imagen copia el original; no reenvía lo registrado',async()=>{
 const log=[];
 const send=async(method)=>log.push(method);
 await deliverBrick(offer,items,send,params,true,15);
 assert.equal(log.length,0);
 await deliverBrick(offer,items,send,params,false);
 await deliverBrick({...offer,image:null},items,send,params,true);
 assert.deepEqual(log,['copyMessage','copyMessage']);
});
