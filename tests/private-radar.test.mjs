import test from 'node:test';
import assert from 'node:assert/strict';
import { formatRadar, privateRadar } from '../scripts/private-radar.mjs';
import { dashboardKeyboard } from '../scripts/telegram-admin-dashboard.mjs';

test('solo un usuario autorizado en privado puede leer o actualizar el radar', () => {
  const chat = {type:'private', id:72};
  assert.ok(privateRadar(chat,72,true));
  assert.ok(!privateRadar(chat,72,false));
  assert.ok(!privateRadar(chat,73,true));
  assert.ok(!privateRadar({...chat,type:'group'},72,true));
  assert.equal(dashboardKeyboard({},'radar').inline_keyboard[0][1].callback_data,'dashboard:radar');
});

test('no contabiliza recuperaciones de AliExpress como envíos nuevos', () => {
  const text = formatRadar({ states:{AliExpress:{lastResult:{qualified:3,published:1,recovered:2}}} });
  assert.match(text,/AliExpress: 3 → 1/);
  assert.match(text,/Recuperadas sin reenviar: 2/);
});

test('radar: día de Madrid, límites, privacidad y motivos sin mezclar', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  const updatedAt = '2026-12-11T23:10:00Z';
  const offers = [updatedAt,'2026-12-11T22:59:00Z'].map(t => ({store:'Amazon',date:Date.parse(t)/1000}));
  const items = ['Sin ahorro suficiente o fuera de la selección editorial','Enlace afiliado no válido','Descuento insuficiente','precio, imagen y enlace afiliado'].map(reason=>({updatedAt,status:'rejected',reason}));
  const text = formatRadar({ now, offers, items, states:{ Amazon:{lastRunAt:updatedAt, lastError:'rate limit exceeded PRIVATE',lastResult:{qualified:0,published:0}} } });
  assert.match(text,/Amazon: 1/);
  assert.match(text,/00:10/);
  assert.match(text,/límite de consultas/);
  assert.match(text,/Afiliación: 1/);
  assert.match(text,/Ahorro insuficiente: 1/);
  assert.match(text,/Otros o sin confirmar: 2/);
  assert.doesNotMatch(text,/PRIVATE/);
  assert.match(text,/Amazon: 0 .* 0/);
  assert.match(text,/Miravia: sin datos/);
  assert.match(formatRadar({now}),/sin datos/);
});
