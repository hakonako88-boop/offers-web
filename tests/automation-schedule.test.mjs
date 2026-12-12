import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { publicationAllowance } from '../scripts/publication-policy.mjs';

test('expanded Madrid schedule paces ordinary slots and protects the night and exceptional Amazon slot', async t => {
  const { publicationWindow, amazonExtraSlot } = await import('../scripts/publication-policy.mjs');
  const old = process.env.EXPANDED_DEAL_SCHEDULE;
  t.after(() => { if (old === undefined) delete process.env.EXPANDED_DEAL_SCHEDULE; else process.env.EXPANDED_DEAL_SCHEDULE = old; });
  process.env.EXPANDED_DEAL_SCHEDULE = 'true';
  const at = time => new Date('2026-12-12T' + time + ':00+01:00');
  for (const [time,limit] of Object.entries({'00:00':0,'07:59':0,'08:00':1,'09:59':5,'12:59':12,'15:59':18,'18:59':25,'21:59':35,'23:59':40})) {
    assert.equal(publicationWindow({now:at(time)}).globalLimit,limit,time);
  }
  assert.equal(publicationWindow({now:new Date('2027-07-05T06:00:00Z')}).globalLimit,1);
  const offers = [{store:'Amazon',date:at('08:00').getTime()}];
  const policy = publicationAllowance({store:'Amazon',offers,now:at('08:12')});
  const deal = {verifiedDeal:true,priceAmount:30,basisAmount:50,discount:40};
  assert.equal(policy.allowed,false);
  assert.equal(amazonExtraSlot(policy,deal),true);
  assert.equal(amazonExtraSlot(policy,{...deal,discount:90}),false);
  for (const change of [{verifiedDeal:false},{basisAmount:0},{priceAmount:31},{discount:39},{priceAmount:5,basisAmount:10}])
    assert.equal(amazonExtraSlot(policy,{...deal,...change}),false);
  assert.equal(amazonExtraSlot(publicationAllowance({store:'Amazon',offers,now:at('08:05')}),deal),false);
  assert.equal(amazonExtraSlot({...policy,publishedToday:2},deal),false);
  process.env.EXPANDED_DEAL_SCHEDULE = 'false';
  assert.equal(publicationWindow({now:at('09:59')}).allowed,false);
  assert.equal(amazonExtraSlot(policy,deal),false);
});
import './publication-reliability.test.mjs';

const workflow = fs.readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
const sourcePollWorkflow = fs.readFileSync(new URL('../.github/workflows/telegram-source-poll.yml', import.meta.url), 'utf8');
const sourcePollScript = fs.readFileSync(new URL('../scripts/check-telegram-source-changes.mjs', import.meta.url), 'utf8');
const aliExpressSync = fs.readFileSync(new URL('../scripts/sync-aliexpress-deals.mjs', import.meta.url), 'utf8');
const miraviaSync = fs.readFileSync(new URL('../scripts/sync-miravia-deals.mjs', import.meta.url), 'utf8');
const amazonSync = fs.readFileSync(new URL('../scripts/sync-amazon-deals.mjs', import.meta.url), 'utf8');
const inboxSync = fs.readFileSync(new URL('../scripts/process-telegram-inbox.mjs', import.meta.url), 'utf8');
const buttonRepair = fs.readFileSync(new URL('../scripts/repair-telegram-offer-buttons.mjs', import.meta.url), 'utf8');
const welcomePublisher = fs.readFileSync(new URL('../scripts/publish-telegram-welcome.mjs', import.meta.url), 'utf8');
const cloudflareWorker = fs.readFileSync(new URL('../cloudflare-worker/telegram-webhook.js', import.meta.url), 'utf8');
const queueReconciler = fs.readFileSync(new URL('../scripts/reconcile-telegram-source-queue.mjs', import.meta.url), 'utf8');

