import assert from 'node:assert/strict';
import test from 'node:test';
import {
  couponForPrice,
  couponOffersFromText,
  couponCodesFromText,
  COMMUNITY_SOURCES,
  communityMatchForTitle,
  discoverCommunitySignals,
  fetchRecentWordPressPosts,
  nextCommunitySignalState,
  parseWordPressSignals,
  parseRssSignals,
  parseTelegramPublicSignals,
  searchTermsForSignal,
} from '../scripts/community-signals.mjs';

test('prioritizes NoLoDejesEscapar while retaining Chollometro and MiChollo as discovery sources', () => {
  assert.deepEqual(COMMUNITY_SOURCES.slice(0, 2).map((source) => source.id), ['chollometro-subiendo', 'michollo']);
  assert.ok(COMMUNITY_SOURCES[0].weight > COMMUNITY_SOURCES[1].weight);
  const nolo = COMMUNITY_SOURCES.find((source) => source.id === 'nolodejesescapar');
  assert.equal(nolo.kind, 'wordpress');
  assert.equal(nolo.limit, 500);
  assert.ok(nolo.weight > COMMUNITY_SOURCES[0].weight);
});

test('paginates recent NoLo WordPress offers until the seven-day boundary', async () => {
  const now = Date.parse('2026-10-07T12:00:00Z');
  const requests = [];
  const makeBatch = (page) => Array.from({ length: 100 }, (_, index) => {
    const day = page === 1 ? -1 : page === 2 ? -3 : page === 3 ? -8 : -10;
    return {
      id: (page - 1) * 100 + index + 1,
      date_gmt: new Date(now + day * 24 * 60 * 60 * 1000).toISOString().replace(/Z$/u, ''),
      link: `https://nolodejesescapar.com/deal-${page}-${index}/`,
      title: { rendered: 'Ventilador potente de sobremesa' },
      content: { rendered: '<a href="https://www.amazon.es/dp/B012345678">Ver producto</a>' },
    };
  });
  const posts = await fetchRecentWordPressPosts({
    now,
    fetchImpl: async (url) => {
      const page = Number(new URL(String(url)).searchParams.get('page'));
      requests.push(page);
      return new Response(JSON.stringify(makeBatch(page)), { status: 200 });
    },
  });
  assert.deepEqual(requests, [1, 2, 3]);
  assert.equal(posts.length, 300);
});

test('classifies NoLoDejesEscapar Awin products and TradeTracker AliExpress links by their real merchant', () => {
  const nolo = COMMUNITY_SOURCES.find((source) => source.id === 'nolodejesescapar');
  const awin = parseWordPressSignals(nolo, [{
    link: 'https://nolodejesescapar.com/portatil-hp/',
    title: { rendered: 'Portátil HP OmniBook 3' },
    content: { rendered: '<a href="https://www.awin1.com/pclick.php?p=44745222570&amp;a=540793&amp;m=20982">Ver oferta</a>' },
    date_gmt: '2026-10-04T10:00:00',
  }]);
  const trackedAli = parseWordPressSignals(nolo, [{
    link: 'https://nolodejesescapar.com/xiaomi-redmi-note/',
    title: { rendered: 'Xiaomi Redmi Note 5G' },
    content: { rendered: '<a href="https://tc.tradetracker.net/?c=15716&amp;m=12&amp;a=256412&amp;u=https%3A%2F%2Fes.aliexpress.com%2Fitem%2F1005013214584097.html">Ver oferta</a>' },
    date_gmt: '2026-10-04T10:00:00',
  }]);
  assert.equal(awin[0]?.sourceStore, 'PcComponentes');
  assert.equal(awin[0]?.merchantUrl, 'https://www.awin1.com/pclick.php?p=44745222570&a=540793&m=20982');
  assert.equal(trackedAli[0]?.sourceStore, 'AliExpress');
  assert.equal(trackedAli[0]?.merchantUrl, 'https://es.aliexpress.com/item/1005013214584097.html');
});

