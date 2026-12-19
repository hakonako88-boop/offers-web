import {brickOnly,routeBrick} from './brick-route.mjs';
import { rotateQueue } from './source-queue-priority.mjs';
import { amazonSearch } from './store-queue.mjs';
import { publicationTurn } from './store-queue.mjs';
import { selectInterestingOffers } from './editorial-interest.mjs';
import { amazonRepostAllowed, amazonRadarNote, SEARCH_TOPICS } from './amazon-offers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {
  AMAZON_MARKETPLACE,
  formatAmazonCaption,
  formatAmazonTelegramCaption,
  normalizeAmazonItem,
  topicsForRun,
} from './amazon-offers.mjs';
import { communityMatchForTitle, discoverCommunitySignals, nextCommunitySignalState } from './community-signals.mjs';
import { createDealImageCard, dealImageCardFilename } from './deal-image-card.mjs';
import { mirrorTelegramMessage } from './telegram-mirror.mjs';
import { filterDuplicateDeals } from './offer-deduplication.mjs';
import { offerReplyMarkup } from './offer-presentation.mjs';
import { publicationAllowance, scheduleBypassEnabled, canCheckAmazonExtra, amazonExtraSlot } from './publication-policy.mjs';
import { offerQuality } from './offer-quality-score.mjs';
import { resolveAmazonAsin, canonicalAmazonAffiliateUrl } from './amazon-review-drafts.mjs';

const ROOT = process.cwd();
const STATE_FILE = path.join(ROOT, 'data', 'amazon-discovery-state.json');
const PUBLISHED_FILE = path.join(ROOT, 'data', 'amazon-publications.json');
const WEB_OFFERS_FILE = path.join(ROOT, 'data', 'offers.json');
const COMMUNITY_STATE_FILE = path.join(ROOT, 'data', 'amazon-community-signal-state.json');
const MAX_POSTS_PER_RUN = 1;
const MAX_PUBLICATION_ATTEMPTS = 8;
const MINIMUM_PUBLICATION_INTERVAL_MS = 8 * 60 * 1000;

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
    credentialId: process.env.AMAZON_CREATOR_CREDENTIAL_ID,
    credentialSecret: process.env.AMAZON_CREATOR_SECRET,
    version: process.env.AMAZON_CREATOR_VERSION,
    partnerTag: process.env.AMAZON_PARTNER_TAG || 'chollos00a-21',
    telegramToken: process.env.TELEGRAM_BOT_TOKEN,
    telegramChannelId: process.env.TELEGRAM_CHANNEL_ID,
  };
}

function missingConfig(config) {
  return Object.entries({
    AMAZON_CREATOR_CREDENTIAL_ID: config.credentialId,
    AMAZON_CREATOR_SECRET: config.credentialSecret,
    AMAZON_PARTNER_TAG: config.partnerTag,
    TELEGRAM_BOT_TOKEN: config.telegramToken,
    TELEGRAM_CHANNEL_ID: config.telegramChannelId,
  }).filter(([, value]) => !value).map(([name]) => name);
}

function tokenEndpoints(version) {
  const endpoints = {
    '3.1': 'https://api.amazon.com/auth/o2/token',
    '3.2': 'https://api.amazon.co.uk/auth/o2/token',
    '3.3': 'https://api.amazon.co.jp/auth/o2/token',
  };
  // La tienda española usa la región europea (3.2). Se conserva la versión
  // configurada como preferencia y se intenta Europa como respaldo: así una
  // versión antigua o ausente no bloquea todas las publicaciones.
  return [...new Set([
    endpoints[String(version || '').trim()],
    endpoints['3.2'],
  ].filter(Boolean))];
}

async function getAmazonAccessToken(config) {
  let lastError = 'unknown authentication error';
  for (const endpoint of tokenEndpoints(config.version)) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: config.credentialId,
        client_secret: config.credentialSecret,
        scope: 'creatorsapi::default',
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.access_token) return data.access_token;
    lastError = data.error_description || data.error || String(response.status);
  }
  throw new Error(`Amazon authentication failed: ${lastError}`);
}

