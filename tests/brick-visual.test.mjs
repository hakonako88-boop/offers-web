import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {readFileSync} from 'node:fs';
import {brickForm,story} from '../scripts/brick-visual.mjs';
const card={name:'Castillo de los Caballeros del León',pieces:4514,price:'104,69 €',store:'AliExpress'};
const photo=readFileSync('public/tg/aliexpress-1005013722019284.jpg');
test('diseño B en envío y edición, sin perder botón ni recortar el título',async()=>{
 for(const messageId of [undefined,22]){
   const form=await brickForm(card,photo,{inline_keyboard:[[{text:'Tienda',url:'https://example.com'}]]},messageId);
   const meta=await sharp(Buffer.from(await form.get('photo').arrayBuffer())).metadata();
   assert.equal(meta.width,1080);assert.equal(meta.height,1080);
   const caption=messageId?JSON.parse(form.get('media')).caption:form.get('caption');
   assert.ok(caption.includes(card.name)&&caption.includes(card.price)&&caption.includes('4.514'));
   assert.match(caption,/2,32 €/);
   assert.doesNotMatch(caption,/Modelo de referencia/);
   assert.match(form.get('reply_markup'),/Tienda/);
 }
});
test('sin piezas o precio anterior no se inventan cifras',()=>{
 const text=story({...card,pieces:null});
 assert.doesNotMatch(text,/100 piezas|Antes|%/);
});