test('extracts compact product terms without copying promotional wording', () => {
  assert.deepEqual(searchTermsForSignal('Ofertón Amazon! Cargador USB-C de 40W con 4 puertos a 6,83€'), ['cargador', 'usb', '40w', 'puertos']);
});

test('keeps explicitly labelled AliExpress coupon codes without copying surrounding promotion text', () => {
  assert.equal(
    couponCodesFromText('Precio: 125,77€ · Cupones: ESNS10 KODIES10 DSES10 🇪🇸 Envío desde España'),
    'ESNS10 / KODIES10 / DSES10',
  );
  assert.equal(couponCodesFromText('Hay cupones disponibles, consulta condiciones'), '');
  assert.equal(couponCodesFromText('🍀 Cupón: ESFS06 🔗 Enlace: https://example.com'), 'ESFS06');
  assert.equal(couponCodesFromText('🎟 Cupón IFPIHKNC PAGA CON PAYPAL LATER'), 'IFPIHKNC');
  assert.equal(couponCodesFromText('Código promocional AHORRA10'), 'AHORRA10');
  assert.equal(couponCodesFromText('Precio 30€ · modelo QK101'), '');
});

test('does not turn coupon campaign headings into fake codes', () => {
  const campaign = 'NUEVOS CUPONES DE SEPTIEMBRE A PRECIACOS PARA NINTENDO SWITCH 2. Listado de cupones: FSES02 — 2,00 € dto +18,00 €; FSES06 — 6,00 € dto +45,00 €; FSES12 — 12,00 € dto +89,00 €';
  assert.equal(couponCodesFromText(campaign), '');
  assert.deepEqual(couponOffersFromText(campaign), [
    { code: 'FSES02', discount: 2, minimumSpend: 18 },
    { code: 'FSES06', discount: 6, minimumSpend: 45 },
    { code: 'FSES12', discount: 12, minimumSpend: 89 },
  ]);
});

test('selects the strongest eligible coupon from the current basket subtotal only', () => {
  const campaign = 'FSES02 — 2 € descuento en compras mínimas de €18 FSES06: €6 descuento en compras mínimas de €45 FSES12 - 12€ dto +89€';
  assert.deepEqual(couponForPrice(campaign, 45), { code: 'FSES06', discount: 6, minimumSpend: 45 });
  assert.deepEqual(couponForPrice(campaign, 44.99, 95), { code: 'FSES02', discount: 2, minimumSpend: 18 });
  assert.deepEqual(couponForPrice(campaign, 17.99, 17.99), null);
});

test('parses public RSS entries as discovery signals', () => {
  const source = COMMUNITY_SOURCES.find((entry) => entry.id === 'nolodejesescapar');
  const signals = parseRssSignals(source, `<?xml version="1.0"?><rss><channel><item><title><![CDATA[Rebaja! Auriculares Bluetooth de 40h a 19,99€]]></title><link>https://source.example/auriculares</link><pubDate>Tue, 11 Aug 2026 09:20:05 +0000</pubDate></item></channel></rss>`);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].source, 'nolodejesescapar');
  assert.equal(signals[0].sourceStore, 'Otra');
  assert.equal(signals[0].category, 'Tecnología');
  assert.deepEqual(signals[0].terms, ['auriculares', 'bluetooth', '40h']);
});

test('parses the expanded NoLoDejesEscapar WordPress feed and extracts merchant links and coupon facts', () => {
  const source = COMMUNITY_SOURCES.find((entry) => entry.id === 'nolodejesescapar');
  const signals = parseWordPressSignals(source, [{
    id: 901,
    date_gmt: '2026-10-03T10:00:00',
    link: 'https://nolodejesescapar.com/aspirador-robot-xiaomi/',
    title: { rendered: 'Aspirador robot Xiaomi S40 Pro por 169,99 €' },
    excerpt: { rendered: 'Un precio interesante para el modelo con fregado.' },
    content: { rendered: '<p>Cupón: XIAOMI10</p><a href="https://s.click.aliexpress.com/e/_Example">Ver oferta en AliExpress</a>' },
    _embedded: { 'wp:featuredmedia': [{ source_url: 'https://nolodejesescapar.com/media.jpg' }] },
  }]);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].sourceStore, 'AliExpress');
  assert.equal(signals[0].merchantUrl, 'https://s.click.aliexpress.com/e/_Example');
  assert.equal(signals[0].coupon, 'XIAOMI10');
  assert.equal(signals[0].sourceImageUrl, 'https://nolodejesescapar.com/media.jpg');
  assert.equal(signals[0].price, 169.99);
});

