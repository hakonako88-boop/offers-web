import {brickOnly,routeBrick} from './brick-route.mjs';
import { publicationTurn } from './store-queue.mjs';
import { selectInterestingOffers } from './editorial-interest.mjs';
import { rankAli } from './ali-radar.mjs';
import { offerQuality } from './offer-quality-score.mjs';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  ALIEXPRESS_ENDPOINT,
  ALIEXPRESS_SEARCH_TOPICS,
  createAliExpressSignature,
  formatAliExpressCaption,
  formatAliExpressTelegramCaption,
  normalizeAliExpressProduct,
  topicsForAliExpressRun,
} from './aliexpress-offers.mjs';
import { aliCoupon, discoverCommunitySignals, nextCommunitySignalState } from './community-signals.mjs';
import { createDealImageCard, dealImageCardFilename } from './deal-image-card.mjs';
import { mirrorTelegramMessage } from './telegram-mirror.mjs';
import { filterDuplicateDeals, recentDeals, telegramMessageIdForProduct } from './offer-deduplication.mjs';
import { resolveAliExpressAffiliateProduct, waitForAliExpressApiSlot } from './aliexpress-link-resolver.mjs';
import { offerReplyMarkup } from './offer-presentation.mjs';
import { publicationAllowance, scheduleBypassEnabled } from './publication-policy.mjs';
import { brickSlots, prioritizeAliExpressSignals, rotateQueue } from './source-queue-priority.mjs';

const ROOT = process.cwd();
const STATE_FILE = path.join(ROOT, 'data', 'aliexpress-discovery-state.json');
const PUBLISHED_FILE = path.join(ROOT, 'data', 'aliexpress-publications.json');
const WEB_OFFERS_FILE = path.join(ROOT, 'data', 'offers.json');
const WEB_IMAGES_DIR = path.join(ROOT, 'public', 'tg');
const COMMUNITY_STATE_FILE = path.join(ROOT, 'data', 'community-signal-state.json');
const SOURCE_DIAGNOSTICS_FILE = path.join(ROOT, 'data', 'aliexpress-source-diagnostics.json');
const SOURCE_QUEUE_MODE = process.env.TELEGRAM_SOURCE_QUEUE_MODE === 'true';
// Verify a broad source batch, but publish only the strongest item. Flooding
// twenty messages at once reduced views and caused channel churn.
const MAX_POSTS_PER_RUN = 1;
const MAX_PUBLICATION_ATTEMPTS = SOURCE_QUEUE_MODE ? 24 : 8;
const MINIMUM_PUBLICATION_INTERVAL_MS = 8 * 60 * 1000;
const REPUBLICATION_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;
// Ofertos and ChollosDiario can publish several products close together. Read
// a broad batch and let later ten-minute source runs drain any remainder.
const MAX_COMMUNITY_QUERIES_PER_RUN = SOURCE_QUEUE_MODE ? 24 : 8;
const MAX_QUEUE_QUERIES_PER_RUN = SOURCE_QUEUE_MODE ? 16 : 6;
const editorialRequests = readJson(path.join(ROOT, 'data', 'source-publication-priorities.json'), { requests: [] }).requests
  .filter((request) => Date.parse(request.expiresAt) > Date.now());
const requestedSourceIds = [...new Set([
  ...editorialRequests.map((request) => request.id),
  process.env.REQUESTED_SOURCE_ITEM_ID || '',
].filter(Boolean))];

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function getConfig() {
  return {
    appKey: process.env.ALIEXPRESS_APP_KEY,
    appSecret: process.env.ALIEXPRESS_APP_SECRET,
    trackingId: process.env.ALIEXPRESS_TRACKING_ID,
    telegramToken: process.env.TELEGRAM_BOT_TOKEN,
    telegramChannelId: process.env.TELEGRAM_CHANNEL_ID,
  };
}

function missingConfig(config) {
  return Object.entries({
    ALIEXPRESS_APP_KEY: config.appKey,
    ALIEXPRESS_APP_SECRET: config.appSecret,
    ALIEXPRESS_TRACKING_ID: config.trackingId,
    TELEGRAM_BOT_TOKEN: config.telegramToken,
    TELEGRAM_CHANNEL_ID: config.telegramChannelId,
  }).filter(([, value]) => !value).map(([name]) => name);
}

function timestamp() {
  return new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
}

function signedRequestParams(config, params) {
  const unsigned = {
    app_key: config.appKey,
    format: 'json',
    sign_method: 'sha256',
    timestamp: timestamp(),
    v: '2.0',
    ...params,
  };
  return {
    ...unsigned,
    sign: createAliExpressSignature(unsigned, config.appSecret),
  };
}

