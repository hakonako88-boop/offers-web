import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {brickCaption} from '../scripts/chollosbrick.mjs';
const o={source:'telegram-brickclones',source_url:'https://t.me/BrickClones/24537',store:'AliExpress',brickAffiliate:true,title:'Bloques de construcción 5201 piezas',price:'109,39 €',image:'/tg/aliexpress-1005013722019284.jpg'};
const items=[{source:o.source,sourceUrl:o.source_url,text:'🎁 Marvel: Torre de los Vengadores - 76269 🎈 #AliExpress'}];
test('coste por 100 piezas solo si es inequívoco',()=>{
 assert.ok(brickCaption(o,items).includes('2,10 €'));
 assert.ok(!brickCaption({...o,title:o.title+' o 400 piezas'},items).includes('/ 100'));
});
test('imagen cuadrada y modelo completo para móvil',async()=>{
 const {renderBrickCard,brickLayout}=await import('../scripts/brick-card.mjs');
 const meta=await sharp(await renderBrickCard(o,items)).metadata();
 assert.deepEqual([meta.width,meta.height,meta.format],[1080,1080,'jpeg']);
 const title='Harry Potter: Ministerio de Magia: Edición para Coleccionistas';
 const long=[{...items[0],text:title+' - 76476 🎈 #AliExpress'}];
 const layout=await brickLayout(o,long);
 assert.equal([layout.series,...layout.lines].join(' '),title);
 assert.equal(await renderBrickCard({...o,image:'/tg/missing.jpg'},items),null);
 assert.equal(await renderBrickCard({...o,image:'/tg/../../.env'},items),null);
});