test('keeps NoLoDejesEscapar leads retryable for a week but excludes older stale posts', async () => {
  const now = Date.parse('2026-10-05T12:00:00.000Z');
  const makePost = (date) => [{
    link: 'https://nolodejesescapar.com/robot-aspirador/',
    title: { rendered: 'Rebaja robot aspirador inteligente' },
    content: { rendered: '<a href="https://es.aliexpress.com/item/1005013214584097.html">Ver oferta</a>' },
    date_gmt: date,
  }];
  const fetchImpl = async (url) => String(url).includes('nolodejesescapar.com')
    ? new Response(JSON.stringify(makePost('2026-09-30T12:00:00')), { status: 200 })
    : new Response('', { status: 200 });
  const recent = await discoverCommunitySignals({
    now,
    state: { seen: [], micholloLastCheckedAt: new Date(now).toISOString() },
    includeTelegramQueue: false,
    fetchImpl,
  });
  assert.ok(recent.signals.some((signal) => signal.source === 'nolodejesescapar'));

  const stale = await discoverCommunitySignals({
    now,
    state: { seen: [], micholloLastCheckedAt: new Date(now).toISOString() },
    includeTelegramQueue: false,
    fetchImpl: async (url) => String(url).includes('nolodejesescapar.com')
      ? new Response(JSON.stringify(makePost('2026-09-20T12:00:00')), { status: 200 })
      : new Response('', { status: 200 }),
  });
  assert.equal(stale.signals.some((signal) => signal.source === 'nolodejesescapar'), false);
});

test('uses only popular, rising Chollometro deals and keeps their factual store price', () => {
  const source = COMMUNITY_SOURCES.find((entry) => entry.id === 'chollometro-subiendo');
  const signals = parseRssSignals(source, `<?xml version="1.0"?><rss><channel>
    <item><pepper:merchant name="Amazon" price="19,99€"/><title>90° - Auriculares Bluetooth Amazon</title><link>https://source.example/amazon</link></item>
    <item><pepper:merchant name="AliExpress" price="12,99€"/><title>238° - Auriculares Bluetooth con cancelación de ruido</title><link>https://source.example/aliexpress</link></item>
    <item><pepper:merchant name="Miravia" price="29,95€"/><title>180° - Freidora de aire Xiaomi 6 litros</title><link>https://source.example/miravia</link></item>
  </channel></rss>`);

  assert.equal(signals.length, 2);
  assert.equal(signals[0].source, 'chollometro-subiendo');
  assert.equal(signals[0].merchant, 'AliExpress');
  assert.equal(signals[0].sourceStore, 'AliExpress');
  assert.equal(signals[0].sourceUrl, 'https://source.example/aliexpress');
  assert.equal(signals[0].title, 'Auriculares Bluetooth con cancelación de ruido');
  assert.equal(signals[0].price, 12.99);
  assert.equal(signals[0].heat, 238);
  assert.equal(signals[1].sourceStore, 'Miravia');
});

test('extracts AliExpress and Miravia links from a public Telegram channel without copying its image', () => {
  const source = { id: 'telegram-ofertas', kind: 'telegram-public', username: 'ofertas_publicas', url: 'https://t.me/s/ofertas_publicas', weight: 20 };
  const html = `<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="ofertas_publicas/321">
    <div class="tgme_widget_message_text">Robot aspirador Xiaomi S40 Pro con fregado y base</div>
    <a href="https://s.click.aliexpress.com/e/_Example">Ver oferta</a>
    <time datetime="2026-08-15T08:00:00+00:00"></time>
    <a class="tgme_widget_message_photo_wrap" style="background-image:url('https://cdn.example/copied-channel-image.jpg')"></a>
  </div></div>`;
  const signals = parseTelegramPublicSignals(source, html);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].sourceStore, 'AliExpress');
  assert.equal(signals[0].merchantUrl, 'https://s.click.aliexpress.com/e/_Example');
  assert.equal(signals[0].sourceUrl, 'https://t.me/ofertas_publicas/321');
  assert.equal('image' in signals[0], false);
});

