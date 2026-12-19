import test from 'node:test';
import assert from 'node:assert/strict';
test('Brick reserva una consulta a un candidato y mantiene una primera revisión',()=>{
 const rows=['nuevo','otro','candidato'].map(id=>({id,queueItemId:id,source:'telegram-brickclones'}));
 const state={seen:[{id:'candidato',disposition:'candidate'}]};
 assert.deepEqual(brickSlots(rows,6,[],true,state).slice(0,2).map(i=>i.id),['nuevo','candidato']);
});
import {brickSlots} from '../scripts/source-queue-priority.mjs';
test('BrickClones: reserva huecos sin quitar solicitudes ni repetir productos',()=>{
 const rows=['manual','a','b','c','d','e','f'].map((id,i)=>({id,queueItemId:id,source:i>=4?'telegram-brickclones':'other'}));
 const result=brickSlots(rows,6,['manual'],true);
 assert.deepEqual(result.map(x=>x.id),['manual','d','e','a','b','c','f']);
 assert.deepEqual(brickSlots(rows,6,[],false),rows);
});
import { rotateQueue } from '../scripts/source-queue-priority.mjs';

const row = id => ({id,queueItemId:id,sourceStore:'AliExpress',title:'Artículo',publishedAt:'2026-12-13T08:00:00Z'});
test('reserva tres turnos nuevos por reintento sin mover solicitudes ni otras fuentes',()=>{
  const rows = ['manual','a','b','c','d','e','f','g','h'].map(row);
  rows.splice(3,0,{id:'nolo'});
  const result = rotateQueue(rows,{seen:['a','b','c'].map(id=>({id}))},['manual']);
  assert.deepEqual(result.map(x=>x.id),['manual','d','e','nolo','f','a','g','h','b','c']);
});
test('un intento registrado sigue siendo reintento aunque desaparezca del historial corto',()=>{
  const rows=[{...row('old'),attempts:1},row('new')];
  assert.equal(rotateQueue(rows,{} )[0].id,'new');
  assert.deepEqual(rotateQueue(rows,{},[],false),rows);
});
test('no pierde enlaces ni los repite si se agotan los nuevos o los reintentos',()=>{
  for (let count=0;count<=32;count++) {
    const rows=Array.from({length:32},(_,i)=>({...row(String(i)),attempts:Number(i<count)}));
    const result=rotateQueue(rows,{});
    assert.deepEqual(new Set(result),new Set(rows));
    assert.equal(result.length, rows.length);
  }
});

test('prioriza un producto identificable sin dejar atrás los demás',()=>{
  const rows=[row('a'),row('b'),row('c'),{...row('d'),title:'Robot aspirador Roborock Qrevo',price:290}];
  assert.deepEqual(rotateQueue(rows,{}).map(x=>x.id),['a','b','d','c']);
});
