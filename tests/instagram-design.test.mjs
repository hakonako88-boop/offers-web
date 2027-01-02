import {test} from 'node:test';
import assert from 'node:assert/strict';
import {coverTitle,shownPrice,saving,photoRef} from '../scripts/instagram-design.mjs';
import {selectInstagramOffer,instagramPublicationWindow,assetName,instagramCaption} from '../scripts/instagram-publication.mjs';

const item={title:"Cafetera doméstica XL, 20 bares con depósito de agua",store:"Amazon",price:"82,00 €",previousPrice:"100 €",image:"/tg/test.jpg",source_product_id:"ig42"};
test("portada: conserva modelo y no muestra rebajas pequeñas ni importes no válidos",()=>{
  assert.equal(coverTitle(item.title),"Cafetera doméstica XL");
  assert.equal(saving(item).percent,18);
  assert.equal(saving({...item,price:"82,01 €"}).percent,0);
  assert.equal(saving({...item,price:"101 €"}),null);
  assert.equal(saving({...item,priceCondition:"Solo socios"}),null);
  for (const price of ["0 €","desde 10 €","2 x 10 €","USD 10","9 a 12 €",""])assert.equal(shownPrice(price),"");
});
test("la referencia se mantiene aunque cambie el precio; la portada cambia",()=>{
  assert.match(photoRef("ig42"),/^CD[A-Z0-9]{6}$/u);
  assert.notEqual(photoRef("ig42"),photoRef("ig43"));
  assert.notEqual(assetName(item),assetName({...item,price:"79 €"}));
  const message=instagramCaption({...item,coupon:"ABCD20",couponExpiresAt:"2020-01-01"});
  assert.ok(message.includes(photoRef("ig42")));
  assert.ok(message.includes("82,00 €"));
  assert.ok(message.includes("Publicidad"));
  assert.ok(!message.includes("ABCD20"));
  assert.ok(!message.includes("undefined"));
});
test("el carrusel cuenta como una sola publicación según Madrid",()=>{
  const published=Array.from({length:8},(_,i)=>({offerId:i,mediaId:"album",publishedAt:"2026-09-10T10:00:00Z"}));
  const now=new Date("2026-09-10T15:00:00Z");
  assert.ok(instagramPublicationWindow({published},{now}).allowed);
  const recent=published[0].publishedAt;
  const state={published:[{...published[0],title:"Smartphone Android",store:"Amazon",publishedAt:recent}]};
  const phone={...item,title:"Smartphone Android nuevo",date:now.getTime()/1000};
  const kitchen={...item,title:"Cafetera doméstica",store:"MediaMarkt",date:phone.date-60,source_product_id:"ig78"};
  assert.equal(selectInstagramOffer([phone,kitchen],state,{now})?.title,kitchen.title);
});