async function searchAliExpress(config, topic) {
  const params = signedRequestParams(config, {
    method: 'aliexpress.affiliate.product.query',
    tracking_id: config.trackingId,
    target_currency: 'EUR',
    target_language: 'ES',
    country: 'ES',
    keywords: topic.keywords,
    page_no: '1',
    page_size: '12',
    fields: [
      'product_id',
      'product_title',
      'target_sale_price',
      'target_original_price',
      'discount',
      'product_main_image_url',
      'promotion_link',
      'lastest_volume',
      'commission_rate',
      'first_level_category_name',
      'promo_code',
      'promo_code_info',
      'coupon_code',
    ].join(','),
  });
  // Product searches and product-detail/link calls share the same affiliate
  // quota. Reserve a slot here too, so a search cannot trigger a one-second
  // temporary ban for the conversion that immediately follows it.
  await waitForAliExpressApiSlot();
  const response = await fetch(`${ALIEXPRESS_ENDPOINT}?${new URLSearchParams(params)}`);
  const data = await response.json().catch(() => ({}));
  const error = data?.error_response || data?.error;
  if (!response.ok || error) {
    throw new Error(`AliExpress search failed: ${error?.msg || error?.message || response.status}`);
  }
  return data?.aliexpress_affiliate_product_query_response?.resp_result?.result?.products?.product || [];
}

async function telegram(method, token, payload) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) {
    throw new Error(`Telegram ${method} failed: ${data.description || response.status}`);
  }
  return data.result;
}

function linkedAliExpressOffer(metadata, signal) {
  const editorialRequest = editorialRequests.find((request) => request.id === (signal.queueItemId || signal.id));
  const id = String(metadata.productId || '').trim();
  const title = String(metadata.title || '').trim();
  const image = String(metadata.imageUrl || '').trim();
  const url = String(metadata.affiliateUrl || '').trim();
  // The affiliate API is authoritative when it supplies a price. Some exact
  // product-detail responses omit the old/PVP field; a queued Telegram post
  // may still provide a factual current price, so it can be published without
  // inventing a discount.
  // Product detail often reports the cheapest accessory/variation instead of
  // the exact price advertised by the source post. For a queued exact product
  // keep the factual labelled prices from that post; identity, title, photo
  // and destination still must come from the official product resolution.
  const queuedPrice = signal.queueItemId ? Number(signal.price) || 0 : 0;
  const queuedPreviousPrice = signal.queueItemId ? Number(signal.previousPrice) || 0 : 0;
  const cataloguePrice = queuedPrice || Number(metadata.price) || 0;
  const reportedPreviousPrice = queuedPreviousPrice || Number(metadata.previousPrice) || 0;
  const { coupon: sourceCoupon, apply: couponAppliedByUs } = aliCoupon(
    signal, cataloguePrice, metadata.coupon, process.env.ALI_COUPON_PRICING !== 'false'
  );
  // A normal source post labels its final “Precio” and must never be reduced
  // again. A coupon-campaign post has no product price: in that case the API
  // price is the basket subtotal and the eligible ladder discount is applied
  // exactly once to calculate the advertised final price.
  const price = couponAppliedByUs
    ? (Math.round(cataloguePrice * 100) - Math.round(sourceCoupon.discount * 100)) / 100
    : cataloguePrice;
  // A missing PVP sometimes arrives as numeric zero. It is not a real old
  // price and must never become "Antes: 0,00 €" in Telegram or on the web.
  const previousPrice = reportedPreviousPrice > price ? reportedPreviousPrice : 0;
  const discount = previousPrice > price ? Math.round(((previousPrice - price) / previousPrice) * 100) : 0;
  const hasProvenDiscount = previousPrice > price && discount >= 30;
  const isExactQueuedOffer = Boolean(signal.queueItemId && price >= 5);
  // AliExpress occasionally serves GitHub a legacy compatibility shell whose
  // embedded id differs from the canonical short-link destination. Accept the
  // official title/photo only when the exact queued caption independently
  // corroborates at least two meaningful product terms and this account's API
  // has generated the affiliate URL for that canonical id.
  const normalizedTitle = title.normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase();
  const corroboratedTerms = [...new Set(signal.terms || [])]
    .filter((term) => String(term).length >= 3)
    .filter((term) => normalizedTitle.includes(String(term).normalize('NFD').replace(/[\u0300-\u036f]/gu, '').toLowerCase()));
  const sourceCorroboratedIdentity = Boolean(
    signal.queueItemId
    && id
    && metadata.canonicalUrl?.includes(id)
    && url
    && corroboratedTerms.length >= 2,
  );
  if ((!metadata.identityVerified && !sourceCorroboratedIdentity) || !id || !title || !image || !url || price < 5 || (!hasProvenDiscount && !isExactQueuedOffer)) return null;
  const euro = (amount) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount);
  return {
    id,
    title,
    image,
    url,
    category: 'AliExpress',
    siteCategory: signal.category || 'Tecnología',
    cataloguePrice: queuedPrice ? null : cataloguePrice,
    price,
    priceLabel: editorialRequest?.condition ? `Desde ${euro(price)}` : euro(price),
    description: editorialRequest?.condition || '',
    previousPrice,
    previousPriceLabel: previousPrice ? euro(previousPrice) : '',
    discount,
    volume: 0,
    commission: 0,
    score: 1_500 + Number(signal.sourceWeight || 0) + discount,
    matchedTitleTerms: signal.terms?.length || 0,
    coupon: sourceCoupon?.code || '',
    couponDiscount: sourceCoupon?.discount || 0,
    couponMinimumSpend: sourceCoupon?.minimumSpend || 0,
    couponApplied: couponAppliedByUs,
    communitySignalId: signal.id,
    communitySource: signal.source,
    communitySourceUrl: signal.sourceUrl,
  };
}