test('registers every Telegram channel approved by the owner', () => {
  const usernames = COMMUNITY_SOURCES
    .filter((source) => source.kind === 'telegram-public')
    .map((source) => source.username.toLowerCase());
  assert.deepEqual(usernames, [
    'lacestadelacompra',
    'brickclones',
    'gangashogar',
    'tecnofertastop',
    'chollosdiario',
    'ofertos',
    'ofertassupermercadoses',
    'una_ganga',
    'tiesometro',
    'erroresde_precio',
    'paramanitas',
  ]);
});

test('accepts an Awin tidd.ly link as Miravia only when the Telegram post identifies the store', () => {
  const source = { id: 'telegram-mixed', kind: 'telegram-public', username: 'mixed', url: 'https://t.me/s/mixed', weight: 20 };
  const miravia = `<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="mixed/8">
    <div class="tgme_widget_message_text">Freidora Xiaomi de 6,5 L #Miravia con cupón especial</div>
    <a href="https://tidd.ly/3QCoL8S">Ver oferta</a>
  </div></div>`;
  const unknownMerchant = miravia.replace('#Miravia', '#Oferta');
  assert.equal(parseTelegramPublicSignals(source, miravia)[0]?.sourceStore, 'Miravia');
  assert.equal(parseTelegramPublicSignals(source, unknownMerchant).length, 0);
});

test('accepts a configured chz.to AliExpress shortener but leaves it for official resolution', () => {
  const source = { id: 'telegram-tiesometro', kind: 'telegram-public', username: 'tiesometro', url: 'https://t.me/s/tiesometro', merchant: 'AliExpress', weight: 22 };
  const html = `<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="tiesometro/123">
    <div class="tgme_widget_message_text">Taladro percutor inalámbrico con dos baterías</div>
    <a href="https://chz.to/8y1al">Ver producto</a>
  </div></div>`;
  const signal = parseTelegramPublicSignals(source, html)[0];
  assert.equal(signal.sourceStore, 'AliExpress');
  assert.equal(signal.merchantUrl, 'https://chz.to/8y1al');
});

test('detects an Amazon product in an individual Telegram message', () => {
  const page = `<div class="tgme_widget_message_wrap"><div class="tgme_widget_message" data-post="chollosdiario/42">
    <div class="tgme_widget_message_text">Robot aspirador con base automática y navegación láser #Amazon</div>
    <a href="https://www.amazon.es/dp/B0TESTASIN1">Ver producto</a>
    <time datetime="2026-08-15T11:30:00+00:00"></time>
  </div></div>`;
  const source = { id: 'telegram-chollosdiario', kind: 'telegram-public', username: 'chollosdiario', url: 'https://t.me/s/chollosdiario', weight: 16 };
  const signals = parseTelegramPublicSignals(source, page);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].sourceStore, 'Amazon');
  assert.equal(signals[0].merchantUrl, 'https://www.amazon.es/dp/B0TESTASIN1');
});

test('keeps factual prices from a queued Telegram offer without inventing a previous price', () => {
  const source = COMMUNITY_SOURCES.find((entry) => entry.id === 'telegram-una-ganga');
  const html = `<div class="tgme_widget_message_wrap" data-post="una_ganga/90934">
    <div class="tgme_widget_message_text">Máquina cortadora láser Precio: 221,69€ <a href="https://s.click.aliexpress.com/e/_c3IR4A8n">Enlace</a></div>
    <time datetime="2026-08-16T01:02:55+00:00"></time>
  </div>`;
  const [signal] = parseTelegramPublicSignals(source, html);
  assert.equal(signal.price, 221.69);
  assert.equal(signal.previousPrice, 0);
});

