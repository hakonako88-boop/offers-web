import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const guide = JSON.parse(fs.readFileSync('data/mobile-comparison.json','utf8'));
const offers = JSON.parse(fs.readFileSync('data/offers.json','utf8'));
test('comparison uses exact existing offers, photos and primary sources', () => {
  assert.equal(new Set(guide.products.map(p => p.offerId)).size, guide.products.length);
  for (const product of guide.products) {
    const offer = offers.find(o => o.source_product_id === product.offerId);
    assert(offer?.url && offer?.image);
    assert(fs.existsSync(`public${offer.image}`));
    assert.equal(new URL(product.source).hostname,'www.mi.com');
    assert(product.pros.length >= 3 && product.cons.length >= 3);
  }
});
test('comparison keeps affiliate URLs and warns against subtracting coupons twice', () => {
  const source = fs.readFileSync('app/components/MobileComparison.tsx','utf8');
  assert.match(source,/href=\{p\.deal\.affiliateUrl\}/u);
  assert.match(source,/No restes el cupón otra vez/u);
  assert.match(source,/scope="col"/u);
  assert.match(source,/scope="row"/u);
  assert.match(source,/allDeals\.find/u);
});
test('publisher confirms Telegram delivery and does not resend the same review', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chollos-mobile-test-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.mkdirSync(path.join(dir, 'data'));
  for (const name of ['publish-mobile-comparison.mjs', 'mobile-comparison-content.mjs']) {
    fs.copyFileSync(path.join('scripts', name), path.join(dir, 'scripts', name));
  }
  fs.writeFileSync(path.join(dir, 'data', 'posts.json'), '[]');
  fs.writeFileSync(path.join(dir, 'data', 'mobile-comparison.json'), JSON.stringify({
    id:'test-guide', title:'Comparativa', intro:'Introducción', reviewed:'2026-01-01',
    products:[
      {offerId:'product-1',name:'Modelo uno',verdict:'Descripción',screen:'Pantalla',chip:'Procesador',battery:'Batería',camera:'Cámara'},
      {offerId:'product-2',name:'Modelo dos',verdict:'Descripción',screen:'Pantalla',chip:'Procesador',battery:'Batería',camera:'Cámara'},
    ],
  }));
  fs.writeFileSync(path.join(dir, 'data', 'offers.json'), JSON.stringify([
    {source_product_id:'product-1',image:'/test.jpg',url:'https://shop.example/item'},
    {source_product_id:'product-2',image:'/test2.jpg',url:'https://shop.example/item2'},
  ]));
  fs.writeFileSync(path.join(dir, 'mock-fetch.mjs'), `
    import fs from 'node:fs';
    globalThis.fetch = async (url) => {
      const method = String(url).split('/').pop();
      if (!String(url).startsWith('https://api.telegram.org/')) return new Response('ok');
      fs.appendFileSync('calls.txt', method + '\\n');
      if (process.env.TEST_REJECT_TELEGRAM === 'true') return Response.json({ok:false,description:'rejected'});
      return Response.json({ok:true,result:method === 'sendMediaGroup' ? [{message_id:123},{message_id:125}] : {message_id:124}});
    };
  `);
  const run = (extra = {}) => spawnSync(process.execPath, ['--import','./mock-fetch.mjs','scripts/publish-mobile-comparison.mjs'], {
    cwd:dir, encoding:'utf8', env:{...process.env,PUBLISH_TELEGRAM:'true',TELEGRAM_BOT_TOKEN:'test-only',TELEGRAM_CHANNEL_ID:'test-only',...extra},
  });
  const rejected = run({TEST_REJECT_TELEGRAM:'true'});
  assert.notEqual(rejected.status, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'data','posts.json'),'utf8'))[0].telegram_reviewed, undefined);
  fs.writeFileSync(path.join(dir,'calls.txt'), '');
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const second = run();
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(fs.readFileSync(path.join(dir,'calls.txt'),'utf8').trim().split('\n'), ['sendMediaGroup','sendMessage']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'data','posts.json'),'utf8'))[0].message_id, 123);
});