function queuedAliExpressTitle(value = '') {
  return String(value)
    .replace(/^\s*[🔥⚡🚨]+\s*/gu, '')
    .split(/\s+(?:\|\s*)?#AliExpress\b|\s+📉\s*(?:DESCUENTO|Evoluci[oó]n)|\s+🔥\s*Precio\s*:/iu)[0]
    .replace(/\s*[🔥⚡🚨]+\s*$/gu, '')
    .trim()
    .slice(0, 180);
}

function telegramPhotoFromHtml(html = '') {
  return String(html).match(/tgme_widget_message_photo_wrap[^>]+background-image\s*:\s*url\(["']([^"']+)["']\)/iu)?.[1]
    ?.replaceAll('&amp;', '&')
    .trim() || '';
}

async function queuedAliExpressSourceMetadata(signal) {
  const title = queuedAliExpressTitle(signal.title);
  let imageUrl = String(signal.sourceImageUrl || '').trim();
  if (!imageUrl && /^https:\/\/t\.me\/[A-Za-z0-9_]+\/\d+$/iu.test(String(signal.sourceUrl || ''))) {
    try {
      const response = await fetch(`${signal.sourceUrl}?embed=1&mode=tme`, {
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; ChollosAlDiaBot/1.0; +https://chollosaldia.com)' },
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) imageUrl = telegramPhotoFromHtml(await response.text());
    } catch {
      // The exact AliExpress resolver can still obtain the official image.
    }
  }
  return {
    ...(title ? { title, description: title } : {}),
    ...(imageUrl ? { imageUrl } : {}),
  };
}

async function resolvedAliExpressSignalUrl(signal) {
  const submitted = String(signal.merchantUrl || '');
  try {
    const host = new URL(submitted).hostname.toLowerCase();
    if (host === 'aliexpress.com' || host.endsWith('.aliexpress.com')) return submitted;
    const response = await fetch(submitted, {
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; ChollosAlDiaBot/1.0; +https://chollosaldia.com)' },
      signal: AbortSignal.timeout(15_000),
    });
    const finalHost = new URL(response.url).hostname.toLowerCase();
    return finalHost === 'aliexpress.com' || finalHost.endsWith('.aliexpress.com') ? response.url : '';
  } catch {
    return '';
  }
}

async function telegramPhoto(token, payload, photo, filename) {
  const form = new FormData();
  form.set('chat_id', String(payload.chat_id));
  form.set('caption', payload.caption);
  form.set('parse_mode', payload.parse_mode);
  form.set('reply_markup', JSON.stringify(payload.reply_markup));
  form.set('photo', new Blob([photo], { type: 'image/jpeg' }), filename);
  const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: form });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(`Telegram sendPhoto failed: ${data.description || response.status}`);
  return data.result;
}

async function publishOffer(config, offer) {
  const payload = {
    chat_id: routeBrick(offer,config.telegramChannelId),
    caption: formatAliExpressTelegramCaption(offer),
    parse_mode: 'HTML',
    reply_markup: offerReplyMarkup(offer),
  };
  try {
    const card = await createDealImageCard({
      title: offer.title,
      imageUrl: offer.image,
      store: 'AliExpress',
      price: offer.priceLabel,
      previousPrice: offer.previousPriceLabel,
      discount: offer.discount,
      coupon: offer.coupon,
    });
    return telegramPhoto(config.telegramToken, payload, card, dealImageCardFilename('aliexpress', offer.id));
  } catch (error) {
    console.warn(`Could not build the branded AliExpress image for ${offer.id}: ${error.message}`);
    return telegram('sendPhoto', config.telegramToken, { ...payload, photo: offer.image });
  }
}

