import test from 'node:test';
import { amazonRadarNote, formatAmazonTelegramCaption, SEARCH_TOPICS } from '../scripts/amazon-offers.mjs';

test('el radar compara publicaciones propias sin prometer mínimos de mercado', () => {
  const offer = { asin:'B000000001', price:'80,00 €',priceAmount:80,title:'Televisor OLED' };
  const row = {asin:offer.asin,price:'100,00 €',publishedAt:'2026-01-01T10:00Z'};
  const note = amazonRadarNote(offer,[row,{...row,price:'120,00 €'}], Date.parse('2026-01-03T10:00Z'));
  assert.match(note,/20,00.*menos.*publicado/i);
  assert.match(formatAmazonTelegramCaption({...offer,radarNote:note}),/20,00/);
  assert.equal(amazonRadarNote(offer,[]),'');
  assert.equal(amazonRadarNote(offer,[{...row,price:'79,00 €'}]),'');
  assert.doesNotMatch(formatAmazonTelegramCaption({...offer,dealType:'NORMAL'}),/Oferta temporal|Oferta flash/);
  assert.match(formatAmazonTelegramCaption({...offer,dealType:'LIGHTNING_DEAL'}),/Oferta flash/);
});

test('la rotación incluye móvil, televisor, hogar y batería sin omitir temas', () => {
  const words = topicsForRun(0,SEARCH_TOPICS.length).map(x=>x.keywords).join(' ');
  for (const word of ['smartphone','televisor','robot aspirador','estación de energía','detergente']) assert.ok(words.includes(word));
});
import { amazonRepostAllowed } from '../scripts/amazon-offers.mjs';
test('elige la foto principal de mayor resolución indicada por Amazon', () => {
  const item = structuredClone(qualifyingItem);
  item.images.primary.large = {url:'https://example.test/a',width:320,height:320};
  Object.assign(item.images.primary.medium,{width:640,height:640});
  assert.equal(normalizeAmazonItem(item).image,item.images.primary.medium.url);
});

test('Amazon: solo vuelve a anunciar un nuevo mínimo significativo del mismo ASIN', () => {
  const now = Date.parse('2026-12-12T10:00Z');
  const offer = { asin: 'B000000001', price: '90,00 €', priceAmount: 90 };
  const prior = { asin: offer.asin, price: '100,00 €', publishedAt: '2026-12-11T10:00Z' };
  const check = (entries, candidate = offer) => amazonRepostAllowed(candidate, entries, now);
  assert.ok(check([prior]));
  for (const price of ['99,99 €', '90,00 €', 'sin precio', '100 USD']) {
    assert.equal(check([prior, {...prior, price}]), false);
  }
  assert.equal(check([{...prior, publishedAt:'2026-12-12T09:00Z'}]), false);
  assert.equal(check([{...prior,price:'20,00 €'}], {...offer,price:'18,00 €',priceAmount:18}), false);
  assert.equal(check([prior], {...offer,price:'90,00 USD'}), false);
  assert.equal(check([{...prior,asin:'B000000002'}]), false);
});
import assert from 'node:assert/strict';
import { formatAmazonCaption, normalizeAmazonItem, topicsForRun } from '../scripts/amazon-offers.mjs';

const qualifyingItem = {
  asin: 'B0TESTDEAL1',
  detailPageURL: 'https://www.amazon.es/dp/B0TESTDEAL1?tag=chollos00a-21',
  images: { primary: { medium: { url: 'https://images.example.test/item.jpg' } } },
  itemInfo: { title: { displayValue: 'Auriculares inalámbricos de prueba' } },
  offersV2: {
    listings: [{
      isBuyBoxWinner: true,
      condition: { value: 'New' },
      availability: { type: 'IN_STOCK' },
      type: 'LIGHTNING_DEAL',
      price: {
        money: { amount: 39.99, displayAmount: '39,99 €' },
        savingBasis: { money: { displayAmount: '79,99 €' } },
        savings: { money: { displayAmount: '40,00 €' }, percentage: 50 },
      },
    }],
  },
};

test('only explicit EUR prices can support an extra Amazon slot', () => {
  const item = structuredClone(qualifyingItem);
  const price = item.offersV2.listings[0].price;
  assert.equal(normalizeAmazonItem(item,'Tecnología').verifiedDeal,false);
  price.money.currency = 'EUR';
  price.savingBasis.money = { amount:79.99, currency:'EUR', displayAmount:'79,99 €' };
  const deal = normalizeAmazonItem(item,'Tecnología');
  assert.equal(deal.verifiedDeal,true);
  assert.equal(deal.basisAmount,79.99);
  price.savingBasis.money.currency = 'USD';
  assert.equal(normalizeAmazonItem(item,'Tecnología').verifiedDeal,false);
});

test('keeps only real Amazon discounts with all publishable data', () => {
  const offer = normalizeAmazonItem(qualifyingItem, 'Tecnología');
  assert.equal(offer.asin, 'B0TESTDEAL1');
  assert.equal(offer.discount, 50);
  assert.match(formatAmazonCaption(offer), /CHOLLO EN AMAZON/);
  assert.match(formatAmazonCaption(offer), /Ahora: 39,99 €/);
  assert.match(formatAmazonCaption(offer), /Antes: 79,99 €/);
  assert.match(formatAmazonCaption({ ...offer, checkedAt: '2026-08-15T10:00:00.000Z' }), /Precio Amazon comprobado/);
});

test('does not publish a normal product with no deal or meaningful discount', () => {
  const ordinary = structuredClone(qualifyingItem);
  ordinary.offersV2.listings[0].type = 'NEW';
  ordinary.offersV2.listings[0].price.savings.percentage = 5;
  assert.equal(normalizeAmazonItem(ordinary, 'Tecnología'), null);
});

test('rotates product searches between runs', () => {
  assert.notEqual(topicsForRun(0)[0].keywords, topicsForRun(2)[0].keywords);
});

test('selected source keeps exact API products without editorial discount thresholds, but still requires stock and data', () => {
  const item = structuredClone(qualifyingItem);
  item.offersV2.listings[0].type = 'NEW';
  item.offersV2.listings[0].price.savings.percentage = 0;
  assert.equal(normalizeAmazonItem(item, 'Tecnología'), null);
  assert.ok(normalizeAmazonItem(item, 'Tecnología', { selectedSource: true }));
  item.offersV2.listings[0].availability.type = 'OUT_OF_STOCK';
  assert.equal(normalizeAmazonItem(item, 'Tecnología', { selectedSource: true }), null);
  item.images = {};
  assert.equal(normalizeAmazonItem(item, 'Tecnología', { selectedSource: true }), null);
});
