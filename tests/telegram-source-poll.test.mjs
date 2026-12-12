import assert from 'node:assert/strict';
import test from 'node:test';

import {
  channelUsername,
  cleanSourceProductText,
  compareCheckpoint,
  isPromotionalSourcePost,
  latestPublicMessageId,
  latestNoloPostId,
  noloHasInitialOrNewPost,
  noloHasPublishableBacklog,
  parseTelegramPublicMessages,
  publisherDispatchDecision,
  recentNoloPosts,
  retainSourceQueueItems,
  retryableQueueCount,
} from '../scripts/check-telegram-source-changes.mjs';
import { prioritizeAliExpressSignals } from '../scripts/source-queue-priority.mjs';

test('a busy AliExpress queue reserves slots for fresh links without dropping the backlog', () => {
  const items = Array.from({length: 10}, (_, i) => ({
    id: String(i), queueItemId: String(i), sourceStore: 'AliExpress',
    publishedAt: new Date(Date.UTC(2026, 11, 12, i)).toISOString(),
  }));
  const ordered = prioritizeAliExpressSignals(items, ['4'], true).map(x => x.id);
  assert.deepEqual(ordered.slice(0, 5), ['4','0','9','1','8']);
  assert.equal(new Set(ordered).size, 10);
  assert.deepEqual(prioritizeAliExpressSignals(items, [], false).slice(0,2).map(x=>x.id), ['0','1']);
});
import {
  isSourceItemReady,
  nextSourceRetryAt,
  sourceRetryDelayMs,
  hasNewSourceDiagnostic,
} from '../scripts/source-retry-policy.mjs';

test('counts each real product diagnostic once instead of burning attempts on stale results', () => {
  const checkedAt = '2026-10-11T10:00:00Z';
  assert.equal(hasNewSourceDiagnostic({}, { checkedAt }), true);
  assert.equal(hasNewSourceDiagnostic({ lastCountedDiagnosticAt: checkedAt }, { checkedAt }), false);
  assert.equal(hasNewSourceDiagnostic({ lastCountedDiagnosticAt: checkedAt }, { checkedAt: '2026-10-11T10:20:00Z' }), true);
  assert.equal(hasNewSourceDiagnostic({}, {}), false);
});

test('retains pending offers even when the completed queue reaches its cap', () => {
  const items = [
    { id: 'pending-old', status: 'pending', createdAt: '2026-10-01T00:00:00Z' },
    { id: 'done-old', status: 'rejected', createdAt: '2026-10-02T00:00:00Z' },
    { id: 'done-new', status: 'published', createdAt: '2026-10-03T00:00:00Z' },
  ];
  assert.deepEqual(retainSourceQueueItems(items, 1).map((item) => item.id), ['pending-old', 'done-new']);
});

test('drains older AliExpress links and keeps a slot for NoLo discovery', () => {
  const signals = [
    { id: 'new', sourceStore: 'AliExpress', queueItemId: 'new', publishedAt: '2026-10-18T10:00:00Z' },
    { id: 'other', sourceStore: 'AliExpress', source: 'other', publishedAt: '2026-10-18T11:00:00Z' },
    { id: 'nolo', sourceStore: 'AliExpress', source: 'nolodejesescapar', publishedAt: '2026-10-18T09:00:00Z' },
    { id: 'old', sourceStore: 'AliExpress', queueItemId: 'old', publishedAt: '2026-10-17T10:00:00Z' },
  ];
  assert.deepEqual(prioritizeAliExpressSignals(signals).map((signal) => signal.id), ['old', 'new', 'nolo', 'other']);
});

test('spaces failed source checks and only wakes work whose retry time has arrived', () => {
  const now = new Date('2026-09-13T16:00:00Z');
  assert.equal(sourceRetryDelayMs(1), 20 * 60 * 1000);
  assert.equal(sourceRetryDelayMs(2), 40 * 60 * 1000);
  assert.equal(sourceRetryDelayMs(5), 4 * 60 * 60 * 1000);
  assert.equal(nextSourceRetryAt(2, now), '2026-09-13T16:40:00.000Z');
  assert.equal(isSourceItemReady({ status: 'pending' }, now), true);
  assert.equal(isSourceItemReady({ status: 'pending', nextAttemptAt: '2026-09-13T15:59:00Z' }, now), true);
  assert.equal(isSourceItemReady({ status: 'pending', nextAttemptAt: '2026-09-13T16:40:00Z' }, now), false);
  assert.equal(isSourceItemReady({ status: 'rejected' }, now), false);
});