async function mirrorImageForWeb(offer) {
  const filename = `aliexpress-${offer.id}.jpg`;
  const localImage = path.join(WEB_IMAGES_DIR, filename);
  if (fs.existsSync(localImage)) {
    try {
      const existing = await sharp(localImage, { failOn: 'none' }).metadata();
      if ((existing.width || 0) >= 720 && (existing.height || 0) >= 720) return `/tg/${filename}`;
    } catch {
      // Replace an unreadable or obsolete cached thumbnail with the current
      // official catalogue image below.
    }
  }

  try {
    const response = await fetch(offer.image, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`image status ${response.status}`);
    const input = Buffer.from(await response.arrayBuffer());
    const metadata = await sharp(input, { failOn: 'none' }).metadata();
    if ((metadata.width || 0) < 600 || (metadata.height || 0) < 600) {
      throw new Error(`catalogue image is too small (${metadata.width || 0}x${metadata.height || 0})`);
    }
    fs.mkdirSync(WEB_IMAGES_DIR, { recursive: true });
    await sharp(input, { failOn: 'none' })
      .rotate()
      .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 90, mozjpeg: true })
      .toFile(localImage);
    return `/tg/${filename}`;
  } catch (error) {
    console.warn(`Could not mirror AliExpress image ${offer.id}: ${error.message}`);
    return offer.image;
  }
}

async function saveOfferForWeb(offer, message) {
  const existingOffers = readJson(WEB_OFFERS_FILE, []);
  const image = await mirrorImageForWeb(offer);
  const record = {
    ...(brickOnly(offer)?{telegramChannel:'ChollosBrick'}:{}),
    message_id: message.message_id,
    source_product_id: offer.id,
    date: Math.floor(Date.now() / 1000),
    title: offer.title,
    text: formatAliExpressCaption(offer),
    brickAffiliate: config.trackingId === 'chollosaldia88id',
    image,
    url: offer.url,
    price: offer.priceLabel,
    previousPrice: offer.previousPriceLabel,
    store: 'AliExpress',
    source: offer.communitySource || 'aliexpress-official',
    source_url: offer.communitySourceUrl || '',
    category: offer.siteCategory,
    description: offer.description || offer.title,
    coupon: offer.coupon || '',
    couponDiscount: offer.couponDiscount || 0,
    couponMinimumSpend: offer.couponMinimumSpend,
    couponExpiresAt: offer.couponExpiresAt,
    couponApplied: Boolean(offer.couponApplied),
  };
  const withoutPreviousVersion = existingOffers.filter((entry) => String(entry.source_product_id || '') !== offer.id);
  writeJson(WEB_OFFERS_FILE, [record, ...withoutPreviousVersion]);
}

const config = getConfig();
const missing = missingConfig(config);
if (missing.length) {
  console.log(`AliExpress discovery skipped: missing ${missing.join(', ')}`);
  process.exit(0);
}

const state = readJson(STATE_FILE, { nextTopic: 0 });
const publicationState = readJson(PUBLISHED_FILE, { published: [] });
const communityState = readJson(COMMUNITY_STATE_FILE, { seen: [] });
const sourceDiagnostics = readJson(SOURCE_DIAGNOSTICS_FILE, { version: 1, items: {} });
const existingWebOffers = readJson(WEB_OFFERS_FILE, []);
const cutoff = Date.now() - 120 * 24 * 60 * 60 * 1000;
const published = (publicationState.published || []).filter((entry) => Date.parse(entry.publishedAt || '') > cutoff);
// Keep 120 days of audit history, but only suppress the same catalogue item
// for two weeks. AliExpress campaigns and coupon prices change frequently;
// blocking a product for the whole archive silently discarded fresh deals.
const recentPublicationCutoff = Date.now() - REPUBLICATION_COOLDOWN_MS;
const seenProductIds = new Set(published
  .filter((entry) => Date.parse(entry.publishedAt || '') >= recentPublicationCutoff)
  .map((entry) => entry.productId));
let recentWebOffers = recentDeals(existingWebOffers, {
  now: Date.now(),
  cooldownMs: REPUBLICATION_COOLDOWN_MS,
});
const lastPublicationAt = published.reduce((latest, entry) => Math.max(latest, Date.parse(entry.publishedAt || '') || 0), 0);
const canPublishNow = process.env.FORCE_AUTOMATIC_PUBLICATION === 'true'
  || !lastPublicationAt
  || (Date.now() - lastPublicationAt) >= MINIMUM_PUBLICATION_INTERVAL_MS;