async function searchAmazon(accessToken, config, topic) {
  const exactSource = topic.signal?.source === 'nolodejesescapar';
  const asin = exactSource ? await resolveAmazonAsin(topic.signal.merchantUrl) : topic.watchAsin || '';
  if (exactSource && !asin) throw new Error('NoLo: enlace Amazon sin ASIN verificable; se conserva pendiente.');
  const response = await fetch(`https://creatorsapi.amazon/catalog/v1/${asin ? 'getItems' : 'searchItems'}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json',
      'x-marketplace': AMAZON_MARKETPLACE,
    },
    body: JSON.stringify({
      marketplace: AMAZON_MARKETPLACE,
      partnerTag: config.partnerTag,
      ...(asin ? { itemIds: [asin] } : {
        keywords: topic.keywords,
        searchIndex: topic.searchIndex || 'All',
        condition: 'New',
        itemCount: 10,
      }),
      resources: [
        'images.primary.large',
        'images.primary.medium',
        'itemInfo.title',
        'offersV2.listings.availability',
        'offersV2.listings.condition',
        'offersV2.listings.dealDetails',
        'offersV2.listings.isBuyBoxWinner',
        'offersV2.listings.price',
        'offersV2.listings.type',
      ],
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 429) throw Error('Amazon rate limit (429)');
  if (!response.ok) {
    const detail = data?.errors?.[0]?.message || data?.message || response.status;
    throw new Error(`Amazon search failed: ${detail}`);
  }
  if (asin) return (data.itemsResult?.items || data.itemResult?.items || data.items || [])
    .filter((item) => item.asin === asin)
    .map((item) => ({ ...item, detailPageURL: canonicalAmazonAffiliateUrl(asin, config.partnerTag) }));
  return data.searchResult?.items || [];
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
  const presentationOffer = { ...offer, id: `amazon-${offer.asin}`, store: 'Amazon', storeSlug: 'amazon' };
  const payload = {
    chat_id: routeBrick(offer,config.telegramChannelId),
    caption: formatAmazonTelegramCaption(offer),
    parse_mode: 'HTML',
    reply_markup: offerReplyMarkup(presentationOffer),
  };
  try {
    const card = await createDealImageCard({
      title: offer.title,
      imageUrl: offer.image,
      store: 'Amazon',
      price: offer.price,
      previousPrice: offer.previousPrice,
      discount: offer.discount,
    });
    return telegramPhoto(config.telegramToken, payload, card, dealImageCardFilename('amazon', offer.asin));
  } catch (error) {
    console.warn(`Could not build the branded Amazon image for ${offer.asin}: ${error.message}`);
    return telegram('sendPhoto', config.telegramToken, { ...payload, photo: offer.image });
  }
}

async function mirrorImageForWeb(offer) {
  // Amazon product content remains on Amazon's API-provided URL. We do not
  // create a permanent local copy of its catalogue image.
  return offer.image;
}

async function saveOfferForWeb(offer, message) {
  const existingOffers = readJson(WEB_OFFERS_FILE, []);
  const image = await mirrorImageForWeb(offer);
  const record = {
    ...(brickOnly(offer)?{telegramChannel:'ChollosBrick'}:{}),
    message_id: message.message_id,
    source_product_id: `amazon-${offer.asin}`,
    date: Math.floor(Date.now() / 1000),
    title: offer.title,
    text: formatAmazonCaption(offer),
    amazonRadar: offer.radarNote || undefined,
    image,
    url: offer.url,
    price: offer.price,
    previousPrice: offer.previousPrice,
    store: 'Amazon',
    source: offer.communitySource || 'amazon-creators-api',
    source_url: offer.communitySourceUrl || '',
    category: offer.category,
    description: offer.title,
  };
  const withoutPreviousVersion = existingOffers.filter((entry) => String(entry.source_product_id || '') !== record.source_product_id);
  writeJson(WEB_OFFERS_FILE, [record, ...withoutPreviousVersion]);
}

const config = getConfig();
const missing = missingConfig(config);
if (missing.length) {
  console.log(`Amazon discovery skipped: missing ${missing.join(', ')}`);
  process.exit(0);
}

const state = readJson(STATE_FILE, { nextTopic: 0 });
const communityState = readJson(COMMUNITY_STATE_FILE, { seen: [] });
const publicationState = readJson(PUBLISHED_FILE, { published: [] });
const existingWebOffers = readJson(WEB_OFFERS_FILE, []);
const cutoff = Date.now() - 120 * 24 * 60 * 60 * 1000;
const published = (publicationState.published || []).filter((entry) => Date.parse(entry.publishedAt || '') > cutoff);
const seenAsins = new Set(published.map((entry) => entry.asin));
const watchEnabled = process.env.AMAZON_PRICE_WATCH !== 'false';
const improved = new Set();
const lastPublicationAt = published.reduce((latest, entry) => Math.max(latest, Date.parse(entry.publishedAt || '') || 0), 0);
const canPublishNow = process.env.FORCE_AUTOMATIC_PUBLICATION === 'true'
  || !lastPublicationAt
  || (Date.now() - lastPublicationAt) >= MINIMUM_PUBLICATION_INTERVAL_MS;
let publicationPolicy = publicationAllowance({ store: 'Amazon', offers: existingWebOffers, bypass: scheduleBypassEnabled() });
const canCheckCommunitySignals = canPublishNow && publicationPolicy.allowed;
let checkExtra = canPublishNow && canCheckAmazonExtra(publicationPolicy);
const publishedAmazonSignalIds = new Set(published.map((entry) => entry.communitySignalId).filter(Boolean));
const communityStateForDiscovery = {
  ...communityState,
  // Previous syncs marked Nolo posts as consumed even when Amazon's API
  // denied access. Reopen recent source signals without duplicating published
  // products so they can resume automatically once the API is usable.
  seen: (communityState.seen || []).filter((entry) => !entry.id.startsWith('nolodejesescapar:') || publishedAmazonSignalIds.has(entry.id)),
};
const communityDiscovery = await discoverCommunitySignals({ state: communityStateForDiscovery, includeAmazon: true });
const selectedSources = new Map();
const amazonSignals = [];
const amazonQueue = communityDiscovery.signals.filter(x => x.sourceStore === 'Amazon' && x.terms.length >= 2);
for (const signal of rotateQueue(amazonQueue, communityState, [], process.env.SMART_QUEUE !== 'false')) {
  const signalAllowance = signal.source === 'nolodejesescapar'
    ? publicationAllowance({ store: signal.sourceStore, offers: existingWebOffers, source: signal.source })
    : publicationPolicy;
  if (!signalAllowance.allowed && !(checkExtra && signalAllowance === publicationPolicy)) continue;
  const sourceSelections = selectedSources.get(signal.source) || 0;
  const sourceLimit = signal.source === 'nolodejesescapar' ? 4 : 1;
  if (signal.sourceStore !== 'Amazon' || signal.terms.length < 2 || (!signal.queueItemId && sourceSelections >= sourceLimit)) continue;
  amazonSignals.push(signal);
  if (!signal.queueItemId) selectedSources.set(signal.source, sourceSelections + 1);
  if (amazonSignals.length >= (process.env.TELEGRAM_SOURCE_QUEUE_MODE === 'true' ? 18 : 8)) break;
}
const topics = amazonSignals.length
  ? amazonSignals.map((signal) => ({ keywords: signal.searchQuery, searchIndex: 'All', category: signal.category, signal }))
  : [];
// Keep searching independently even when the channel queue is busy.
const discoveryCount = !canCheckCommunitySignals ? 0 : !amazonSignals.length ? 2
  : watchEnabled && Number(state.discoveryTurn || 0) === 0 ? 1 : 0;
topics.push(...topicsForRun(Number(state.nextTopic || 0), discoveryCount));
const candidates = [];
const watchList = [...seenAsins].filter(asin => /^[A-Z0-9]{10}$/.test(asin));
const watchAsin = watchList[(state.watchCursor || 0) % watchList.length];
const watching = watchEnabled && canCheckCommunitySignals && Boolean(watchAsin);
if (watching) topics.push({ watchAsin, keywords: watchAsin,
  category: existingWebOffers.find(row => row.source_product_id === 'amazon-' + watchAsin)?.category || 'Otros' });
const searchErrors = [];
const consumedSignalIds = new Set();
const duplicateSignalIds = new Set();
const retrySignals = new Map(amazonSignals.map((signal) => [signal.id, signal]));
const queueChecks = {};

let accessToken = '';
try {
  accessToken = await getAmazonAccessToken(config);
} catch (error) {
  searchErrors.push(error instanceof Error ? error.message : 'Amazon authentication failed');
}

if (accessToken) {
  const search = amazonSearch();
  for (const topic of topics) {
    try {
      const items = await search(() => searchAmazon(accessToken, config, topic));
      if (topic.signal?.queueItemId) queueChecks[topic.signal.queueItemId] = {
        checkedAt: new Date().toISOString(), status: 'unmatched',
        reason: items.length ? 'Ningún resultado superó la verificación de producto y oferta' : 'Amazon no devolvió productos para esta consulta',
      };
      for (const item of items) {
        const selectedSource = topic.signal?.source === 'nolodejesescapar';
        let offer = normalizeAmazonItem(item, topic.category, { selectedSource });
        if (offer && topic.signal) {
          const match = selectedSource ? { score: 0 } : communityMatchForTitle(offer.title, [topic.signal]);
          offer = match ? {
            ...offer,
            score: offer.score + 1_000 + match.score,
            communitySignalId: topic.signal.id,
            communitySource: topic.signal.source,
            communitySourceUrl: topic.signal.sourceUrl,
          } : null;
        }
        const repeat = offer && seenAsins.has(offer.asin);
        const better = repeat && watchEnabled && amazonRepostAllowed(offer, published)
          && existingWebOffers.filter(row => row.source_product_id === 'amazon-' + offer.asin)
            .every(row => amazonRepostAllowed(offer, [{asin:offer.asin,price:row.price,
              publishedAt:new Date(Number(row.date)*1000).toUTCString()}]));
        if (repeat && !better && topic.signal) {
          duplicateSignalIds.add(topic.signal.id);
          const check = queueChecks[topic.signal.queueItemId];
          if (check?.status === 'unmatched') check.status = 'duplicate';
        } else if (offer && (!repeat || better)) {
          if (better) {
            improved.add(offer.asin);
            offer.radarNote = amazonRadarNote(offer, published);
          }
          candidates.push({ ...offer, checkedAt: new Date().toISOString() });
          if (topic.signal?.queueItemId) queueChecks[topic.signal.queueItemId].status = 'candidate';
        }
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Amazon search failed';
      searchErrors.push(detail);
      console.warn(detail);
      if (/rate limit|429|TooManyRequests/i.test(detail)) {
        console.warn('::warning::Amazon ha limitado las consultas. Se pausa la búsqueda hasta el siguiente turno.');
        break;
      }
      if (/eligibility requirements/i.test(detail)) break;
    }
  }
}

await publicationTurn(WEB_OFFERS_FILE, existingWebOffers);
publicationPolicy = publicationAllowance({ store: 'Amazon', offers: existingWebOffers, bypass: scheduleBypassEnabled() });
checkExtra = canPublishNow && canCheckAmazonExtra(publicationPolicy);
const hasPublishableNoloSignal = candidates.some((offer) => offer.communitySource === 'nolodejesescapar');
const eligible = canPublishNow && (publicationPolicy.allowed || checkExtra || hasPublishableNoloSignal);
const byAsin = new Map();
for (const offer of eligible ? selectInterestingOffers(candidates) : []) {
  const prior = byAsin.get(offer.asin);
  if (!prior || offer.priceAmount < prior.priceAmount) byAsin.set(offer.asin, offer);
}
const uniqueCandidates = filterDuplicateDeals([...byAsin.values()].filter(offer => {
  const protectedRows = improved.has(offer.asin)
    ? existingWebOffers.filter(row => row.source_product_id !== 'amazon-' + offer.asin)
    : existingWebOffers;
  return filterDuplicateDeals([offer], protectedRows).length &&
    offerQuality({ ...offer, date: Math.floor(Date.now() / 1000) }).publishable;
}));

let sent = 0;
let attempted = 0;
for (const offer of uniqueCandidates.slice(0, MAX_PUBLICATION_ATTEMPTS)) {
  const offerAllowance = offer.communitySource === 'nolodejesescapar'
    ? publicationAllowance({ store: 'Amazon', offers: existingWebOffers, source: offer.communitySource })
    : publicationPolicy;
  const extra = offerAllowance === publicationPolicy && amazonExtraSlot(offerAllowance, offer);
  if (!offerAllowance.allowed && !extra) continue;
  if (sent >= Math.min(MAX_POSTS_PER_RUN, extra ? 1 : offerAllowance.remaining)) break;
  attempted += 1;
  try {
    const message = await publishOffer(config, offer);
    if(!brickOnly(offer))await mirrorTelegramMessage({
      token: config.telegramToken,
      sourceChatId: config.telegramChannelId,
      message,
      replyMarkup: offerReplyMarkup({ ...offer, id: `amazon-${offer.asin}`, store: 'Amazon', storeSlug: 'amazon' }),
    });
    await saveOfferForWeb(offer, message);
    published.push({
      asin: offer.asin,
      publishedAt: new Date().toISOString(),
      telegramMessageId: message.message_id,
      price: offer.price,
      url: offer.url,
      source: offer.communitySource || 'amazon-creators-api',
      sourceUrl: offer.communitySourceUrl || '',
      communitySignalId: offer.communitySignalId || '',
    });
    seenAsins.add(offer.asin);
    if (offer.communitySignalId) {
      consumedSignalIds.add(offer.communitySignalId);
      retrySignals.delete(offer.communitySignalId);
    }
    sent += 1;
  } catch (error) {
    console.warn(`Could not publish ${offer.asin}: ${error.message}`);
  }
}

writeJson(STATE_FILE, {
  watchCursor: watching ? ((state.watchCursor || 0) + 1) % watchList.length : state.watchCursor || 0,
  nextTopic: (Number(state.nextTopic || 0) + discoveryCount) % SEARCH_TOPICS.length,
  discoveryTurn: canCheckCommunitySignals ? (Number(state.discoveryTurn || 0) + 1) % 3 : state.discoveryTurn || 0,
  lastRunAt: new Date().toISOString(),
  lastResult: { qualified: uniqueCandidates.length, published: sent },
  rateLimited: searchErrors.some(reason => /rate limit|429|TooManyRequests/i.test(reason)),
  lastError: searchErrors[0] || '',
});
writeJson(PUBLISHED_FILE, { published });
for (const offer of uniqueCandidates) {
  if (offer.communitySignalId && !consumedSignalIds.has(offer.communitySignalId)) {
    const sourceSignal = amazonSignals.find((signal) => signal.id === offer.communitySignalId);
    if (sourceSignal) retrySignals.set(sourceSignal.id, sourceSignal);
  }
}
for (const signal of amazonSignals) {
  if (duplicateSignalIds.has(signal.id)) {
    consumedSignalIds.add(signal.id);
    retrySignals.delete(signal.id);
  }
}
writeJson(COMMUNITY_STATE_FILE, { ...nextCommunitySignalState(communityState, {
  ...communityDiscovery,
  signals: amazonSignals,
  consumedSignalIds: [...consumedSignalIds],
  signalDispositions: Object.fromEntries([...consumedSignalIds].map((id) => [
    id,
    duplicateSignalIds.has(id)
      ? 'duplicate'
      : published.some((entry) => entry.communitySignalId === id)
        ? 'published'
        : 'attempted',
  ])),
  retrySignals: [...retrySignals.values()],
}), queueChecks });
console.log(`Amazon discovery checked ${topics.map((topic) => topic.keywords).join(', ')}, found ${uniqueCandidates.length} publishable candidate(s), attempted ${attempted}, and published ${sent} offer(s).${searchErrors.length ? ` Source warning: ${searchErrors[0]}` : ''}`);