test('keeps a Telegram price labelled Ahora so an AliExpress coupon is not applied twice', () => {
  const source = { id: 'telegram-test', kind: 'telegram-public', username: 'testchannel', url: 'https://t.me/s/testchannel', merchant: 'AliExpress', weight: 25 };
  const html = `<div class="tgme_widget_message_wrap" data-post="testchannel/10">
    <div class="tgme_widget_message_text">Consola PS5 Slim Chasis E Antes: 838,07€ Ahora: 549,00€ (-34%) Cupón: FSES60 <a href="https://s.click.aliexpress.com/e/_test">Ver oferta</a></div>
    <time datetime="2026-09-13T22:04:24+00:00"></time>
  </div>`;
  const [signal] = parseTelegramPublicSignals(source, html, 1);
  assert.equal(signal.price, 549);
  assert.equal(signal.previousPrice, 838.07);
  assert.equal(signal.coupon, 'FSES60');
});

test('skips Amazon community signals until an official attributed lookup is available', async () => {
  const now = Date.parse('2026-08-11T12:00:00.000Z');
  const response = `<?xml version="1.0"?><rss><channel><item><title>Oferta Amazon! Cafetera 900W a 29€</title><link>https://source.example/cafetera</link><pubDate>Tue, 11 Aug 2026 11:20:05 +0000</pubDate></item></channel></rss>`;
  const discovery = await discoverCommunitySignals({
    now,
    state: { micholloLastCheckedAt: new Date(now).toISOString() },
    includeTelegramQueue: false,
    fetchImpl: async () => new Response(response, { status: 200 }),
  });
  assert.equal(discovery.signals.length, 0);
});

test('keeps discovery state bounded and records newly processed signals', () => {
  const state = nextCommunitySignalState({ seen: [] }, {
    checkedAt: '2026-08-11T12:00:00.000Z',
    signals: [{ id: 'chollometro:https://source.example/item' }],
    sourceHealth: [{ source: 'michollo', status: 'ok' }],
  });
  assert.equal(state.seen.length, 1);
  assert.equal(state.micholloLastCheckedAt, '2026-08-11T12:00:00.000Z');
});

test('keeps unconsumed discovery signals retryable and only retires confirmed signals', () => {
  const now = Date.now();
  const first = { id: 'nolodejesescapar:deal-1' };
  const second = { id: 'nolodejesescapar:deal-2' };
  const retryAt = new Date(now + 60 * 60 * 1000).toISOString();
  const state = nextCommunitySignalState({ seen: [] }, {
    checkedAt: new Date(now).toISOString(),
    signals: [first, second],
    consumedSignalIds: [first.id],
    retrySignals: [second],
    retryAt,
  });

  assert.deepEqual(state.seen.map((entry) => entry.id), [first.id]);
  assert.equal(state.retryAfter[second.id], retryAt);
});

test('matches a catalogue product only when a priority signal shares concrete terms', () => {
  const signals = [{
    id: 'michollo:robot',
    source: 'michollo',
    sourceUrl: 'https://michollo.com/chollo-robot-123/',
    terms: ['xiaomi', 'robot', 'aspirador', 's20'],
    sourceWeight: 30,
  }];
  assert.equal(communityMatchForTitle('Robot aspirador Xiaomi S20 con base', signals)?.source, 'michollo');
  assert.equal(communityMatchForTitle('Auriculares Bluetooth deportivos', signals), null);
});

test('recovers an unlabeled reference price from a NoLo product table', () => {
  const source = COMMUNITY_SOURCES.find((entry) => entry.id === 'nolodejesescapar');
  const [signal] = parseWordPressSignals(source, [{
    link: 'https://nolodejesescapar.com/monitor-msi/',
    date_gmt: '2026-10-09T07:51:28',
    title: { rendered: 'Monitor MSI PRO MP251W a 87,99€' },
    excerpt: { rendered: '' },
    content: { rendered: '<a href="https://www.awin1.com/pclick.php?p=1&a=2&m=20982">Ver oferta</a><span>87,99&euro;</span><del>120,00&euro;</del>' },
  }], 10);
  assert.equal(signal.price, 87.99);
  assert.equal(signal.previousPrice, 120);
});
