test('los sets de construcción tampoco llegan al general',()=>{
 assert.equal(routeBrick({title:'Set de construcción del Telescopio Espacial Hubble'},'general'),-1005984399695);
});
import test from 'node:test';
import assert from 'node:assert/strict';
import {brickOnly,routeBrick} from '../scripts/brick-route.mjs';
test('bloques y LEGO solo al canal temático, sin afectar a otras ofertas',()=>{
 for(const o of [{title:'LEGO® Icons'}, {title:'Set de bloques de construcción'}, {title:'Building Block Model'}, {communitySource:'telegram-brickclones'}, {source_url:'https://t.me/BrickClones/123'}, {title:'Modelo técnico MOC de coche'}]){
   assert.equal(brickOnly(o),true);
   assert.equal(routeBrick(o,'general'),-1005984399695);
 }
 for(const title of ['Bloques de yoga','Pantalón gallego','Cafetera'])assert.equal(routeBrick({title},'general'),'general');
});
test('desactivar el reparto bloquea los bloques en lugar de enviarlos al general',()=>{
 assert.throws(()=>routeBrick({title:'LEGO Star Wars'},'general',false));
});