test('an explicit publication request is checked before the historical backlog', () => {
  const signals = [
    { id: 'old', queueItemId: 'old', sourceStore: 'AliExpress', publishedAt: '2026-10-30T10:00:00Z' },
    { id: 'requested', queueItemId: 'requested', sourceStore: 'AliExpress', publishedAt: '2026-11-01T11:00:00Z' },
  ];
  assert.deepEqual(prioritizeAliExpressSignals(signals, ['requested']).map((signal) => signal.id), ['requested', 'old']);
});

test('dispatches pending source offers immediately, including outside old editorial slots', () => {
  const overnight = publisherDispatchDecision({
    pendingCount: 4,
    now: new Date('2026-08-30T00:50:00+02:00'),
  });
  assert.equal(overnight.dispatch, true);
  assert.equal(overnight.reason, 'new-or-pending-source-offer');

  const firstSundaySlot = publisherDispatchDecision({
    pendingCount: 4,
    now: new Date('2026-08-30T10:00:00+02:00'),
  });
  assert.equal(firstSundaySlot.dispatch, true);
  assert.equal(firstSundaySlot.reason, 'new-or-pending-source-offer');
});

test('does not wake the publisher when there is no queued work', () => {
  const decision = publisherDispatchDecision({
    now: new Date('2026-08-31T10:30:00+02:00'),
  });
  assert.equal(decision.dispatch, false);
  assert.equal(decision.reason, 'empty-queue');
});

test('normalizes public Telegram channel URLs', () => {
  assert.equal(channelUsername('https://t.me/Ofertos'), 'Ofertos');
  assert.equal(channelUsername('https://t.me/s/una_ganga'), 'una_ganga');
  assert.equal(channelUsername('https://example.com/no'), null);
});

test('finds the newest visible message and ignores older or pinned posts', () => {
  const html = `
    <div data-post="Ofertos/91"></div>
    <div data-post='Ofertos/105'></div>
    <div data-post="Ofertos/99"></div>
    <div data-post="another/999"></div>`;
  assert.equal(latestPublicMessageId(html, 'Ofertos'), 105);
});

test('initializes a channel without publishing its existing backlog', () => {
  assert.deepEqual(compareCheckpoint(undefined, 105), { changed: false, nextId: 105 });
  assert.deepEqual(compareCheckpoint(105, 106), { changed: true, nextId: 106 });
  assert.deepEqual(compareCheckpoint(106, 105), { changed: false, nextId: 106 });
});

test('reads the latest public NoLoDejesEscapar WordPress post for automatic change detection', async () => {
  let requested = '';
  const id = await latestNoloPostId({
    fetchImpl: async (url) => {
      requested = String(url);
      return new Response(JSON.stringify([{ id: 901 }]), { status: 200 });
    },
  });
  assert.equal(id, 901);
  assert.match(requested, /nolodejesescapar\.com\/wp-json\/wp\/v2\/posts\?per_page=1/u);
  assert.equal(noloHasInitialOrNewPost(Number.NaN, id), true);
  assert.equal(noloHasInitialOrNewPost(id, id), false);
  assert.equal(noloHasInitialOrNewPost(id, id + 1), true);
});