let publicationPolicy = publicationAllowance({ store: 'AliExpress', offers: existingWebOffers, bypass: scheduleBypassEnabled() });
const canCheckCommunitySignals = canPublishNow && publicationPolicy.allowed;
// Community sites are discovery signals. Do not fill the channel with generic
// catalogue searches when there is no fresh external signal to validate.
const topics = [];
const candidates = [];

const publishedAliSignalIds = new Set(published.map((entry) => entry.communitySignalId).filter(Boolean));
const communityStateForDiscovery = {
  ...communityState,
  retryAfter: Object.fromEntries(Object.entries(communityState.retryAfter || {})
    .filter(([id]) => !requestedSourceIds.includes(id))),
  // Older releases marked every inspected Nolo post as done, even when it
  // never produced a real affiliate publication. Reopen those recent posts
  // once, while preserving Chollometro, Telegram and confirmed publications.
  seen: (communityState.seen || []).filter((entry) => !entry.id.startsWith('nolodejesescapar:') || publishedAliSignalIds.has(entry.id)),
};
const communityDiscovery = await discoverCommunitySignals({ state: communityStateForDiscovery });
if (process.env.REQUESTED_SOURCE_ITEM_ID) {
  communityDiscovery.signals = communityDiscovery.signals.filter((signal) => signal.id === process.env.REQUESTED_SOURCE_ITEM_ID);
  console.log(`Directed source request ${process.env.REQUESTED_SOURCE_ITEM_ID}: ${communityDiscovery.signals.length} ready signal(s).`);
  if (!communityDiscovery.signals.length) throw new Error('Requested source is not ready; refusing unrelated fallback products.');
}
const communitySignals = [];
const orderedCommunitySignals = prioritizeAliExpressSignals(communityDiscovery.signals.filter((signal) => signal.source === 'nolodejesescapar'
  ? publicationAllowance({ store: signal.sourceStore, offers: existingWebOffers, source: signal.source }).allowed
  : canCheckCommunitySignals || requestedSourceIds.includes(signal.queueItemId || signal.id)), requestedSourceIds,
  process.env.BALANCE_ALIEXPRESS_QUEUE !== 'false');
// Drain exact queued Telegram links before generic discovery.  The per-run
// cap and every factual/affiliate validation still apply.  This is deliberate:
// Telegram is the user's editorial source of truth, whereas the community
// pages are only a fallback when its channels are quiet.
const aliQueue = orderedCommunitySignals.filter((entry) => entry.queueItemId && entry.sourceStore === 'AliExpress');
const rotated=rotateQueue(aliQueue, communityState, requestedSourceIds, process.env.SMART_QUEUE !== 'false');
for (const signal of brickSlots(rotated,MAX_QUEUE_QUERIES_PER_RUN,requestedSourceIds,process.env.BRICK_PRIORITY !== 'false',communityState)) {
  // Reserve room for fresh NoLoDejesEscapar products too. Otherwise a full
  // Telegram backlog prevented their AliExpress offers from being checked.
  if (communitySignals.length >= MAX_QUEUE_QUERIES_PER_RUN) break;
  communitySignals.push(signal);
}

for (const signal of orderedCommunitySignals) {
  if (communitySignals.length >= MAX_COMMUNITY_QUERIES_PER_RUN) break;
  if (signal.sourceStore !== 'AliExpress'
    || signal.queueItemId
    || (!signal.queueItemId && signal.terms.length < 2)) continue;
  communitySignals.push(signal);
}

