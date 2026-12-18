import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import fs from 'node:fs';
import { createDealImageCard, dealImageCardFilename, dealImageTitleLines, cardOverlay } from '../scripts/deal-image-card.mjs';

test('builds a square branded JPEG from the clean product image', async () => {
  const product = Buffer.from(`
    <svg width="800" height="600" xmlns="http://www.w3.org/2000/svg">
      <rect width="800" height="600" fill="#ffffff"/>
      <circle cx="400" cy="300" r="210" fill="#dbeafe" stroke="#2563eb" stroke-width="28"/>
    </svg>
  `);
  const result = await createDealImageCard({
    imageBytes: product,
    store: 'AliExpress',
    title: 'Auriculares Bose QuietComfort SC',
    price: '169,00 €',
    previousPrice: '299,00 €',
    discount: 43,
    coupon: 'ESFS02',
  });
  const metadata = await sharp(result).metadata();
  assert.equal(metadata.format, 'jpeg');
  assert.equal(metadata.width, 1200);
  assert.equal(metadata.height, 1200);
  assert.ok(result.length > 20_000);
  const {data}=await sharp(result).extract({left:97,top:85,width:1,height:1}).raw().toBuffer({resolveWithObject:true});
  assert.ok(data[0]>data[1] && data[0]>data[2], 'compact orange brand mark replaces the heavy header bar');
  const lower=await sharp(result).extract({left:10,top:950,width:1,height:1}).raw().toBuffer();
  assert.ok(lower[0]>240 && lower[1]>240 && lower[2]>230,'price panel is light, not a large green block');
});

test('image uses a concise commercial name, not the complete catalogue description',()=>{
 assert.match(dealImageTitleLines('Bose QuietComfort SC Headphones Auriculares inalámbricos').join(' '),/Bose QuietComfort/);
 const title='Auriculares de prueba con muchas características y modelo completo '.repeat(4).trim();
 assert.ok(dealImageTitleLines(title).join(' ').length<=64);
 assert.ok(dealImageTitleLines(title).length<=2);
 assert.ok(!dealImageTitleLines(title).join(' ').includes('…'));
 assert.ok(fs.existsSync('public/fonts/BarlowCondensed-ExtraBold.ttf'));
 assert.ok(fs.existsSync('public/fonts/BarlowCondensed-OFL.txt'));
 assert.match(fs.readFileSync('scripts/deal-image-card.mjs','utf8'),/fontfile:TITLE_FONT/);
 for(const file of ['sync-aliexpress-deals','sync-amazon-deals','sync-miravia-deals','sync-mediamarkt-deals','sync-awin-retailers','process-telegram-inbox']) assert.match(fs.readFileSync(`scripts/${file}.mjs`,'utf8'),/title: offer.title/);
});

test('long catalogue descriptions retain a square marketing card and do not cover the price',async()=>{
 const photo=await sharp({create:{width:180,height:180,channels:3,background:'#eee'}}).png().toBuffer();
 const title='Auriculares inalámbricos con cancelación de ruido, conexión Bluetooth, micrófono integrado, estuche de transporte, autonomía de 24 horas y cable de audio incluidos, modelo y variante de prueba';
 const card=await createDealImageCard({imageBytes:photo,title,price:'107,90 €',store:'AliExpress'});
 const meta=await sharp(card).metadata();
 assert.equal(meta.height,1200);
 assert.equal(meta.width,1200);
 assert.ok(cardOverlay({title,price:'107,90 €'}).toString().includes(title));
 const pixel=await sharp(card).extract({left:10,top:meta.height-10,width:1,height:1}).raw().toBuffer();
 assert.ok(pixel[1]>pixel[0] && pixel[1]>pixel[2], 'brand footer follows the expanded card');
});

test('marketing image keeps the name and price, leaving coupon and price comparisons to the caption',()=>{
 const svg=cardOverlay({title:'Auriculares Bose QuietComfort SC',store:'AliExpress',price:'107,90 €',previousPrice:'172,60 €',discount:37,coupon:'ESD1123'}).toString();
 assert.match(svg,/107,90/);
 assert.match(svg,/Bose QuietComfort/);
 assert.doesNotMatch(svg,/172,60|ESD1123|−37|CUPÓN|PRECIO DE LA PUBLICACIÓN/);
 assert.match(svg,/fill="#123e30"/);
 assert.match(svg,/width="1104" height="218" rx="28" fill="#fff5ec" stroke="#f66116"/);
 assert.match(svg,/fill="#b63000">107,90/);
 assert.match(svg,/stroke-dasharray="9 10"/);
 assert.doesNotMatch(svg,/fill="#fff0e4"/);
 assert.doesNotMatch(svg,/fill="#ad3007"/);
});

test('long coupon alternatives and special characters produce a valid image without cutting XML',async()=>{
 const photo=await sharp({create:{width:100,height:100,channels:3,background:'#fff'}}).png().toBuffer();
 const result=await createDealImageCard({imageBytes:photo,store:'AliExpress',price:'19,99 €',coupon:'UNO / DOS / CASHBACK',discount:140});
 assert.equal((await sharp(result).metadata()).width,1200);
});

test('la foto cuadrada ocupa al menos media tarjeta con título corto',async()=>{
 const imageBytes=Buffer.from('<svg width="700" height="700" xmlns="http://www.w3.org/2000/svg"><rect width="700" height="700" fill="blue"/></svg>');
 const result=await createDealImageCard({imageBytes,title:'Altavoz',store:'Amazon',price:'35 €'});
 const data=await sharp(result).extract({left:600,top:120,width:1,height:800}).raw().toBuffer();
 let count=0;
 for(let i=0;i<data.length;i+=3) if(data[i+2]>200 && data[i]<50) count++;
 assert.ok(count>=600);
});

test('creates safe and recognisable Telegram filenames', () => {
  assert.equal(dealImageCardFilename('AliExpress', '123/ABC'), 'aliexpress-123-ABC-telegram.jpg');
});

test('profile photo updates are restricted to the owners channel and use the vector brand',async()=>{
 const script=fs.readFileSync('scripts/optimize-telegram-channel.mjs','utf8');
 assert.match(script,/channel.username/);
 assert.match(script,/!== 'aldiachollos'/);
 assert.match(script,/channel.type !== 'channel'/);
 assert.match(script,/setChatPhoto/);
 const meta=await sharp('public/telegram-channel-avatar.svg').metadata();
 assert.equal(meta.width,1024);
});
