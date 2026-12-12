import test from 'node:test';
import assert from 'node:assert/strict';
import { offerReplyMarkup } from '../scripts/offer-presentation.mjs';

test('Telegram copies each alternative separately, excluding duplicates and cashback', () => {
  const rows = offerReplyMarkup({ coupon: 'ESBF68 / AEES68 / ESBF68 / cashback 10€' }).inline_keyboard;
  assert.deepEqual(rows.flat().map(b => b.copy_text.text), ['ESBF68','AEES68']);
  assert.match(rows.flat()[1].text, /AEES68/);
  assert.equal(offerReplyMarkup({coupon:'Recoge el cupón en la ficha'}), undefined);
});
