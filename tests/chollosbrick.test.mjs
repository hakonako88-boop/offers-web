import {readFileSync} from 'node:fs';
import test from 'node:test';
test('GitHub Pages incluye la ruta enlazada desde portada',()=>{
 const script=readFileSync(new URL('../scripts/export-github.mjs',import.meta.url),'utf8');
 assert.ok(script.includes('await render("/chollosbrick", "chollosbrick/index.html");'));
});
import assert from 'node:assert/strict';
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
