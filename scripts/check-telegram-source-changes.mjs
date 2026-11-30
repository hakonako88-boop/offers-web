import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  ALIEXPRESS_RETRY_POLICY,
  isSourceItemReady,
  retryableAliExpressQueueCount,
} from './source-retry-policy.mjs';
import { COMMUNITY_SOURCES, fetchRecentWordPressPosts, parseWordPressSignals } from './community-signals.mjs';
import { publicationAllowance } from './publication-policy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES_PATH = path.join(ROOT, 'data', 'telegram-source-channels.json');
const STATE_PATH = path.join(ROOT, 'data', 'telegram-channel-checkpoints.json');
const QUEUE_PATH = path.join(ROOT, 'data', 'telegram-source-queue.json');
const COMMUNITY_STATE_PATH = path.join(ROOT, 'data', 'community-signal-state.json');
const AMAZON_COMMUNITY_STATE_PATH = path.join(ROOT, 'data', 'amazon-community-signal-state.json');
const MIRAVIA_STATE_PATH = path.join(ROOT, 'data', 'miravia-discovery-state.json');
const AWIN_STATE_PATH = path.join(ROOT, 'data', 'awin-retailers-discovery-state.json');
const ALIEXPRESS_PUBLICATIONS_PATH = path.join(ROOT, 'data', 'aliexpress-publications.json');
const AMAZON_PUBLICATIONS_PATH = path.join(ROOT, 'data', 'amazon-publications.json');
const MIRAVIA_PUBLICATIONS_PATH = path.join(ROOT, 'data', 'miravia-publications.json');
const AWIN_PUBLICATIONS_PATH = path.join(ROOT, 'data', 'awin-retailers-publications.json');
const WEB_OFFERS_PATH = path.join(ROOT, 'data', 'offers.json');
// Leave enough time to drain the complete 100-post WordPress page even when
// the daily publishing cap or a retailer API is temporarily unavailable.
// Each candidate is rechecked against the current retailer feed before send.
const NOLO_SIGNAL_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_HISTORY_PAGES = 8;
const MAX_QUEUE_ITEMS = 1_000;
export function retainSourceQueueItems(items = [], completedLimit = MAX_QUEUE_ITEMS) {
  const ordered = [...items].sort((left, right) => Date.parse(left.createdAt || '') - Date.parse(right.createdAt || ''));
  // A fixed tail previously discarded unverified offers once 1,000 old
  // rejections accumulated. Never silently evict work that is still pending.
  const completed = ordered.filter((item) => item.status !== 'pending').slice(-completedLimit);
  return [...ordered.filter((item) => item.status === 'pending'), ...completed]
    .sort((left, right) => Date.parse(left.createdAt || '') - Date.parse(right.createdAt || ''));
}
export function retryableQueueCount(items = [], now = new Date()) {
  return retryableAliExpressQueueCount(items, now);
}

export function publisherDispatchDecision({ changedChannels = [], pendingCount = 0, retryableCount = 0, now = new Date() } = {}) {
  const workAvailable = changedChannels.length > 0 || pendingCount > 0 || retryableCount > 0;
  return {
    // A public source post is time-sensitive.  The user explicitly wants a
    // verified offer to be processed when it appears, not held until an
    // editorial time slot.  Per-run limits and duplicate checks still apply
    // downstream, so this does not turn a burst into uncontrolled posting.
    dispatch: workAvailable,
    workAvailable,
    reason: !workAvailable ? 'empty-queue' : 'new-or-pending-source-offer',
    // Kept as diagnostic context for callers that used to inspect `window`.
    window: { allowed: workAvailable, reason: workAvailable ? 'immediate-source-publication' : 'empty-queue', checkedAt: now.toISOString() },
  };
}

export function channelUsername(url) {
  const match = String(url || '').match(/^https?:\/\/(?:www\.)?t\.me\/(?:s\/)?([A-Za-z0-9_]+)/iu);
  return match?.[1] || null;
}

