import {readFileSync} from 'node:fs';
import test from 'node:test';
test('GitHub Pages incluye la ruta enlazada desde portada',()=>{
 const script=readFileSync(new URL('../scripts/export-github.mjs',import.meta.url),'utf8');
 assert.ok(script.includes('await render("/chollosbrick", "chollosbrick/index.html");'));
});
import assert from 'node:assert/strict';
import * as catalog from '../scripts/chollosbrick.mjs';
test('la ficha genérica no oculta el modelo del mensaje exacto ni introduce enlaces ajenos',()=>{
 const item={source:'telegram-brickclones',sourceUrl:'https://t.me/BrickClones/24537',text:'‍ 📍 🎁 Marvel: Torre de los Vengadores - 76269 🎈 #AliExpress Antes: 227 € https://example.com'};
 const o={source:item.source,source_url:item.sourceUrl,title:'MOC Juego de bloques de construcción de rascacielos futurista, 5201 piezas',price:'109,39 €',store:'AliExpress',brickAffiliate:true};
 const caption=catalog.brickCaption?.(o,[item]) || '';
 assert.doesNotMatch(caption,/brickclones/i);
 assert.doesNotMatch(caption,/No se acredita/);
 assert.match(caption,/Bloques de construcción/);
 assert.ok(caption.startsWith('🧱 Marvel: Torre de los Vengadores · 76269'));
 assert.ok(caption.includes('5201 piezas') && caption.includes(o.price) && !caption.includes('example.com'));
 assert.equal(catalog.brickCaption(o,[{...item,sourceUrl:item.sourceUrl+'1'}]),null);
 assert.equal(catalog.brickCaption(o,[item,item]),null);
 assert.equal(catalog.brickCaption(o,[{...item,text:'🎁 https://spam.com - 76269 🎈 #AliExpress'}]),null);
});
test('admite Building Block Model y referencia pegada al guion en el mensaje 24544',()=>{
 const item={source:'telegram-brickclones',sourceUrl:'https://t.me/BrickClones/24544',text:'‍ 📍 🎁 Harry Potter: Piedra Filosofal: Edición para coleccionistas- 76466 🎈 #AliExpress ⛔️ Antes:'};
 const o={source:item.source,source_url:item.sourceUrl,title:'New The Cheapest 1571Pcs Educational Toy Ornament Birthday Gift White Owl Collectible Building Block Model for Adults',price:'32,19 €',store:'AliExpress',brickAffiliate:true};
 assert.equal(brick(o.title,o.price)?.pieces,1571);
 assert.ok(catalog.brickCaption(o,[item])?.includes('coleccionistas · 76466'));
 assert.equal(brick('Building Block storage case',10),null);
});
test('coche MOC con piezas, sin confundir la referencia de otra marca',()=>{
 const title='Modelo técnico MOC de coche de carreras clásico de película, escala 1:8, 1872 piezas, coche hipercar de Regreso al Futuro';
 const o={title,price:'35,79 €',source:'telegram-brickclones',source_url:'https://t.me/BrickClones/24557',store:'AliExpress',brickAffiliate:true};
 const item={source:o.source,sourceUrl:o.source_url,text:'🎁 Delorean Máquina del Tiempo de Regreso al Futuro - 10300 🎈 #AliExpress'};
 assert.equal(brick(title,o.price)?.pieces,1872);
 assert.equal(brick('Modelo técnico MOC de coche de carreras',20),null);
 assert.equal(brick(title+' instrucciones',20),null);
 const caption=catalog.brickCaption(o,[item]);
 assert.match(caption,/Regreso al Futuro/);
 assert.doesNotMatch(caption,/10300/);
});
import {brick} from '../scripts/chollosbrick.mjs';
test('precio por 100 piezas solo con cantidad inequívoca',()=>{
 assert.equal(brick('Bloques de construcción 1.200 piezas','30,00 €').unit,'2,50 €');
 assert.equal(brick('Building blocks 300 pcs',12).unit,'4,00 €');
 assert.equal(brick('Bloques de construcción 2026',10).unit,null);
});
test('excluir imitaciones, accesorios y falsos positivos',()=>{
 for(const t of ['LEGO réplica 1200 piezas','Cable para LEGO 12345','Bloques de yoga','Puzzle 500 piezas','Clon de bloques de construcción'])assert.equal(brick(t,12),null);
 assert.equal(brick('Building blocks','desde 10 €'),null);
});
