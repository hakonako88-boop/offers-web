import test from 'node:test';
import assert from 'node:assert/strict';
import { rankAli } from '../scripts/ali-radar.mjs';
const point = (date, price) => ({date,price,source:'publication'});
const history = {'aliexpress:2':[point('2026-12-10',100),point('2026-12-11',90)]};
const base = {id:'1',price:30};
const drop = {id:'2',price:80,communitySignalId:'b'};
const rank = (items,h=history,ids=[]) => rankAli(items,h,ids,Date.parse('2026-12-14'));
test('alterna construcciones sin perder candidatos ni desplazar pedidos',()=>{
 const blocks={id:'3',title:'Moc 1822pcs Building Block Toy',communitySignalId:'kit'};
 const home={id:'4',title:'Batidora'};
 const last='Modelo de bloques de construcción';
 const order=ids=>rankAli([blocks,home],{},ids,Date.now(),{},last);
 assert.deepEqual(order([]),[home,blocks]);
 assert.deepEqual(order(['kit']),[blocks,home]);
});

test('prioriza mínimo observado',()=>assert.equal(rank([base,drop])[0],drop));
test('no prioriza rebajas pequeñas',()=>assert.equal(rank([base,{...drop,price:89}])[0],base));
test('respeta peticiones',()=>assert.equal(rank([drop,{...base,communitySignalId:'a'}],history,['a'])[0].id,'1'));
test('ignora registros antiguos y aislados',()=>assert.equal(rank([base,drop],{'aliexpress:2':[point('2026-01-01',99),point('2026-12-11',99)]})[0],base));
