import sharp from 'sharp';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { buildDailySummary, createDailySummaryCard, previousMadridDate, selectDailyOffers } from '../scripts/publish-daily-summary.mjs';

function offer({ id, store, price, previousPrice, date, coupon = '' }) {
  return { source_product_id: id, title: `Producto interesante ${id}`, store, price, previousPrice, date, coupon, image: `/tg/${id}.jpg`, url: `https://example.com/${id}` };
}

test('selects complete high-saving offers from the requested Madrid day and diversifies stores', () => {
  const target = '2026-08-25';
  const midday = Math.floor(Date.parse('2026-08-25T12:00:00+02:00') / 1000);
  const offers = [
    offer({ id: 'a1', store: 'Amazon', price: '20,00 €', previousPrice: '100,00 €', date: midday }),
    offer({ id: 'a2', store: 'Amazon', price: '30,00 €', previousPrice: '100,00 €', date: midday }),
    offer({ id: 'a3', store: 'Amazon', price: '40,00 €', previousPrice: '100,00 €', date: midday }),
    offer({ id: 'm1', store: 'Miravia', price: '50,00 €', previousPrice: '100,00 €', date: midday }),
    offer({ id: 'p1', store: 'PcComponentes', price: '60,00 €', previousPrice: '100,00 €', date: midday }),
    offer({ id: 'old', store: 'AliExpress', price: '1,00 €', previousPrice: '100,00 €', date: midday - 86400 }),
    { ...offer({ id: 'broken', store: 'AliExpress', price: '1,00 €', previousPrice: '100,00 €', date: midday }), image: '' },
  ];
  const selected = selectDailyOffers(offers, target);
  assert.deepEqual(selected.map((item) => item.source_product_id), ['a1', 'm1', 'p1']);
  assert.equal(selected.filter((item) => item.store === 'Amazon').length, 1);
});

test('el quinto producto conserva su foto, enlace y cupón copiable sin exceder el pie de foto',async()=>{
 const items=Array.from({length:5},(_,i)=>offer({id:String(i),store:'AliExpress',price:'35 €',previousPrice:'45 €',date:1,coupon:'EXTRA'+i}));
 const result=buildDailySummary(items,'2026-12-17');
 assert.equal(result.keyboard.inline_keyboard.length,5);
 assert.match(result.telegram,/<code>EXTRA4<\/code>/);
 assert.ok(result.telegram.includes('https://example.com/4'));
 assert.ok(result.telegram.replace(/<[^>]+>/g,'').length<=1024);
 assert.equal(result.post.images.length,5);
 const blue=await sharp({create:{width:60,height:60,channels:3,background:'blue'}}).png().toBuffer();
 const card=await createDailySummaryCard(items.map(x=>({...x,image:'https://example.com'+x.image})),'2026-12-17',
   {fetchImpl:async url=>({ok:url.endsWith('4.jpg'),arrayBuffer:async()=>blue})});
 const pixels=await sharp(card).removeAlpha().raw().toBuffer();
 assert.ok(pixels.some((v,i)=>i%3===2 && v>210 && pixels[i-1]<50 && pixels[i-2]<50));
});

test('un cupón no valida un precio de referencia inflado',()=>{
 const item=offer({id:'drill',store:'AliExpress',price:'22,19 €',previousPrice:'87,11 €',date:Date.parse('2026-12-17T12:00Z')/1000,coupon:'SNNES02'});
 item.title='Taladro eléctrico DEKO';
 assert.equal(selectDailyOffers([item],'2026-12-17',5).length,0);
});

test('creates a compact Telegram summary with affiliate destinations and a web post', () => {
  const date = Math.floor(Date.parse('2026-08-25T12:00:00+02:00') / 1000);
  const offers = [
    offer({ id: 'one', store: 'AliExpress', price: '12,99 €', previousPrice: '29,99 €', date, coupon: 'AHORRA3' }),
    offer({ id: 'two', store: 'PcComponentes', price: '299,00 €', previousPrice: '399,00 €', date }),
  ];
  const summary = buildDailySummary(offers, '2026-08-25');
  assert.match(summary.telegram, /TOP 2 CHOLLOS DEL DÍA/u);
  assert.match(summary.telegram, /https:\/\/example\.com\/one/u);
  assert.match(summary.telegram, /Cupón: AHORRA3/u);
  assert.match(summary.telegram, /MEJOR CHOLLO/u);
  assert.match(summary.telegram, /Ahorras 17,00/u);
  assert.equal(summary.album.length, 2);
  assert.equal(summary.album[0].media, 'https://chollosaldia.com/tg/one.jpg');
  assert.match(summary.album[0].caption, /TOP 2 CHOLLOS DEL DÍA/u);
  assert.match(summary.album[0].caption, /Cupón:<\/b> <code>AHORRA3/u);
  assert.match(summary.album[1].caption, /https:\/\/example\.com\/two/u);
  assert.equal(summary.post.id, 'resumen-diario-2026-08-25');
  assert.equal(summary.post.image, '/tg/one.jpg');
  assert.deepEqual(summary.post.images, ['/tg/one.jpg', '/tg/two.jpg']);
  assert.deepEqual(summary.keyboard.inline_keyboard.map((row) => row[0].url), [
    'https://example.com/one', 'https://example.com/two',
  ]);
  assert.match(summary.keyboard.inline_keyboard[0][0].text, /12,99 € · VER EN ALIEXPRESS/u);
});

