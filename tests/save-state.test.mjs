import test from 'node:test';
import assert from 'node:assert/strict';
import {saveState} from '../scripts/save-state.mjs';
test('si main cambia durante la subida, actualiza la base antes de reintentar',()=>{
 let revision=0;
 const git=cmd=>{
   if(cmd==='pull')revision++;
   if(cmd==='push'&&revision===1)throw Error('remote rejected: cannot lock ref');
 };
 saveState(git);
 assert.equal(revision,2);
});
test('no reintenta conflictos de datos ni rechazos de permisos',()=>{
 for(const fail of ['pull','push']){
   let n=0;
   assert.throws(()=>saveState(cmd=>{if(cmd===fail){n++;throw Error('conflict')}}));
   assert.equal(n,1);
 }
});
test('una carrera persistente se detiene tras tres intentos',()=>{
 let n=0;
 assert.throws(()=>saveState(cmd=>{if(cmd==='push'){n++;throw Error('non-fast-forward')}}));
 assert.equal(n,3);
});