test('scans the recent NoLoDejesEscapar feed and wakes the publisher for eligible unprocessed offers', async () => {
  let requested = '';
  const posts = [{
    id: 902,
    date_gmt: '2026-10-05T10:00:00',
    link: 'https://nolodejesescapar.com/camara-insta360-x3/',
    title: { rendered: 'Cámara Insta360 X3 en AliExpress a 200 €' },
    excerpt: { rendered: 'Oferta con enlace de compra.' },
    content: { rendered: '<a href="https://s.click.aliexpress.com/e/_camera">Ver en AliExpress</a>' },
  }];
  const loaded = await recentNoloPosts({
    fetchImpl: async (url) => {
      requested = String(url);
      return new Response(JSON.stringify(posts), { status: 200 });
    },
  });
  assert.equal(loaded.length, 1);
  assert.match(requested, /per_page=100/u);
  const options = { posts, now: new Date('2026-10-05T10:30:00Z'), offers: [] };
  assert.equal(noloHasPublishableBacklog(options), true);
  assert.equal(noloHasPublishableBacklog({
    ...options,
    communityState: { seen: [{ id: 'nolodejesescapar:https://nolodejesescapar.com/camara-insta360-x3/', seenAt: '2026-10-05T10:05:00.000Z' }] },
  }), true);
  assert.equal(noloHasPublishableBacklog({
    ...options,
    publications: [{ communitySignalId: 'nolodejesescapar:https://nolodejesescapar.com/camara-insta360-x3/' }],
  }), false);
  assert.equal(noloHasPublishableBacklog({
    ...options,
    communityState: { retryAfter: { 'nolodejesescapar:https://nolodejesescapar.com/camara-insta360-x3/': '2026-10-05T11:00:00.000Z' } },
  }), false);
  assert.equal(noloHasPublishableBacklog({
    ...options,
    posts: [{ ...posts[0], date_gmt: '2026-09-30T10:00:00' }],
  }), true, 'a temporarily unavailable retailer API must not lose a still-current source lead');
  assert.equal(noloHasPublishableBacklog({
    ...options,
    posts: [{ ...posts[0], date_gmt: '2026-09-20T10:00:00' }],
  }), false, 'very old source posts should not be revived as current deals');
});

test('wakes the publisher when a repaired AliExpress resolver can retry old failures', () => {
  const now = new Date('2026-08-30T10:00:00+02:00');
  assert.equal(retryableQueueCount([
    { store: 'AliExpress', status: 'rejected', retryPolicyVersion: 'short-link-curl-fallback-v6', publishedAt: '2026-08-30T08:00:00Z' },
    { store: 'AliExpress', status: 'rejected', retryPolicyVersion: 'public-http-snapshot-v7', publishedAt: '2026-08-30T08:01:00Z' },
    { store: 'AliExpress', status: 'rejected', retryPolicyVersion: 'source-corroboration-v8', publishedAt: '2026-08-30T08:02:00Z' },
    { store: 'AliExpress', status: 'rejected', retryPolicyVersion: 'patient-reader-v9', publishedAt: '2026-08-30T08:03:00Z' },
    { store: 'AliExpress', status: 'rejected', retryPolicyVersion: 'source-photo-corroboration-v10', publishedAt: '2026-08-30T08:04:00Z' },
    { store: 'AliExpress', status: 'rejected', retryPolicyVersion: 'exact-id-query-and-diagnostics-v14-resilient-retry', publishedAt: '2026-08-30T08:05:00Z' },
    { store: 'AliExpress', status: 'rejected', retryPolicyVersion: 'old', publishedAt: '2026-08-20T08:00:00Z' },
    { store: 'Amazon', status: 'rejected', retryPolicyVersion: 'old', publishedAt: '2026-08-30T08:06:00Z' },
  ], now), 6);
});

test('extracts every supported product link as an individual queue candidate', () => {
  const html = `
    <div class="tgme_widget_message_wrap"><div data-post="Ofertos/106">
      <a class="tgme_widget_message_photo_wrap" style="background-image:url('https://cdn4.telesco.pe/file/robot.jpg')"></a>
      <div class="tgme_widget_message_text">Robot aspirador Xiaomi en AliExpress</div>
      <a href="https://s.click.aliexpress.com/e/_abc">Comprar</a>
      <time datetime="2026-08-16T08:00:00Z"></time>
    </div></div>
    <div class="tgme_widget_message_wrap"><div data-post="Ofertos/107">
      <div class="tgme_widget_message_text">Fire TV Stick en Amazon</div>
      <a href="https://www.amazon.es/dp/B012345678">Ver oferta</a>
      <time datetime="2026-08-16T08:01:00Z"></time>
    </div></div>`;
  const messages = parseTelegramPublicMessages({ store: '' }, html);
  assert.deepEqual(messages.map((message) => message.messageId), [106, 107]);
  assert.deepEqual(messages.map((message) => message.links[0].store), ['AliExpress', 'Amazon']);
  assert.equal(messages[0].text, 'Robot aspirador Xiaomi en AliExpress');
  assert.equal(messages[0].sourceImageUrl, 'https://cdn4.telesco.pe/file/robot.jpg');
});