export function latestPublicMessageId(html, username) {
  const escaped = String(username).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const matches = [...String(html).matchAll(new RegExp(`data-post=["']${escaped}\\/(\\d+)["']`, 'giu'))];
  const ids = matches.map((match) => Number(match[1])).filter(Number.isSafeInteger);
  return ids.length ? Math.max(...ids) : null;
}

function decodeHtml(value = '') {
  return String(value)
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&amp;/giu, '&')
    .replace(/&quot;/giu, '"')
    .replace(/&#0*39;|&apos;/giu, "'")
    .replace(/&#x2F;/giu, '/')
    .replace(/&#x3A;/giu, ':')
    .replace(/&nbsp;/giu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function storeForUrl(value = '', context = '', configuredStore = '') {
  try {
    const url = new URL(decodeHtml(value));
    const host = url.hostname.toLowerCase();
    // Telegram wraps both the product button and the post image in anchors.
    // A JPG/PNG/WebP is an asset, never a merchant destination.
    if (/\.(?:avif|gif|jpe?g|png|webp)(?:$|[?#])/iu.test(url.pathname)) return '';
    if (host === 'amazon.es' || host.endsWith('.amazon.es') || host === 'amzn.to' || host === 'link.amazon') return 'Amazon';
    if (host === 'aliexpress.com' || host.endsWith('.aliexpress.com')) return 'AliExpress';
    if (host === 'miravia.es' || host.endsWith('.miravia.es') || host === 'awin1.com' || host.endsWith('.awin1.com')) return 'Miravia';
    if ((host === 'chz.to' || host === 'cholloschina.com' || host.endsWith('.cholloschina.com'))
      && String(configuredStore).toLowerCase() === 'aliexpress') return 'AliExpress';
    if ((host === 'tidd.ly' || host.endsWith('.tidd.ly')) && /miravia/iu.test(context)) return 'Miravia';
    if (host === 'ift.tt') {
      if (/amazon/iu.test(context)) return 'Amazon';
      if (/aliexpress/iu.test(context)) return 'AliExpress';
      if (/miravia/iu.test(context)) return 'Miravia';
    }
  } catch {
    return '';
  }
  return '';
}

export function isPromotionalSourcePost(source = {}, text = '') {
  const value = decodeHtml(text);
  if (!value) return false;
  const universalPromotion = /(?:‼️\s*LO MEJOR DE TELEGRAM|administraci[oó]n de\s+@labotonera_bot)/iu;
  const ofertosChannelList = /(?:🔥\s*NUESTROS CANALES|s[ií]guenos en nuestros canales|La Casa del Chollo\s+3⃣|3X2 Promociones[\s\S]*Ofertas Comida[\s\S]*Chollos Hogar)/iu;
  return universalPromotion.test(value)
    || (source.id === 'telegram-ofertos' && ofertosChannelList.test(value));
}

export function cleanSourceProductText(source = {}, text = '') {
  let value = decodeHtml(text);
  if (source.id === 'telegram-ofertos') {
    value = value
      .replace(/\s*📉\s*Evoluci[oó]n de Precio[\s\S]*?(?=(?:Únete a mi equipo|Te aviso cuando)|$)/giu, ' ')
      .replace(/\s*Únete a mi equipo de AliExpress[\s\S]*$/iu, '')
      .replace(/\s*Te aviso cuando baje el precio[\s\S]*$/iu, '');
  }
  return value.replace(/\s+/gu, ' ').trim();
}

export function parseTelegramPublicMessages(source, html) {
  const page = String(html || '');
  const starts = [...page.matchAll(/<div[^>]+class=["'][^"']*tgme_widget_message_wrap/giu)]
    .map((match) => match.index)
    .filter(Number.isInteger);
  const messages = [];
  for (let index = 0; index < starts.length; index += 1) {
    const block = page.slice(starts[index], starts[index + 1] ?? page.length);
    const post = decodeHtml(block.match(/\bdata-post=["']([^"']+)["']/iu)?.[1] || '');
    const messageId = Number(post.split('/').at(-1));
    if (!Number.isSafeInteger(messageId)) continue;
    const textHtml = block.match(/<div[^>]+class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/iu)?.[1] || '';
    const rawText = decodeHtml(textHtml);
    const text = cleanSourceProductText(source, rawText);
    const publishedAt = decodeHtml(block.match(/<time[^>]+datetime=["']([^"']+)["']/iu)?.[1] || '');
    const sourceImageUrl = decodeHtml(
      block.match(/tgme_widget_message_photo_wrap[^>]+background-image\s*:\s*url\(["']([^"']+)["']\)/iu)?.[1] || '',
    );
    const links = [...block.matchAll(/\bhref=["']([^"']+)["']/giu)]
      .map((match) => decodeHtml(match[1]))
      .map((url) => ({ url, store: storeForUrl(url, text, source.store) }))
      .filter((entry) => entry.store);
    messages.push({
      messageId,
      text,
      publishedAt,
      sourceImageUrl,
      links: [...new Map(links.map((entry) => [entry.url, entry])).values()],
      blocked: isPromotionalSourcePost(source, rawText),
    });
  }
  // Channels often add the same coupon/campaign button to every post. It is
  // not the advertised product and would otherwise create one false queue
  // item per message. Direct catalogue URLs remain eligible even if repeated.
  const appearances = new Map();
  for (const message of messages) {
    for (const link of message.links) appearances.set(link.url, (appearances.get(link.url) || 0) + 1);
  }
  for (const message of messages) {
    message.links = message.links.filter((link) => {
      if ((appearances.get(link.url) || 0) < 3) return true;
      return /\/(?:dp|gp\/product)\/[A-Z0-9]{10}(?:[/?]|$)|\/item\/\d+\.html/iu.test(link.url);
    });
  }
  return messages.sort((left, right) => left.messageId - right.messageId);
}

export function compareCheckpoint(previousId, currentId) {
  if (!Number.isSafeInteger(currentId)) return { changed: false, nextId: previousId ?? null };
  if (!Number.isSafeInteger(previousId)) return { changed: false, nextId: currentId };
  return { changed: currentId > previousId, nextId: Math.max(previousId, currentId) };
}

export async function latestNoloPostId({ fetchImpl = fetch } = {}) {
  const response = await fetchImpl('https://nolodejesescapar.com/wp-json/wp/v2/posts?per_page=1&orderby=date&order=desc', {
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; ChollosAlDiaSourceMonitor/2.0; +https://chollosaldia.com)',
      accept: 'application/json',
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`NoLoDejesEscapar respondió HTTP ${response.status}`);
  const posts = await response.json();
  const id = Number(Array.isArray(posts) ? posts[0]?.id : 0);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('No se encontró la última publicación de NoLoDejesEscapar');
  return id;
}

export async function recentNoloPosts({ fetchImpl = fetch } = {}) {
  return fetchRecentWordPressPosts({ fetchImpl });
}

export function noloHasPublishableBacklog({
  posts = [],
  communityState = {},
  amazonCommunityState = {},
  miraviaState = {},
  awinState = {},
  publications = [],
  offers = [],
  now = new Date(),
} = {}) {
  const source = COMMUNITY_SOURCES.find((entry) => entry.id === 'nolodejesescapar');
  const signals = parseWordPressSignals(source, posts, 500);
  const publishedSignals = new Set(publications.map((entry) => entry.communitySignalId).filter(Boolean));
  const terminalSeenSignals = [communityState, amazonCommunityState]
    .flatMap((state) => state.seen || [])
    .filter((entry) => ['published', 'duplicate'].includes(entry.disposition))
    .map((entry) => entry.id);
  const resolvedSignals = new Set([...publishedSignals, ...terminalSeenSignals]);
  const retryAfter = {
    ...(communityState.retryAfter || {}),
    ...(amazonCommunityState.retryAfter || {}),
    ...(miraviaState.signalRetryAfter || {}),
    ...(awinState.noloSignalRetryAfter || {}),
  };
  const supportedStores = new Set(['AliExpress', 'Amazon', 'Miravia', 'PcComponentes', 'El Corte Inglés', 'Xiaomi']);

  return signals.some((signal) => {
    const publishedAt = Date.parse(signal.publishedAt || '');
    if (!supportedStores.has(signal.sourceStore)
      || !Number.isFinite(publishedAt)
      || publishedAt < now.getTime() - NOLO_SIGNAL_MAX_AGE_MS
      || resolvedSignals.has(signal.id)
      || Date.parse(retryAfter[signal.id] || '') > now.getTime()) return false;
    return publicationAllowance({ store: signal.sourceStore, offers, now, source: signal.source }).allowed;
  });
}

export function noloHasInitialOrNewPost(previousId, currentId) {
  return !Number.isSafeInteger(previousId) || (Number.isSafeInteger(currentId) && currentId > previousId);
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function writeOutput(name, value) {
  if (!process.env.GITHUB_OUTPUT) return;
  await fs.appendFile(process.env.GITHUB_OUTPUT, `${name}=${value}\n`, 'utf8');
}

export function sourceMessagesToQueue(source, messages, previousId, now = new Date()) {
  if (Number.isSafeInteger(previousId)) return messages.filter(entry => entry.messageId > previousId ||
    (source.singleProductOnly && primaryWithAlternative(entry) && Date.parse(entry.publishedAt)<=now.getTime() && Date.parse(entry.publishedAt)>=now.getTime()-2*3600000));
  // Only an explicitly configured new source may import a bounded recent
  // preview. Other channels still initialize without reposting their history.
  const hours = Math.min(24, Math.max(0, Number(source.initialLookbackHours) || 0));
  if (!hours) return [];
  return messages.filter(entry => {
    const stamp = Date.parse(entry.publishedAt || '');
    return Number.isFinite(stamp) && stamp <= now.getTime() && stamp >= now.getTime() - hours * 3600000;
  }).slice(-30);
}

export function primaryWithAlternative(message) {
  if(message.links?.length!==2 || message.links[0].store!==message.links[1].store)return false;
  const main=message.text?.match(/\bEnlace:\s*(https?:\/\/\S+)/iu)?.[1];
  const alt=message.text?.match(/\bAlternativa:\s*(https?:\/\/\S+)/iu)?.[1];
  return main===message.links[0].url && alt===message.links[1].url;
}
export async function checkTelegramSources({ fetchImpl = fetch, now = new Date() } = {}) {
  const sourceConfig = await readJson(SOURCES_PATH, { channels: [] });
  const oldState = await readJson(STATE_PATH, { version: 1, channels: {} });
  const oldQueue = await readJson(QUEUE_PATH, { version: 1, items: [] });
  const communityState = await readJson(COMMUNITY_STATE_PATH, { seen: [], retryAfter: {} });
  const amazonCommunityState = await readJson(AMAZON_COMMUNITY_STATE_PATH, { seen: [], retryAfter: {} });
  const miraviaState = await readJson(MIRAVIA_STATE_PATH, { signalRetryAfter: {} });
  const awinState = await readJson(AWIN_STATE_PATH, { noloSignalRetryAfter: {} });
  const aliPublications = await readJson(ALIEXPRESS_PUBLICATIONS_PATH, { published: [] });
  const amazonPublications = await readJson(AMAZON_PUBLICATIONS_PATH, { published: [] });
  const miraviaPublications = await readJson(MIRAVIA_PUBLICATIONS_PATH, { published: [] });
  const awinPublications = await readJson(AWIN_PUBLICATIONS_PATH, { published: [] });
  const offers = await readJson(WEB_OFFERS_PATH, []);
  const nextChannels = { ...(oldState.channels || {}) };
  const queueItems = new Map((oldQueue.items || []).map((item) => [item.id, item]));
  const changedChannels = [];
  const errors = [];
  let stateChanged = false;

  for (const source of sourceConfig.channels || []) {
    const username = channelUsername(source.url);
    if (!username) {
      errors.push(`${source.id}: URL no válida`);
      continue;
    }

    try {
      const previousId = Number(nextChannels[source.id]?.lastPostId);
      const fetchedMessages = new Map();
      let before = null;
      let currentId = null;
      for (let pageNumber = 0; pageNumber < MAX_HISTORY_PAGES; pageNumber += 1) {
        const pageUrl = `https://t.me/s/${username}${before ? `?before=${before}` : ''}`;
        const response = await fetchImpl(pageUrl, {
          headers: {
            'user-agent': 'Mozilla/5.0 (compatible; ChollosAlDiaSourceMonitor/2.0; +https://chollosaldia.com)',
            'accept-language': 'es-ES,es;q=0.9',
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const html = await response.text();
        const messages = parseTelegramPublicMessages(source, html);
        if (!messages.length) throw new Error('no se encontró ningún mensaje público');
        for (const message of messages) fetchedMessages.set(message.messageId, message);
        const pageMax = Math.max(...messages.map((message) => message.messageId));
        const pageMin = Math.min(...messages.map((message) => message.messageId));
        if (!Number.isSafeInteger(currentId)) currentId = pageMax;
        if (!Number.isSafeInteger(previousId) || pageMin <= previousId + 1) break;
        before = pageMin;
      }
      if (!Number.isSafeInteger(currentId)) throw new Error('no se encontró ningún mensaje público');
      const comparison = compareCheckpoint(previousId, currentId);
      if (comparison.changed) changedChannels.push(source.id);
      {
        for (const message of sourceMessagesToQueue(source, [...fetchedMessages.values()], previousId, now)) {
          const sourceUrl = `https://t.me/${username}/${message.messageId}`;
          // Product-only sources still advance their checkpoint for channel
          // lists and self-promotion, but those posts never enter the queue.
          if (message.blocked || (source.productOnly && !message.links.length)) continue;
          const links=source.singleProductOnly && primaryWithAlternative(message)?message.links.slice(0,1):message.links;
          if (source.singleProductOnly && links.length !== 1) continue;
          if (!message.links.length) {
            const id = `${source.id}:${message.messageId}:ignored`;
            if (!queueItems.has(id)) queueItems.set(id, {
              id, source: source.id, username, messageId: message.messageId, sourceUrl,
              publishedAt: message.publishedAt || new Date().toISOString(), text: message.text,
              sourceImageUrl: message.sourceImageUrl || '',
              store: 'Otra', merchantUrl: '', status: 'ignored', reason: 'Sin enlace compatible de Amazon, AliExpress o Miravia',
              attempts: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
            });
          }
          links.forEach((link, linkIndex) => {
            const id = `${source.id}:${message.messageId}:${link.store.toLowerCase()}:${linkIndex}`;
            if (!queueItems.has(id)) queueItems.set(id, {
              id, source: source.id, username, messageId: message.messageId, sourceUrl,
              publishedAt: message.publishedAt || new Date().toISOString(), text: message.text,
              sourceImageUrl: message.sourceImageUrl || '',
              store: link.store, merchantUrl: link.url, status: 'pending', reason: '',
              sourceWeight: Number(source.weight) || 20, priority: Boolean(source.priority),
              attempts: 0,
              ...(link.store === 'AliExpress' ? { retryPolicyVersion: ALIEXPRESS_RETRY_POLICY } : {}),
              createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
            });
          });
        }
      }
      if (!nextChannels[source.id] || comparison.nextId !== previousId) {
        nextChannels[source.id] = {
          username,
          lastPostId: comparison.nextId,
          advancedAt: new Date().toISOString(),
        };
        stateChanged = true;
      }
    } catch (error) {
      errors.push(`${source.id}: ${error.message}`);
    }
  }

  // NoLoDejesEscapar is polled on the same clock as Telegram. A new public
  // WordPress post wakes the existing retailer pipeline, which scans the
  // rolling seven-day feed and validates each product via the retailer.
  try {
    const sourceId = 'nolodejesescapar';
    const previousId = Number(nextChannels[sourceId]?.lastPostId);
    const noloPosts = await recentNoloPosts({ fetchImpl });
    const currentId = Number(noloPosts[0]?.id);
    if (!Number.isSafeInteger(currentId) || currentId <= 0) throw new Error('No se encontró la última publicación de NoLoDejesEscapar');
    const comparison = compareCheckpoint(previousId, currentId);
    // On first installation, trigger one catch-up scan. Discovery itself
    // limits NoLoDejesEscapar signals to the rolling seven-day window, not an
    // unbounded historical backlog. Prices are revalidated by the shop feed.
    if (noloHasInitialOrNewPost(previousId, currentId)) changedChannels.push(sourceId);
    if (noloHasPublishableBacklog({
      posts: noloPosts,
      communityState,
      amazonCommunityState,
      miraviaState,
      awinState,
      publications: [
        ...(aliPublications.published || []),
        ...(amazonPublications.published || []),
        ...(miraviaPublications.published || []),
        ...(awinPublications.published || []),
      ],
      offers,
      now,
    })) changedChannels.push(`${sourceId}-backlog`);
    if (!Number.isSafeInteger(previousId) || comparison.nextId !== previousId) {
      nextChannels[sourceId] = { lastPostId: comparison.nextId, advancedAt: new Date().toISOString() };
      stateChanged = true;
    }
  } catch (error) {
    errors.push(`nolodejesescapar: ${error.message}`);
  }

  const persistedState = {
    version: 1,
    channels: nextChannels,
  };
  const persistedQueue = {
    version: 1,
    items: retainSourceQueueItems([...queueItems.values()]),
  };
  const queueChanged = JSON.stringify(persistedQueue) !== JSON.stringify(oldQueue);
  if (stateChanged) {
    await fs.writeFile(STATE_PATH, `${JSON.stringify(persistedState, null, 2)}\n`, 'utf8');
  }
  if (queueChanged) await fs.writeFile(QUEUE_PATH, `${JSON.stringify(persistedQueue, null, 2)}\n`, 'utf8');
  const totalPendingCount = persistedQueue.items.filter((item) => item.status === 'pending').length;
  const pendingCount = persistedQueue.items.filter((item) => isSourceItemReady(item, now)).length;
  const retryableCount = retryableQueueCount(persistedQueue.items, now);
  const dispatchDecision = publisherDispatchDecision({ changedChannels, pendingCount, retryableCount, now });
  // A repaired resolver must get a chance to reopen and process older failed
  // links even when the source channel has not posted another message.
  await writeOutput('changed', dispatchDecision.dispatch ? 'true' : 'false');
  await writeOutput('dispatch_reason', dispatchDecision.reason);
  await writeOutput('channels', changedChannels.join(','));
  await writeOutput('errors', String(errors.length));
  await writeOutput('pending', String(pendingCount));
  await writeOutput('pending_total', String(totalPendingCount));
  await writeOutput('retryable', String(retryableCount));
  return { ...persistedState, queue: persistedQueue, changedChannels, errors, stateChanged: stateChanged || queueChanged, pendingCount, totalPendingCount, retryableCount, dispatchDecision };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await checkTelegramSources();
  console.log(result.changedChannels.length
    ? `Novedades: ${result.changedChannels.join(', ')}`
    : 'Sin publicaciones nuevas en los canales vigilados.');
  console.log(`Cola preparada: ${result.pendingCount}; total pendiente: ${result.totalPendingCount}.`);
  console.log(result.dispatchDecision.dispatch
    ? 'Publicador activado: hay ofertas nuevas o pendientes.'
    : `Publicador en espera: ${result.dispatchDecision.reason}.`);
  if (result.retryableCount) console.log(`Reintentos por reparación: ${result.retryableCount}.`);
  if (result.errors.length) console.warn(`Avisos: ${result.errors.join(' | ')}`);
}
