import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {publishAlbums} from '../scripts/instagram-today.mjs';
import {publicOfferId} from '../scripts/instagram-publication.mjs';

const read = file => JSON.parse(fs.readFileSync('data/'+file+'.json'));
test('carruseles: comprueba las fotos, la fecha, los precios y dos pasadas sin duplicados',async()=>{
  const batch=read('instagram-batch');
  const offers=read('offers');
  const state=read('instagram-publications');
  const byId=new Map(offers.map(o=>[publicOfferId(o),o]));
  const recent=[];
  const now=new Date(batch.date+'T14:00:00Z');
  const expected=batch.groups.flatMap(g=>g.items).filter(x=>!state.published.some(p=>p.offerId===x.id) && byId.has(x.id));
  const calls=[];
  const args={config:{userId:'example',siteUrl:'https://example.com'},batch,offers,state,recent,now,save(){},report(){},
    verifyPublicImage:async url=>url.startsWith('https://'),verifyPublicDetail:async (url,id)=>url.endsWith('/'+id+'/'),
    graph:async (url,{parameters:p}={})=>{
      if(!p) return {status_code:'FINISHED'};
      calls.push(p);
      if(p.media_type){assert.equal(p.media_type,'CAROUSEL');assert.ok(p.children.split(',').length<=10);recent.push(p);}
      else if(!p.creation_id)assert.equal(p.is_carousel_item,'true');
      return {id:String(calls.length)};
    }};
  const before=state.published.length;
  await publishAlbums(args);
  const added=state.published.slice(before);
  assert.equal(added.length, expected.length);
  assert.equal(new Set(added.map(p=>p.offerId)).size,added.length);
  assert.equal(calls.filter(p=>p.creation_id).length,recent.length);
  for(const x of expected) assert.ok(recent.some(p=>p.caption.includes(x.name+' · '+x.price)&&(!x.coupon||p.caption.includes(x.coupon))));
  const count=calls.length;
  await publishAlbums({...args,state:{published:[]}});
  assert.equal(calls.length,count);
  await assert.rejects(publishAlbums({...args,now:new Date(0)}));
})