test('recognizes the official and channel-specific shorteners used by the configured sources', () => {
  const html = `
    <div class="tgme_widget_message_wrap"><div data-post="una_ganga/201">
      <div class="tgme_widget_message_text">Oferta Amazon con descuento</div>
      <a href="https://link.amazon/ABC">Comprar</a>
    </div></div>
    <div class="tgme_widget_message_wrap"><div data-post="tiesometro/202">
      <div class="tgme_widget_message_text">Taladro en AliExpress</div>
      <a href="https://www.cholloschina.com/oferta/taladro">Comprar</a>
    </div></div>`;
  const amazon = parseTelegramPublicMessages({ store: '' }, html)[0];
  const aliExpress = parseTelegramPublicMessages({ store: 'AliExpress' }, html)[1];
  assert.equal(amazon.links[0].store, 'Amazon');
  assert.equal(aliExpress.links[0].store, 'AliExpress');
});

test('ignores linked channel images and repeated campaign buttons', () => {
  const source = { id: 'telegram-tiesometro', url: 'https://t.me/tiesometro', store: 'AliExpress' };
  const posts = [301, 302, 303].map((id) => `<div class="tgme_widget_message_wrap"><div data-post="tiesometro/${id}"></div>
    <div class="tgme_widget_message_text">Oferta AliExpress ${id}</div>
    <a href="https://www.cholloschina.com/uploads/product-${id}.jpg">foto</a>
    <a href="https://chz.to/product-${id}">producto</a>
    <a href="https://s.click.aliexpress.com/e/_campaign">cupones</a></div>`).join('');
  const messages = parseTelegramPublicMessages(source, posts);
  assert.deepEqual(messages.map((message) => message.links.map((link) => link.url)), [
    ['https://chz.to/product-301'],
    ['https://chz.to/product-302'],
    ['https://chz.to/product-303'],
  ]);
});

test('blocks Ofertos channel-list promotions but keeps real product offers', () => {
  const source = { id: 'telegram-ofertos', url: 'https://t.me/Ofertos', productOnly: true, priority: true };
  assert.equal(isPromotionalSourcePost(source, '🔥 NUESTROS CANALES 🔥 Síguenos en nuestros canales. La Casa del Chollo 3X2 Promociones Ofertas Comida Chollos Hogar'), true);
  assert.equal(isPromotionalSourcePost(source, '🔥 Auriculares Sony #Amazon 🔥 Precio: 59,99€'), false);
  assert.equal(
    cleanSourceProductText(source, '🔥 Auriculares Sony #Amazon 🔥 Precio: 59,99€ 📉 Evolución de Precio Te aviso cuando baje el precio de tú producto favorito @Rastreadictos_bot'),
    '🔥 Auriculares Sony #Amazon 🔥 Precio: 59,99€',
  );
});

test('marks an Ofertos self-promotion as blocked while retaining its checkpoint message', () => {
  const source = { id: 'telegram-ofertos', productOnly: true };
  const html = `<div class="tgme_widget_message_wrap"><div data-post="Ofertos/500">
    <div class="tgme_widget_message_text">🔥 NUESTROS CANALES 🔥 Síguenos en nuestros canales</div>
    <a href="https://t.me/otra_canal">Abrir</a></div></div>`;
  const [message] = parseTelegramPublicMessages(source, html);
  assert.equal(message.messageId, 500);
  assert.equal(message.blocked, true);
  assert.deepEqual(message.links, []);
});