test('creates one professional ranking cover instead of relying only on an album', async () => {
  const date = Math.floor(Date.parse('2026-08-25T12:00:00+02:00') / 1000);
  const offers = [
    { ...offer({ id: 'one', store: 'AliExpress', price: '12,99 €', previousPrice: '29,99 €', date }), image: 'https://img.test/one.svg' },
    { ...offer({ id: 'two', store: 'Amazon', price: '19,99 €', previousPrice: '39,99 €', date }), image: 'https://img.test/two.svg' },
  ];
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500"><rect width="500" height="500" fill="white"/><circle cx="250" cy="250" r="180" fill="#ff5a36"/></svg>');
  const card = await createDailySummaryCard(offers, '2026-08-25', {
    fetchImpl: async () => new Response(svg, { status: 200, headers: { 'content-type': 'image/svg+xml' } }),
  });
  assert.ok(card.length > 10_000);
  assert.equal(card[0], 0xff);
  assert.equal(card[1], 0xd8);
});

test('publishes an indexable daily product selection on editorial days when enough deals exist', () => {
  const date = Math.floor(Date.parse('2026-10-15T12:00:00+02:00') / 1000);
  const offers = [
    offer({ id: 'one', store: 'Amazon', price: '20,00 €', previousPrice: '30,00 €', date }),
    offer({ id: 'two', store: 'AliExpress', price: '40,00 €', previousPrice: '50,00 €', date }),
    offer({ id: 'three', store: 'Miravia', price: '60,00 €', previousPrice: '70,00 €', date }),
  ];
  const summary = buildDailySummary(offers, '2026-10-15');
  assert.equal(summary.post.id, 'mejores-productos-dia-2026-10-15');
  assert.equal(summary.post.source, 'daily-editorial');
  assert.deepEqual(summary.post.offer_ids, ['one', 'two', 'three']);
  assert.match(summary.post.body, /Cómo aprovechar estas rebajas/u);
});

test('schedules the professional summary for 21:45 Madrid and stores duplicate protection', () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/daily-summary.yml', import.meta.url), 'utf8');
  const script = fs.readFileSync(new URL('../scripts/publish-daily-summary.mjs', import.meta.url), 'utf8');
  assert.match(workflow, /cron:\s*"45 19,20 \* \* \*"/u);
  assert.match(workflow, /types:\s*\[daily_summary\]/u);
  assert.match(workflow, /TELEGRAM_BOT_TOKEN/u);
  assert.match(script, /Europe\/Madrid/u);
  assert.match(script, /publishedDates/u);
  assert.match(script, /sendMediaGroup/u);
  assert.match(script, /sendPhoto/u);
  assert.match(script, /current\.hour < 21 \|\| \(current\.hour === 21 && current\.minute < 45\)/u);
  assert.match(script, /sendProfessionalSummary/u);
  assert.equal(previousMadridDate(new Date('2026-08-29T00:05:00+02:00')), '2026-08-28');
  assert.equal(previousMadridDate(new Date('2026-12-01T00:05:00+01:00')), '2026-11-30');
});

test('nightly top deals reject generic fashion and implausible marketplace reference prices', () => {
  const target = '2026-08-25';
  const date = Math.floor(Date.parse('2026-08-25T12:00:00+02:00') / 1000);
  const selected = selectDailyOffers([
    { ...offer({ id: 'shoe', store: 'Amazon', price: '39,00 €', previousPrice: '100,00 €', date }), title: 'Zapatillas de moda' },
    { ...offer({ id: 'inflated', store: 'AliExpress', price: '90,00 €', previousPrice: '300,00 €', date }), title: 'Escritorio eléctrico' },
    { ...offer({ id: 'fan', store: 'Amazon', price: '25,00 €', previousPrice: '40,00 €', date }), title: 'Ventilador silencioso' },
    { ...offer({ id: 'wrong', store: 'Amazon', price: '239,95 €', previousPrice: '300,00 €', date }), title: 'Cepillo eléctrico oferta 90,00€' },
  ], target);
  assert.deepEqual(selected.map((item) => item.source_product_id), ['fan']);
});

test('nightly top deals reject an inflated reference price on expensive catalogue products', () => {
  const date = Math.floor(new Date('2026-08-25T14:00:00+02:00').getTime() / 1000);
  const selected = selectDailyOffers([
    { ...offer({ id: 'inflated-laptop', date, store: 'PcComponentes', price: '614,17 €', previousPrice: '1546,95 €' }), title: 'Portátil profesional 16 GB y SSD' },
    { ...offer({ id: 'credible-robot', date, store: 'Amazon', price: '399,98 €', previousPrice: '549,99 €' }), title: 'Robot aspirador con estación automática' },
  ], '2026-08-25');
  assert.doesNotMatch(selected.map((offer) => offer.title).join(' '), /Portátil profesional/u);
});