const attemptedSignalIds = new Set();
const consumedSignalIds = new Set();
const duplicateSignalIds = new Set();
const retrySignals = new Map(communitySignals.map((signal) => [signal.id, signal]));
for (const signal of communitySignals) {
  if (signal.queueItemId) attemptedSignalIds.add(signal.id);
  if (signal.sourceStore === 'AliExpress' && signal.merchantUrl) {
    try {
      const verifiedSignalUrl = await resolvedAliExpressSignalUrl(signal);
      // GitHub's fetch is frequently stopped before s.click/a.aliexpress
      // reaches the product, while curl can still resolve the same official
      // short link. Pass the submitted AliExpress URL to the full resolver
      // instead of abandoning the item after the preliminary fetch fails.
      const resolutionInput = verifiedSignalUrl || (/^https?:\/\/(?:s\.click|a)\.aliexpress\.com\//iu.test(String(signal.merchantUrl || ''))
        ? signal.merchantUrl
        : '');
      const sourceMetadata = signal.queueItemId
        ? await queuedAliExpressSourceMetadata(signal)
        : {};
      const metadata = resolutionInput
        ? await resolveAliExpressAffiliateProduct(resolutionInput, config, { sourceMetadata })
        : {};
      const linkedOffer = linkedAliExpressOffer(metadata, signal);
      if (linkedOffer) {
        if (seenProductIds.has(linkedOffer.id)) {
          sourceDiagnostics.items[signal.id] = {
            checkedAt: new Date().toISOString(),
            productId: linkedOffer.id,
            canonicalUrl: String(metadata.canonicalUrl || ''),
            missing: [],
            issues: [],
            duplicate: true,
          };
        } else {
          delete sourceDiagnostics.items[signal.id];
          candidates.push(linkedOffer);
        }
        continue;
      }
      if (signal.queueItemId) {
        const missingFields = [
          !metadata.identityVerified && 'identidad API',
          !metadata.productId && 'id',
          !metadata.title && 'título',
          !metadata.imageUrl && 'foto',
          !metadata.affiliateUrl && 'enlace afiliado',
          !(Number(metadata.price) || Number(signal.price)) && 'precio',
        ].filter(Boolean);
        const missing = missingFields.join(', ');
        sourceDiagnostics.items[signal.id] = {
          checkedAt: new Date().toISOString(),
          productId: String(metadata.productId || ''),
          canonicalUrl: String(metadata.canonicalUrl || ''),
          missing: missingFields,
          issues: (metadata.resolutionIssues || []).map((issue) => String(issue).slice(0, 220)).slice(0, 6),
        };
        console.warn(`Exact AliExpress queue item ${signal.id} was not publishable${missing ? `; missing ${missing}` : '; it did not pass the verified deal rules'}.`);
      }
    } catch (error) {
      if (signal.queueItemId) sourceDiagnostics.items[signal.id] = {
        checkedAt: new Date().toISOString(),
        productId: '',
        canonicalUrl: '',
        missing: ['resolución'],
        issues: [String(error instanceof Error ? error.message : error).replace(/[\r\n]+/gu, ' ').slice(0, 220)],
      };
      console.warn(`Could not resolve the exact Telegram AliExpress link from ${signal.source}: ${error.message}`);
    }
  }
  try {
    const products = await searchAliExpress(config, { keywords: signal.searchQuery });
    const minimumTitleMatches = Math.min(3, Math.max(2, signal.terms.length));
    for (const product of products) {
      const offer = normalizeAliExpressProduct(product, signal.category, signal.terms, minimumTitleMatches);
      if (!offer) continue;
      if (seenProductIds.has(offer.id)) {
        duplicateSignalIds.add(signal.id);
        sourceDiagnostics.items[signal.id] = {
          checkedAt: new Date().toISOString(),
          productId: offer.id,
          canonicalUrl: offer.url || '',
          missing: [],
          issues: [],
          duplicate: true,
        };
        continue;
      }
      candidates.push({
        ...offer,
        score: offer.score + 1_000 + signal.sourceWeight,
        communitySignalId: signal.id,
        communitySource: signal.source,
        communitySourceUrl: signal.sourceUrl,
      });
    }
  } catch (error) {
    console.warn(`Could not validate community signal from ${signal.source}: ${error.message}`);
  }
}

sourceDiagnostics.items = Object.fromEntries(Object.entries(sourceDiagnostics.items || {})
  .sort(([, left], [, right]) => Date.parse(right.checkedAt || '') - Date.parse(left.checkedAt || ''))
  .slice(0, 250));
writeJson(SOURCE_DIAGNOSTICS_FILE, sourceDiagnostics);

// Las comunidades son una señal editorial muy valiosa, pero una caída de sus
// páginas no debe dejar el canal vacío. Si no generan ningún candidato válido,
// usamos dos búsquedas de categorías con demanda y aplicamos el mismo filtro
// estricto de descuento, ventas y artículos poco interesantes.
function publishableCandidates(sourceCandidates) {
  return filterDuplicateDeals(Array.from(new Map(
    selectInterestingOffers(sourceCandidates).map((offer) => [offer.id, {
      ...offer,
      store: 'AliExpress',
      sourceProductId: `aliexpress:${offer.id}`,
    }]),
  ).values()), recentWebOffers)
    .filter((offer) => offerQuality({ ...offer, date: Math.floor(Date.now() / 1000) }).publishable);
}