test('uses a ten-minute Cloudflare clock with a staggered GitHub fallback', () => {
  assert.doesNotMatch(workflow, /^\s+schedule:/mu);
  assert.match(sourcePollWorkflow, /cron:\s*"7,37 \* \* \* \*"/u);
  assert.match(sourcePollWorkflow, /types:\s*\[source_poll\]/u);
  assert.match(sourcePollWorkflow, /telegram_sources_changed/u);
  assert.match(cloudflareWorker, /cron === '\*\/10 \* \* \* \*'/u);
  assert.match(cloudflareWorker, /githubDispatch\('source_poll'/u);
  assert.match(cloudflareWorker, /cron === '45 19,20 \* \* \*'/u);
  assert.match(cloudflareWorker, /githubDispatch\('daily_summary'/u);
  assert.doesNotMatch(cloudflareWorker, /automatic_(?:amazon|aliexpress|miravia)/u);
});

test('runs the three stores only after a source change or an explicit manual check', () => {
  const amazonStep = workflow.match(/- name: Buscar y publicar ofertas de Amazon[\s\S]*?run: npm run sync:amazon/u)?.[0] || '';
  const aliStep = workflow.match(/- name: Buscar y publicar ofertas de AliExpress[\s\S]*?run: npm run sync:aliexpress/u)?.[0] || '';
  const miraviaStep = workflow.match(/- name: Buscar y publicar ofertas de Miravia[\s\S]*?run: npm run sync:miravia/u)?.[0] || '';
  assert.match(workflow, /types: \[telegram_update, telegram_sources_changed\]/u);
  assert.match(amazonStep, /telegram_sources_changed/u);
  assert.match(aliStep, /telegram_sources_changed/u);
  assert.match(miraviaStep, /telegram_sources_changed/u);
  assert.match(amazonStep, /AMAZON_CREATOR_CREDENTIAL_ID/u);
  assert.doesNotMatch(workflow, /automatic_amazon/u);
});

test('keeps automatic source runs fast and prevents state commits from redeploying twice', () => {
  assert.match(workflow, /contains\(github\.event\.head_commit\.message, '\[source-watch\]'\)/u);
  assert.match(workflow, /contains\(github\.event\.head_commit\.message, '\[automation-state\]'\)/u);
  assert.match(workflow, /Actualizar ofertas desde Telegram \[automation-state\]/u);
  for (const stepName of [
    'Comprobar acceso seguro a Telegram',
    'Optimizar perfil público del canal de Telegram',
    'Publicar y fijar bienvenida del canal',
    'Retirar publicaciones con datos erróneos',
    'Limpiar pies de foto pendientes en Telegram',
  ]) {
    const escaped = stepName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    const step = workflow.match(new RegExp(`- name: ${escaped}[\\s\\S]*?(?=\\n\\s{6}- name:|$)`, 'u'))?.[0] || '';
    assert.match(step, /github\.event_name != 'repository_dispatch'/u);
  }
  const buttonStep = workflow.match(/- name: Corregir botones Ver ficha de Telegram[\s\S]*?(?=\n\s{6}- name:|$)/u)?.[0] || '';
  assert.match(buttonStep, /github\.event_name == 'workflow_dispatch'/u);
  assert.match(buttonStep, /inputs\.repair_telegram_captions/u);
});

test('serializes offer state while independent web workflow deploys Pages', () => {
  assert.doesNotMatch(workflow, /chollosaldia-source-publication/u);
  assert.match(workflow, /'chollosaldia-telegram-inbox' \|\| 'chollosaldia-production'/u);
  assert.match(sourcePollWorkflow, /group: chollosaldia-production/u);
  assert.match(sourcePollWorkflow, /cancel-in-progress: false/u);
  assert.doesNotMatch(workflow, /peaceiris\/actions-gh-pages/u);
  const webDeploy = fs.readFileSync(new URL('../.github/workflows/web-deploy.yml', import.meta.url), 'utf8');
  assert.match(webDeploy, /group: chollosaldia-web-only/u);
  const saveStep = workflow.match(/- name: Guardar ofertas nuevas[\s\S]*?(?=\n\s{6}- name:|$)/u)?.[0] || '';
  assert.doesNotMatch(saveStep, /git restore -- data\/telegram-source-queue\.json/u);
  const stagedLine = saveStep.split('\n').find((line) => line.includes('git add data/offers.json')) || '';
  assert.match(stagedLine, /data\/telegram-source-queue\.json/u);
  assert.match(stagedLine, /data\/telegram-source-queue-report\.json/u);
  assert.match(workflow, /test ! -f data\/aliexpress-source-diagnostics\.json \|\| git add data\/aliexpress-source-diagnostics\.json/u);
  assert.match(workflow, /node scripts\/check-aliexpress-api-health\.mjs/u);
  assert.match(queueReconciler, /attemptedAliExpressIds\.has\(item\.id\)/u);
  assert.match(queueReconciler, /Pendiente de turno para verificar el producto exacto/u);
  assert.match(queueReconciler, /AliExpress: 6/u);
  assert.match(queueReconciler, /Miravia: 4/u);
  assert.match(queueReconciler, /hasTemporaryExtractionFailure\(item\)/u);
  assert.match(queueReconciler, /bloqueó temporalmente la ficha/u);
});

test('publishes validated offers in independently isolated retailer batches', () => {
  assert.match(aliExpressSync, /MAX_POSTS_PER_RUN = 1/u);
  assert.match(miraviaSync, /MAX_POSTS_PER_RUN = 1/u);
  assert.match(amazonSync, /MAX_POSTS_PER_RUN = 1/u);
  assert.match(aliExpressSync, /const MINIMUM_PUBLICATION_INTERVAL_MS = 8 \* 60 \* 1000;/u);
  assert.match(aliExpressSync, /const queuedPrice = signal\.queueItemId \? Number\(signal\.price\) \|\| 0 : 0;/u);
  assert.match(aliExpressSync, /const cataloguePrice = queuedPrice \|\| Number\(metadata\.price\) \|\| 0;/u);
  assert.match(aliExpressSync, /const price = couponAppliedByUs/u);
  assert.match(aliExpressSync, /REPUBLICATION_COOLDOWN_MS = 14 \* 24 \* 60 \* 60 \* 1000/u);
  assert.match(aliExpressSync, /Telegram is the user's editorial source of truth/u);
  assert.match(aliExpressSync, /orderedCommunitySignals\.filter\(\(entry\) => entry\.queueItemId && entry\.sourceStore === 'AliExpress'\)/u);
  assert.match(aliExpressSync, /const resolutionInput = verifiedSignalUrl \|\|/u);
  assert.match(aliExpressSync, /resolveAliExpressAffiliateProduct\(resolutionInput, config, \{ sourceMetadata \}\)/u);
  assert.match(aliExpressSync, /Drain exact queued Telegram links before generic discovery/u);
  assert.match(aliExpressSync, /entry\.queueItemId && entry\.sourceStore === 'AliExpress'/u);
  assert.match(miraviaSync, /const MINIMUM_PUBLICATION_INTERVAL_MS = 8 \* 60 \* 1000;/u);
  assert.match(workflow, /FORCE_AUTOMATIC_PUBLICATION:.*telegram_sources_changed/u);
  assert.match(workflow, /RECHECK_ALIEXPRESS_SOURCE:.*recheck-aliexpress/u);
  assert.match(workflow, /Buscar y publicar ofertas de AliExpress[\s\S]*?RECHECK_ALIEXPRESS_SOURCE/u);
  assert.match(workflow, /Buscar y publicar ofertas de Xiaomi, PcComponentes y El Corte Inglés[\s\S]*?recheck-community/u);
  assert.match(workflow, /Buscar y publicar ofertas de MediaMarkt España[\s\S]*?recheck-community/u);
  assert.match(workflow, /BYPASS_PUBLICATION_SCHEDULE:.*workflow_dispatch/u);
  assert.match(workflow, /Clasificar mensajes pendientes de los canales/u);
});

test('consumes the Amazon Telegram queue in source-only mode without enabling it for TikTok retries', () => {
  const amazonQueueStep = workflow.match(/- name: Preparar vista previa automática de Amazon[\s\S]*?(?=\n\s{6}- name:|$)/u)?.[0] || '';
  const tiktokRetryStep = workflow.match(/- name: Enviar automáticamente la oferta a borradores de TikTok[\s\S]*?(?=\n\s{6}- name:|$)/u)?.[0] || '';
  assert.match(amazonQueueStep, /TELEGRAM_PENDING_ONLY:\s*"true"/u);
  assert.match(amazonQueueStep, /TELEGRAM_PROCESS_AMAZON_QUEUE:\s*"true"/u);
  assert.match(amazonQueueStep, /recheck-community/u);
  assert.match(amazonQueueStep, /inputs\.run_automatic_source == 'amazon'/u);
  assert.doesNotMatch(tiktokRetryStep, /TELEGRAM_PROCESS_AMAZON_QUEUE/u);
  assert.match(inboxSync, /if \(!pendingOnly \|\| settings\.processAmazonQueue\)/u);
  assert.match(inboxSync, /PENDING_PREVIEW_TTL_MS = 2 \* 60 \* 60 \* 1000/u);
  assert.match(inboxSync, /Expired private preview released for Amazon queue/u);
  assert.match(inboxSync, /fuera de la selecci\[oó\]n autom\[aá\]tica\|preferencia editorial/u);
  assert.match(inboxSync, /let availableSlots = 1;/u);
  assert.match(inboxSync, /publicationAllowance\(\{[\s\S]*?store: 'Amazon',[\s\S]*?offers: readJson\(OFFERS_FILE, \[\]\)/u);
  assert.match(inboxSync, /Amazon inbox automation paused by publication policy/u);
});

test('does not let a pending TikTok retry block a bot or website deployment', () => {
  assert.match(workflow, /name: Recuperar una oferta pendiente tras actualizar el bot[\s\S]*?continue-on-error: true[\s\S]*?TELEGRAM_PENDING_ONLY: "true"/u);
});

test('does not let an unavailable Amazon preview block Telegram or the website', () => {
  assert.match(workflow, /name: Preparar vista previa automática de Amazon[\s\S]*?continue-on-error: true[\s\S]*?TELEGRAM_PROCESS_AMAZON_QUEUE: "true"/u);
});

test('mirrors every automatic retailer and manual bot publication to the linked Telegram topic', () => {
  const scripts = [
    'process-telegram-inbox.mjs',
    'sync-amazon-deals.mjs',
    'sync-aliexpress-deals.mjs',
    'sync-miravia-deals.mjs',
    'sync-awin-retailers.mjs',
    'sync-mediamarkt-deals.mjs',
  ];
  for (const script of scripts) {
    const source = fs.readFileSync(new URL(`../scripts/${script}`, import.meta.url), 'utf8');
    assert.match(source, /mirrorTelegramMessage\s*\(/u, `${script} must mirror its published offer`);
  }
});

test('processes the owner topic-link command before ignoring other group traffic', () => {
  const linkCommand = inboxSync.indexOf("/^\\/vincular_ofertas");
  const groupGuard = inboxSync.indexOf("message.chat?.type !== 'private'", linkCommand);
  assert.ok(linkCommand >= 0, 'the topic-link command must exist');
  assert.ok(groupGuard > linkCommand, 'the group guard must run after the topic-link command');
  assert.doesNotMatch(inboxSync, /if \(!message \|\| message\.chat\?\.type !== 'private'\)/u);
});

test('uses the same stable product id for Telegram buttons and website records', () => {
  assert.match(amazonSync, /presentationOffer = \{ \.\.\.offer, id: `amazon-\$\{offer\.asin\}`/u);
  assert.match(inboxSync, /websiteOfferId = offer\.sourceProductId \|\| offer\.id/u);
  assert.match(inboxSync, /source_product_id: websiteOfferId/u);
  assert.match(workflow, /Corregir botones Ver ficha de Telegram/u);
  assert.match(buttonRepair, /editMessageReplyMarkup/u);
  assert.match(buttonRepair, /offerReplyMarkup/u);
});

test('shows a compact preview and reveals editing controls only on demand', () => {
  assert.match(inboxSync, /text: '✅ PUBLICAR'.*callback_data: 'offer:confirm'/u);
  assert.match(inboxSync, /text: '✏️ EDITAR'.*callback_data: 'offer:edit-menu'/u);
  assert.match(inboxSync, /text: '💶 PRECIO'.*callback_data: 'offer:price'/u);
  assert.match(inboxSync, /callback\.data === 'offer:edit-menu'.*callback\.data === 'offer:edit-back'/su);
  assert.doesNotMatch(inboxSync, /✅ CONFIRMAR PUBLICACIÓN'.*inline_keyboard/su);
});

test('keeps duplicate checks silent and exposes bot status on demand', () => {
  assert.match(inboxSync, /settings\.amazonAutoPublish && automaticallyPublished > 0/u);
  assert.doesNotMatch(inboxSync, /settings\.amazonAutoPublish && \(automaticallyPublished \|\| duplicatesSkipped\)/u);
  assert.match(inboxSync, /\^\\\/estado/u);
  assert.match(inboxSync, /\^\\\/cancelar/u);
});

test('publishes the channel welcome only once and pins it without notifying subscribers', () => {
  assert.match(workflow, /Publicar y fijar bienvenida del canal/u);
  assert.match(welcomePublisher, /pinChatMessage/u);
  assert.match(welcomePublisher, /disable_notification: true/u);
  assert.match(welcomePublisher, /Telegram welcome already published/u);
  assert.match(welcomePublisher, /COMPARTIR EL CANAL/u);
});

test('spreads publications through Madrid daytime and enforces retailer caps', () => {
  const night = publicationAllowance({ store: 'Amazon', now: new Date('2026-08-28T03:00:00+02:00') });
  assert.equal(night.reason, 'quiet-hours');
  const offers = Array.from({ length: 3 }, () => ({
    store: 'Miravia',
    date: Math.floor(Date.parse('2026-08-28T13:00:00+02:00') / 1000),
  }));
  const capped = publicationAllowance({ store: 'Miravia', offers, now: new Date('2026-08-28T21:00:00+02:00') });
  assert.equal(capped.reason, 'store-daily-limit');
  assert.equal(publicationAllowance({ store: 'Miravia', offers, now: new Date(), bypass: true }).allowed, true);
});

test('Black Friday through Cyber Monday has extra daytime slots but keeps quiet hours and a store cap', () => {
  const event = publicationAllowance({ store: 'Amazon', now: new Date('2026-11-27T22:15:00+01:00') });
  assert.equal(event.globalLimit, 40);
  assert.equal(event.storeLimit, 14);
  const early = publicationAllowance({ store: 'Amazon', now: new Date('2026-11-19T22:15:00+01:00') });
  assert.equal(early.globalLimit, 40);
  assert.equal(early.storeLimit, 14);
  assert.equal(publicationAllowance({ store: 'Amazon', now: new Date('2026-11-30T23:59:00+01:00') }).allowed, true);
  assert.equal(publicationAllowance({ store: 'Amazon', now: new Date('2026-11-28T00:00:00+01:00') }).reason, 'quiet-hours');
  assert.equal(publicationAllowance({ store: 'Amazon', now: new Date('2026-12-01T22:15:00+01:00') }).globalLimit, 25);
});

test('does not leave the afternoon blocked after the morning slots fill up', () => {
  const sevenMorningOffers = Array.from({ length: 7 }, (_, index) => ({
    store: index < 2 ? 'Miravia' : (index === 2 ? 'Xiaomi' : 'AliExpress'),
    date: Math.floor(Date.parse(`2026-09-10T${String(8 + index).padStart(2, '0')}:05:00+02:00`) / 1000),
  }));
  const allowance = publicationAllowance({
    store: 'MediaMarkt',
    offers: sevenMorningOffers,
    now: new Date('2026-09-10T16:45:00+02:00'),
  });
  assert.equal(allowance.allowed, true);
  assert.equal(allowance.globalLimit, 14);
  assert.equal(allowance.remaining, 1);
});

test('does not let overnight manual tests consume the first daytime slot', () => {
  const overnightTests = [
    { store: 'AliExpress', date: Math.floor(Date.parse('2026-08-30T01:03:00+02:00') / 1000) },
    { store: 'Amazon', date: Math.floor(Date.parse('2026-08-30T01:05:00+02:00') / 1000) },
  ];
  const allowance = publicationAllowance({
    store: 'AliExpress',
    offers: overnightTests,
    now: new Date('2026-08-30T10:01:00+02:00'),
  });
  assert.equal(allowance.allowed, true);
  assert.equal(allowance.remaining, 1);
  assert.equal(allowance.publishedToday, 0);
  assert.equal(allowance.storeCount, 1);
});

test('does not let an inbox burst from one shop starve the other retailers', () => {
  const offers = Array.from({ length: 56 }, (_, index) => ({
    store: 'Amazon',
    source: 'telegram-inbox',
    date: Math.floor(Date.parse(`2026-08-30T12:${String(index % 60).padStart(2, '0')}:00+02:00`) / 1000),
  }));
  const allowance = publicationAllowance({
    store: 'MediaMarkt',
    offers,
    now: new Date('2026-08-30T22:00:00+02:00'),
  });
  assert.equal(allowance.allowed, true);
  assert.equal(allowance.publishedToday, 10);
  assert.equal(allowance.rawPublishedToday, 56);
  assert.equal(allowance.remaining, 1);
});

test('prevents automatic Telegram bursts across retailers', () => {
  const allowance = publicationAllowance({
    store: 'AliExpress',
    offers: [{
      store: 'Amazon',
      date: Math.floor(Date.parse('2026-09-25T10:00:00+02:00') / 1000),
    }],
    now: new Date('2026-09-25T10:03:00+02:00'),
  });
  assert.equal(allowance.allowed, false);
  assert.equal(allowance.reason, 'global-cadence');
  assert.ok(allowance.retryAfterMs > 0);
});

test('raises AliExpress capacity to sixteen while preserving a daily cap', () => {
  const offers = Array.from({ length: 16 }, (_, index) => ({
    store: 'AliExpress',
    date: Math.floor(Date.parse('2026-08-31T09:00:00+02:00') / 1000)+index*600,
  }));
  assert.equal(publicationAllowance({store:'AliExpress',offers:offers.slice(0,10),now:new Date('2026-08-31T21:00:00+02:00')}).allowed,true);
  const afterTen = publicationAllowance({
    store: 'AliExpress',
    offers,
    now: new Date('2026-08-31T21:00:00+02:00'),
  });
  assert.equal(afterTen.allowed, false);
  assert.equal(afterTen.storeLimit, 16);
  assert.equal(afterTen.reason, 'store-daily-limit');
});

test('adds evening capacity without publishing during quiet hours', () => {
  const weekday = publicationAllowance({ store: 'AliExpress', now: new Date('2026-10-27T22:05:00+01:00') });
  const weekend = publicationAllowance({ store: 'Amazon', now: new Date('2026-10-25T22:05:00+01:00') });
  const late = publicationAllowance({ store: 'Amazon', now: new Date('2026-10-27T23:59:00+01:00') });
  const quiet = publicationAllowance({ store: 'Amazon', now: new Date('2026-10-28T00:00:00+01:00') });
  assert.equal(late.allowed, true);
  assert.equal(weekday.globalLimit, 25);
  assert.equal(weekend.globalLimit, 21);
  assert.equal(quiet.reason, 'quiet-hours');
});

test('allows verified NoLo source deals beyond the normal store caps while preserving quiet hours and cadence', () => {
  const today = '2026-10-04';
  const ordinaryOffers = [
    { store: 'Amazon', date: Math.floor(Date.parse(`${today}T11:00:00+02:00`) / 1000) },
    { store: 'AliExpress', date: Math.floor(Date.parse(`${today}T11:10:00+02:00`) / 1000) },
    { store: 'Miravia', date: Math.floor(Date.parse(`${today}T11:20:00+02:00`) / 1000) },
  ];
  const allowed = publicationAllowance({
    store: 'Amazon', offers: ordinaryOffers, source: 'nolodejesescapar',
    now: new Date(`${today}T12:00:00+02:00`),
  });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.remaining, 1);
  assert.equal(allowed.sourceCount, 0);
  const recentNolo = publicationAllowance({
    store: 'AliExpress',
    offers: [{ store: 'Amazon', communitySource: 'nolodejesescapar', date: Math.floor(Date.parse(`${today}T12:00:00+02:00`) / 1000) }],
    source: 'nolodejesescapar', now: new Date(`${today}T12:04:00+02:00`),
  });
  assert.equal(recentNolo.allowed, false);
  assert.equal(recentNolo.reason, 'nolo-cadence');
  const nightly = publicationAllowance({ store: 'Amazon', source: 'nolodejesescapar', now: new Date(`${today}T02:00:00+02:00`) });
  assert.equal(nightly.reason, 'quiet-hours');
});

test('does not impose a daily or retailer quantity cap on verified NoLo deals', () => {
  const offers = Array.from({ length: 250 }, (_, index) => ({
    store: index % 2 ? 'Amazon' : 'AliExpress',
    source: 'nolodejesescapar',
    date: Math.floor(Date.parse('2026-10-06T08:00:00+02:00') / 1000) + index,
  }));
  const allowance = publicationAllowance({
    store: 'Amazon',
    offers,
    source: 'nolodejesescapar',
    now: new Date('2026-10-06T12:00:00+02:00'),
  });
  assert.equal(allowance.allowed, true);
  assert.equal(allowance.reason, 'nolo-slot-available');
  assert.equal(allowance.sourceCount, 250);
  assert.equal(allowance.sourceLimit, null);
  assert.equal(allowance.storeLimit, null);
});

test('NoLo publications do not exhaust other source quotas from the same store', () => {
  const now = new Date('2026-10-11T18:00:00+02:00');
  const offers = Array.from({ length: 30 }, (_, index) => ({
    store: 'Amazon',
    ...(index % 2 ? { source: 'nolodejesescapar' } : { communitySource: 'nolodejesescapar' }),
    date: Math.floor(Date.parse('2026-10-11T12:00:00+02:00') / 1000) + index,
  }));
  const allowance = publicationAllowance({ store: 'Amazon', offers, now });
  assert.equal(allowance.allowed, true);
  assert.equal(allowance.storeCount, 0);
  assert.equal(allowance.publishedToday, 0);
});

test('drains exact AliExpress Telegram posts before generic community discovery', () => {
  assert.match(aliExpressSync, /MAX_POSTS_PER_RUN = 1/u);
  assert.match(aliExpressSync, /MAX_COMMUNITY_QUERIES_PER_RUN = SOURCE_QUEUE_MODE \? 24 : 8/u);
  assert.match(aliExpressSync, /Drain exact queued Telegram links before generic discovery/u);
  assert.match(aliExpressSync, /const canCheckCommunitySignals = canPublishNow && publicationPolicy\.allowed;/u);
  assert.match(aliExpressSync, /signal\.sourceStore !== 'AliExpress'/u);
  assert.match(aliExpressSync, /consumedSignalIds: \[\.\.\.consumedSignalIds\]/u);
  assert.match(aliExpressSync, /retrySignals: \[\.\.\.retrySignals\.values\(\)\]/u);
  assert.match(sourcePollScript, /noloHasPublishableBacklog/u);
  assert.match(sourcePollScript, /recentNoloPosts\(\{ fetchImpl \}\)/u);
  assert.match(sourcePollScript, /miraviaState\.signalRetryAfter/u);
  assert.match(miraviaSync, /signal\.sourceStore === 'Miravia'/u);
  assert.match(amazonSync, /signalDispositions:/u);
});
