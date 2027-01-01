import test from 'node:test';
import assert from 'node:assert/strict';
import {
  instagramCaption,
  instagramImageUrl,
  instagramPublicationWindow,
  selectInstagramOffer,
} from '../scripts/instagram-publication.mjs';

const recent = Math.floor(Date.parse('2026-08-31T12:00:00+02:00') / 1000);

test('excluye ofertas futuras, agotadas, ocultas y retiradas', () => {
  const now = new Date(recent * 1000);
  const offer = { message_id: 7, title: 'Pizarra de madera', price: '12 €', image: '/tg/7.jpg', date: recent };
  for (const fields of [{ date: recent + 1 }, { expired: true }, { hidden: true }, { removed: true }, { status: 'sold_out' }]) {
    assert.equal(selectInstagramOffer([{ ...offer, ...fields }], {}, { now }), null);
  }
});

test('el envío general no recupera la cerveza pendiente al día siguiente', () => {
  const now = new Date(recent * 1000);
  const base = { message_id: 7, price: '12 €', image: '/tg/7.jpg', date: recent };
  for (const title of ['Cerveza lager especial', 'Pack de cervezas', 'Alhambra Especial 12 botellas']) {
    assert.equal(selectInstagramOffer([{ ...base, title }], {}, { now }), null);
  }
  assert.ok(selectInstagramOffer([{ ...base, title: 'Cafetera italiana' }], {}, { now }));
});

test('separa precio, ficha y publicidad sin arrastrar el resto del texto', () => {
  const caption = instagramCaption({ message_id: 25, title: 'Pizarra de madera', price: '12 €', text: 'Antes: 22 €\nAhora: 12 €' });
  assert.match(caption, /12 €\n📛 Antes: 22 €\n\n🔎/u);
  assert.match(caption, /Publicidad · Enlace de afiliado/u);
  assert.doesNotMatch(caption, /Ahora:|\n\n\n/u);
});

test('selects a recent visual offer that has not been posted to Instagram', () => {
  const offers = [
    { source_product_id: 'a1', title: 'Auriculares con cancelación de ruido', price: '29,99 €', store: 'AliExpress', image: '/tg/a1.jpg', date: recent, text: 'DESCUENTO: 40%' },
    { source_product_id: 'm1', title: 'Televisor OLED 55 pulgadas', price: '799 €', store: 'MediaMarkt', image: '/tg/m1.jpg', date: recent, text: 'DESCUENTO: 25%' },
  ];
  const selected = selectInstagramOffer(offers, { published: [{ offerId: 'a1' }] }, { now: new Date('2026-08-31T13:00:00+02:00') });
  assert.equal(selected.source_product_id, 'm1');
  assert.equal(instagramImageUrl(selected), 'https://chollosaldia.com/tg/m1.jpg');
});

test('does not select gaming offers for Instagram', () => {
  const now = new Date('2026-08-29T10:00:00Z');
  const offer = {
    source_product_id: 'game-1', title: 'Videojuego PlayStation 5', price: '29,99 €',
    image: '/tg/game.jpg', date: Math.floor(now.getTime() / 1000),
  };
  assert.equal(selectInstagramOffer([offer], { published: [] }, { now }), null);
});

test('limits Instagram to useful daytime slots and four posts per day', () => {
  assert.equal(instagramPublicationWindow({}, { now: new Date('2026-08-31T03:00:00+02:00') }).reason, 'quiet-hours');
  const state = { published: Array.from({ length: 4 }, (_, index) => ({ offerId: `x${index}`, publishedAt: `2026-08-31T${10 + index}:00:00.000Z` })) };
  assert.equal(instagramPublicationWindow(state, { now: new Date('2026-08-31T21:00:00+02:00') }).reason, 'daily-limit');
});

test('builds an Instagram caption with price, coupon and the web offer', () => {
  const caption = instagramCaption({
    source_product_id: 'ali-123', title: 'Robot aspirador inteligente', store: 'AliExpress', price: '99,99 €', coupon: 'AHORRO10', image: '/tg/x.jpg',
  });
  assert.match(caption, /99,99 €/u);
  assert.match(caption, /AHORRO10/u);
  assert.match(caption, /chollosaldia\.com\/oferta\/ali-123\//u);
  assert.match(caption, /chollosaldia\.com\/instagram y toca la foto/u);
  assert.doesNotMatch(caption, /enlace de la bio/iu);
});