const hasPublishableNoloSignal = candidates.some((offer) => offer.communitySource === 'nolodejesescapar');
const hasRequestedCandidate = candidates.some((offer) => requestedSourceIds.includes(offer.communitySignalId));
let uniqueCandidates = canPublishNow && (publicationPolicy.allowed || hasPublishableNoloSignal || hasRequestedCandidate) ? publishableCandidates(candidates) : [];

if (canPublishNow && publicationPolicy.allowed && !uniqueCandidates.length && !process.env.REQUESTED_SOURCE_ITEM_ID) {
  // Cuatro categorías rotatorias dan margen cuando las fuentes comunitarias
  // están vacías o no responden, pero se conserva el filtro de calidad.
  const fallbackTopics = topicsForAliExpressRun(Number(state.nextTopic || 0), 4);
  for (const topic of fallbackTopics) {
    topics.push(topic);
    try {
      const products = await searchAliExpress(config, topic);
      for (const product of products) {
        const offer = normalizeAliExpressProduct(product, topic.category, topic.titleTerms, 1);
        if (offer && !seenProductIds.has(offer.id)) candidates.push(offer);
      }
    } catch (error) {
      console.warn(`Could not search AliExpress fallback topic ${topic.keywords}: ${error.message}`);
    }
  }
  uniqueCandidates = publishableCandidates(candidates);
}

let sent = 0;
let recovered = 0;
let attempted = 0;
let recentChannelHtml = '';
try {
  const response = await fetch('https://t.me/s/aldiachollos', { signal: AbortSignal.timeout(12_000) });
  if (response.ok) recentChannelHtml = await response.text();
} catch (error) {
  console.warn(`Could not check the recent public Telegram channel for duplicates: ${error.message}`);
}
await publicationTurn(WEB_OFFERS_FILE, existingWebOffers);
publicationPolicy = publicationAllowance({ store: 'AliExpress', offers: existingWebOffers, bypass: scheduleBypassEnabled() });
recentWebOffers = recentDeals(existingWebOffers, { cooldownMs: REPUBLICATION_COOLDOWN_MS });
uniqueCandidates = filterDuplicateDeals(uniqueCandidates, recentWebOffers);
const radarHistory = process.env.ALI_RADAR === 'false'
  ? {} : readJson(path.join(ROOT, 'data', 'price-history.json'), {});
const samples = process.env.ALI_RADAR === 'false' ? {} : readJson(path.join(ROOT, 'data', 'ali-catalogue.json'), {});
const lastTitle = process.env.TELEGRAM_VARIETY === 'false' ? null :
  [...existingWebOffers].sort((a,b)=>Number(b.date)-Number(a.date))[0]?.title || '';
uniqueCandidates = rankAli(uniqueCandidates, radarHistory, requestedSourceIds, Date.now(), samples, lastTitle);
for (const offer of uniqueCandidates.slice(0, MAX_PUBLICATION_ATTEMPTS)) {
  const offerAllowance = requestedSourceIds.includes(offer.communitySignalId)
    ? publicationAllowance({ store: 'AliExpress', offers: existingWebOffers, bypass: true })
    : offer.communitySource === 'nolodejesescapar'
    ? publicationAllowance({ store: 'AliExpress', offers: existingWebOffers, source: offer.communitySource })
    : publicationPolicy;
  if (!offerAllowance.allowed || sent >= Math.min(MAX_POSTS_PER_RUN, offerAllowance.remaining)) break;
  attempted += 1;
  try {
    const existingTelegramMessageId = brickOnly(offer)?null:telegramMessageIdForProduct(recentChannelHtml, offer.id);
    if (existingTelegramMessageId) {
      await saveOfferForWeb(offer, { message_id: existingTelegramMessageId, date: Math.floor(Date.now() / 1000) });
      published.push({
        productId: offer.id,
        publishedAt: new Date().toISOString(),
        telegramMessageId: existingTelegramMessageId,
        price: offer.price,
        url: offer.url,
        title: offer.title,
        store: 'AliExpress',
        source: offer.communitySource || 'aliexpress-official',
        sourceUrl: offer.communitySourceUrl || '',
        communitySignalId: offer.communitySignalId || '',
        status: 'RECUPERADO_SIN_DUPLICAR',
      });
      seenProductIds.add(offer.id);
      if (offer.communitySignalId) {
        consumedSignalIds.add(offer.communitySignalId);
        retrySignals.delete(offer.communitySignalId);
      }
      recovered += 1;
      sent += 1;
      console.log(`AliExpress product ${offer.id} is already visible as Telegram message ${existingTelegramMessageId}; recovered state without reposting.`);
      continue;
    }
    if(brickOnly(offer)){
      const history=readJson(path.join(ROOT,'data','topic-channel-state.json'),{});
      if(config.trackingId!=='chollosaldia88id'||history.uncertain?.['brick:'+offer.id])continue;
      const brickId=history.sent?.['brick:'+offer.id];
      if(brickId){
        if(!existingWebOffers.some(row=>String(row.source_product_id)===String(offer.id))){
          await saveOfferForWeb(offer,{message_id:brickId});
        }
        continue;
      }
      if(offer.communitySource==='telegram-brickclones')continue;
    }
    const message = await publishOffer(config, offer);
    if(!brickOnly(offer))await mirrorTelegramMessage({
      token: config.telegramToken,
      sourceChatId: config.telegramChannelId,
      message,
      replyMarkup: offerReplyMarkup(offer),
    });
    await saveOfferForWeb(offer, message);
    published.push({
      productId: offer.id,
      publishedAt: new Date().toISOString(),
      telegramMessageId: message.message_id,
      price: offer.price,
      url: offer.url,
      title: offer.title,
      store: 'AliExpress',
      source: offer.communitySource || 'aliexpress-official',
      sourceUrl: offer.communitySourceUrl || '',
      communitySignalId: offer.communitySignalId || '',
      status: 'PUBLICADO',
    });
    seenProductIds.add(offer.id);
    if (offer.communitySignalId) {
      consumedSignalIds.add(offer.communitySignalId);
      retrySignals.delete(offer.communitySignalId);
    }
    sent += 1;
  } catch (error) {
    console.warn(`Could not publish AliExpress product ${offer.id}: ${error.message}`);
  }
}

