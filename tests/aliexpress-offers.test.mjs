import assert from 'node:assert/strict';
import test from 'node:test';
import { offerReplyMarkup } from '../scripts/offer-presentation.mjs';
import {
  createAliExpressSignature,
  formatAliExpressCaption,
  formatAliExpressTelegramCaption,
  highResolutionAliExpressImage,
  normalizeAliExpressProduct,
  topicsForAliExpressRun,
} from '../scripts/aliexpress-offers.mjs';

test('preserves a model at the end of a moderately long product title in the Telegram caption', (t) => {
  const previous = process.env.OFFER_EXTENDED_TITLES;
  t.after(() => { if (previous === undefined) delete process.env.OFFER_EXTENDED_TITLES; else process.env.OFFER_EXTENDED_TITLES = previous; });
  process.env.OFFER_EXTENDED_TITLES = 'true';
  const offer = normalizeAliExpressProduct({
    product_id: 123456,
    product_title: 'Teléfono móvil con pantalla AMOLED, cámara principal y batería de larga duración con memoria ampliable Modelo NX-999',
    product_main_image_url: 'https://images.example/product.jpg',
    promotion_link: 'https://s.click.aliexpress.com/e/example',
    target_sale_price: '50.00',
    target_original_price: '100.00',
    lastest_volume: 250,
    promo_code: 'AHORRA10',
  }, 'Tecnología', ['teléfono']);
  assert.ok(offer);
  const caption = formatAliExpressTelegramCaption(offer);
  assert.match(caption, /NX-999/);
  assert.match(caption, /<code>AHORRA10<\/code>/);
  assert.match(caption, /PRECIO OFERTA/);
  assert.ok(caption.length <= 1024);
});

const inconsistentDiscountProduct = {
  product_id: 123456,
  product_title: 'Auriculares inalámbricos',
  product_main_image_url: 'https://images.example/product.jpg',
  promotion_link: 'https://s.click.aliexpress.com/e/example',
  target_original_price: '100.00',
  target_sale_price: '50.00',
  discount: '90%',
  lastest_volume: 250,
};

test('never advertises a larger discount than the given prices support', () => {
  const offer = normalizeAliExpressProduct(inconsistentDiscountProduct, 'Tecnología', ['auriculares']);
  assert.equal(offer.discount, 50);
});

test('does not select a below-threshold offer based on an exaggerated percentage', () => {
  const offer = normalizeAliExpressProduct({ ...inconsistentDiscountProduct, target_sale_price: '80.00' }, 'Tecnología', ['auriculares']);
  assert.equal(offer, null);
});

test('signs AliExpress API parameters in canonical order', () => {
  const signature = createAliExpressSignature({
    app_key: '535312',
    method: 'aliexpress.affiliate.product.query',
    sign_method: 'sha256',
    timestamp: '20260811120000',
    v: '2.0',
  }, 'app-secret-for-test');

  assert.equal(signature, '38C9C295F38B6F7A989F17B0F20E5F36E10F883CC6A3E101A5775BB1B7742812');
});

test('keeps only discounted AliExpress products with an affiliate link', () => {
  const offer = normalizeAliExpressProduct({
    product_id: 123456,
    product_title: 'Auriculares inalámbricos con cancelación de ruido',
    product_main_image_url: 'https://ae-pic.example/product.jpg',
    promotion_link: 'https://s.click.aliexpress.com/e/example',
    target_sale_price: '24.99',
    target_original_price: '59.99',
    discount: '58%',
    lastest_volume: 250,
    commission_rate: '8.5%',
    first_level_category_name: 'Electrónica',
    promo_code: 'ESOFERTA10',
  }, 'Tecnología', ['auriculares']);

  assert.equal(offer.id, '123456');
  assert.equal(offer.price, 24.99);
  assert.equal(offer.discount, 58);
  assert.equal(offer.siteCategory, 'Tecnología');
  assert.equal(offer.coupon, 'ESOFERTA10');
  assert.match(formatAliExpressCaption(offer), /24,99\s?€/);
  assert.match(formatAliExpressCaption(offer), /58%/);
  assert.match(formatAliExpressCaption(offer), /Ahorras/);
  assert.match(formatAliExpressCaption(offer), /CHOLLO EN ALIEXPRESS/);
  assert.match(formatAliExpressTelegramCaption(offer), /#AliExpress/);
  assert.match(formatAliExpressTelegramCaption(offer), /<s>59,99 €<\/s>/);
  assert.match(formatAliExpressTelegramCaption(offer), /PRECIO OFERTA/);
  assert.match(formatAliExpressTelegramCaption(offer), /ESOFERTA10/);
  assert.match(formatAliExpressTelegramCaption(offer), /250\+ pedidos recientes/);
  const buttons = offerReplyMarkup(offer).inline_keyboard.flat();
  assert.equal(buttons.find((button) => button.url)?.url, 'https://s.click.aliexpress.com/e/example');
  assert.equal(buttons.find((button) => button.text === '🎟️ COPIAR CUPÓN')?.copy_text?.text, 'ESOFERTA10');
  assert.doesNotMatch(formatAliExpressTelegramCaption(offer), /Categoría/);
});

test('upgrades an AliExpress CDN thumbnail before it is sent to Telegram', () => {
  assert.equal(
    highResolutionAliExpressImage('https://ae01.alicdn.com/kf/S123/product_220x220q75.jpg'),
    'https://ae01.alicdn.com/kf/S123/product_1000x1000q75.jpg',
  );
  assert.equal(
    highResolutionAliExpressImage('https://images.example/product_220x220q75.jpg'),
    'https://images.example/product_220x220q75.jpg',
  );
});

test('rejects normal-priced products without a real discount', () => {
  assert.equal(normalizeAliExpressProduct({
    product_id: 999,
    product_title: 'Producto normal',
    product_main_image_url: 'https://ae-pic.example/product.jpg',
    promotion_link: 'https://s.click.aliexpress.com/e/example',
    target_sale_price: '29.99',
    target_original_price: '31.99',
    discount: '6%',
  }, 'Tecnología'), null);
});

test('rejects products without enough recent demand', () => {
  assert.equal(normalizeAliExpressProduct({
    product_id: 998,
    product_title: 'Producto nuevo sin pedidos',
    product_main_image_url: 'https://ae-pic.example/product.jpg',
    promotion_link: 'https://s.click.aliexpress.com/e/example',
    target_sale_price: '9.99',
    target_original_price: '29.99',
    discount: '66%',
    lastest_volume: 0,
  }, 'Tecnología'), null);
});

test('rejects a discounted product when its title does not match the searched category', () => {
  assert.equal(normalizeAliExpressProduct({
    product_id: 997,
    product_title: 'Rueda de hendido para manualidades',
    product_main_image_url: 'https://ae-pic.example/product.jpg',
    promotion_link: 'https://s.click.aliexpress.com/e/example',
    target_sale_price: '9.99',
    target_original_price: '29.99',
    discount: '66%',
    lastest_volume: 100,
  }, 'Tecnología', ['teclado', 'keyboard']), null);
});

test('rotates AliExpress searches between executions', () => {
  assert.notEqual(topicsForAliExpressRun(0, 2)[0].keywords, topicsForAliExpressRun(2, 2)[0].keywords);
});