writeJson(STATE_FILE, {
  nextTopic: (Number(state.nextTopic || 0) + topics.length) % ALIEXPRESS_SEARCH_TOPICS.length,
  lastRunAt: new Date().toISOString(),
  lastResult: { qualified: uniqueCandidates.length, published: sent - recovered, recovered },
});
// Keep signals that did not produce the one permitted post (including API
// failures and candidates left behind by the daily cap) in a timed retry,
// rather than incorrectly declaring the whole 24-item batch processed.
for (const offer of uniqueCandidates) {
  if (offer.communitySignalId && !consumedSignalIds.has(offer.communitySignalId)) {
    const sourceSignal = communitySignals.find((signal) => signal.id === offer.communitySignalId);
    if (sourceSignal) retrySignals.set(sourceSignal.id, sourceSignal);
  }
}
// Let the Telegram queue reconciler count actual attempts and apply its
// bounded retry policy; items that merely waited outside this run's batch
// are intentionally absent from this set.
for (const signal of communitySignals) {
  if (signal.queueItemId && attemptedSignalIds.has(signal.id)) consumedSignalIds.add(signal.id);
}
// A verified duplicate is terminal for this source item; do not keep retrying
// it every cycle. The item remains suppressed by the existing 14-day policy.
for (const signal of communitySignals) {
  if (duplicateSignalIds.has(signal.id) || sourceDiagnostics.items[signal.id]?.duplicate === true) {
    consumedSignalIds.add(signal.id);
    retrySignals.delete(signal.id);
  }
}
writeJson(COMMUNITY_STATE_FILE, nextCommunitySignalState(communityState, {
  ...communityDiscovery,
  signals: communitySignals,
  consumedSignalIds: [...consumedSignalIds],
  signalDispositions: Object.fromEntries([...consumedSignalIds].map((id) => [
    id,
    duplicateSignalIds.has(id) || sourceDiagnostics.items[id]?.duplicate === true
      ? 'duplicate'
    : published.some((entry) => entry.communitySignalId === id)
        ? 'published'
        : uniqueCandidates.some(offer=>offer.communitySignalId===id) ? 'candidate'
        : process.env.QUEUE_RELIEF==='true' && candidates.some(offer=>offer.communitySignalId===id) && !sourceDiagnostics.items[id] ? 'filtered' : 'attempted',
  ])),
  retrySignals: [...retrySignals.values()],
}));
writeJson(PUBLISHED_FILE, { published });
console.log(`AliExpress discovery checked ${communitySignals.length} fresh community signal(s), found ${uniqueCandidates.length} publishable candidate(s), attempted ${attempted}, and published ${sent} validated offer(s).${canPublishNow ? '' : ' Publication interval is still active.'}`);
if (!publicationPolicy.allowed) {
  console.log(`AliExpress publication deferred: ${publicationPolicy.reason}; retailer ${publicationPolicy.storeCount || 0}/${publicationPolicy.storeLimit || 0}, editorial slots ${publicationPolicy.publishedToday || 0}/${publicationPolicy.globalLimit || 0}.`);
}
