import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { isSourceItemReady, isRecentSourceItem } from './source-retry-policy.mjs';
import { outboundOfferLinkFromHtml } from './link-offer-extractor.mjs';

const USER_AGENT = 'ChollosAlDiaBot/1.0 (+https://chollosaldia.com/aviso-legal)';
const MAX_SIGNAL_AGE_MS = 48 * 60 * 60 * 1000;
const MAX_NOLO_SIGNAL_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MICHOLLO_REFRESH_MS = 6 * 60 * 60 * 1000;

function telegramChannelSources() {
  try {
    const file = new URL('../data/telegram-source-channels.json', import.meta.url);
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return (parsed.channels || []).map((entry, index) => {
      const username = String(entry.username || entry.url || '')
        .replace(/^https?:\/\/(?:www\.)?t\.me\/(?:s\/)?/iu, '')
        .replace(/^@/u, '')
        .split(/[/?#]/u)[0]
        .trim();
      return {
        id: String(entry.id || `telegram-${username || index + 1}`),
        kind: 'telegram-public',
        username,
        url: username ? `https://t.me/s/${username}` : '',
        merchant: String(entry.store || ''),
        weight: Math.max(1, Math.min(40, Number(entry.weight) || 20)),
      };
    }).filter((source) => /^[a-z0-9_]{5,}$/iu.test(source.username));
  } catch {
    return [];
  }
}

export const COMMUNITY_SOURCES = [
  {
    id: 'chollometro-subiendo',
    kind: 'rss',
    url: 'https://www.chollometro.com/rss/subiendo',
    weight: 38,
    minHeat: 150,
    limit: 40,
  },
  { id: 'michollo', kind: 'sitemap', url: 'https://michollo.com/assets/sitemap-chollos-0.xml.gz', weight: 30 },
  { id: 'nolodejesescapar', kind: 'wordpress', url: 'https://nolodejesescapar.com/wp-json/wp/v2/posts?per_page=100&orderby=date&order=desc&_embed=1', weight: 48, limit: 500 },
  ...telegramChannelSources(),
];

const STOP_WORDS = new Set([
  'amazon', 'aliexpress', 'chollo', 'chollazo', 'oferta', 'oferton', 'rebaja', 'descuento', 'precio', 'preciazo', 'gratis',
  'para', 'con', 'por', 'desde', 'solo', 'esta', 'este', 'del', 'las', 'los', 'una', 'unos', 'pack', 'nuevo', 'nueva',
  'juego', 'producto', 'mejor', 'mejores', 'envio', 'oficial', 'calidad', 'edition', 'version', 'modelo', 'color',
]);

function cleanText(value = '') {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function normalise(value = '') {
  return cleanText(value)
    .toLocaleLowerCase('es-ES')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

function xmlField(xml, name) {
  return cleanText(xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i'))?.[1] || '');
}

function categoryFor(value = '') {
  const text = normalise(value);
  if (/gaming|videojuego|consola|raton|teclado/.test(text)) return 'Videojuegos';
  if (/juguete|lego|muneco|nino|infantil/.test(text)) return 'Juguetes';
  if (/herramienta|bricolaje|taladro|destornillador|sierra/.test(text)) return 'Bricolaje';
  if (/cafetera|freidora|cocina|aspirador|limpieza|hogar/.test(text)) return 'Hogar';
  if (/reloj|zapatilla|ropa|mochila|bolso/.test(text)) return 'Moda';
  return 'Tecnología';
}

function sourceStore(value = '') {
  const text = normalise(value);
  // Prefer the actual destination/network advertiser over product-brand
  // words in the title (e.g. a Xiaomi laptop sold by PcComponentes).
  try {
    const url = new URL(String(value).match(/https?:\/\/[^\s"'<>]+/iu)?.[0] || '');
    const host = url.hostname.toLowerCase();
    if (host === 'amazon.es' || host.endsWith('.amazon.es') || host === 'amzn.to' || host === 'link.amazon') return 'Amazon';
    if (host === 'aliexpress.com' || host.endsWith('.aliexpress.com')) return 'AliExpress';
    if (host === 'miravia.es' || host.endsWith('.miravia.es')) return 'Miravia';
    // The pclick URL is the source site's tracking link; publication must
    // rebuild it using this publisher's own catalogue/feed.
    const merchantId = url.searchParams.get('awinmid') || url.searchParams.get('m');
    if (merchantId === '20982') return 'PcComponentes';
    if (merchantId === '13075') return 'El Corte Inglés';
    if (merchantId === '23677') return 'Xiaomi';
  } catch {
    // Not every community source uses a URL.
  }
  if (/amazon/.test(text)) return 'Amazon';
  if (/aliexpress/.test(text)) return 'AliExpress';
  if (/miravia/.test(text)) return 'Miravia';
  if (/pc\s*componentes/.test(text)) return 'PcComponentes';
  if (/el corte ingles/.test(text)) return 'El Corte Inglés';
  if (/xiaomi/.test(text)) return 'Xiaomi';
  return 'Otra';
}

/** Extracts only explicitly labelled coupon codes from source copy. Coupon
 * prose is never inferred: this keeps third-party posts useful as discovery
 * signals without inventing a code or a saving. */
export function couponCodesFromText(value = '') {
  const text = cleanText(value);
  const blocked = new Set(['APLICAR', 'CODIGO', 'CÓDIGO', 'CON', 'CUPON', 'CUPÓN', 'CUPONES', 'DESCUENTO', 'DISPONIBLE', 'ENVIO', 'ENVÍO', 'ESPAÑA', 'LATER', 'PAGA', 'PAYPAL', 'PROMOCIONAL', 'SEPTIEMBRE', 'PRECIACOS', 'NINTENDO', 'SWITCH', 'LISTADO', 'NUEVOS']);
  const codes = [];
  // Each code must be immediately attached to an explicit coupon label. This
  // accepts “Cupón: ESFS12”, “Cupón ESFS12” and “Código promocional AHORRA10”
  // without interpreting model numbers, dates or prices as coupon codes.
  for (const match of text.matchAll(/(cup[oó]n(?:es)?|c[oó]digo(?:s)?(?:\s+promocional(?:es)?)?)\s*(?::|：|–|-)?\s*([^\n]{4,100})/giu)) {
    const plural = /(?:cupones|c[oó]digos)/iu.test(match[1]);
    // A heading such as “NUEVOS CUPONES DE SEPTIEMBRE” is not a code.
    // Coupon ladders are parsed separately below with their conditions.
    if (plural && !/^(?::|：|–|-)/u.test(String(match[0]).slice(match[1].length).trim())) continue;
    const candidates = String(match[2] || '').match(/\b[A-Z0-9][A-Z0-9_-]{3,19}\b/gu) || [];
    for (const original of candidates) {
      const code = original.toUpperCase();
      if (blocked.has(code)) continue;
      codes.push(code);
      if (!plural) break;
    }
  }
  return [...new Set(codes)].slice(0, 4).join(' / ');
}

/** Parses factual coupon ladders such as “FSES12 — 12 € dto +89 €”. */
export function couponOffersFromText(value = '') {
  const text = cleanText(value);
  const offers = [];
  const pattern = /\b([A-Z][A-Z0-9_-]{3,19})\b\s*(?::|—|–|-)\s*(?:€\s*)?(\d+(?:[.,]\d{1,2})?)\s*€?\s*(?:de\s+)?(?:dto|descuento)\b[^\d]{0,60}?(?:\+|m[ií]nimas?\s+de|superior(?:es)?\s+a)\s*€?\s*(\d+(?:[.,]\d{1,2})?)\s*€?/giu;
  for (const match of text.matchAll(pattern)) {
    const code = String(match[1]).toUpperCase();
    const discount = Number.parseFloat(String(match[2]).replace(',', '.'));
    const minimumSpend = Number.parseFloat(String(match[3]).replace(',', '.'));
    if (!Number.isFinite(discount) || !Number.isFinite(minimumSpend) || discount <= 0 || minimumSpend <= discount) continue;
    offers.push({ code, discount, minimumSpend });
  }
  return [...new Map(offers.map((offer) => [offer.code, offer])).values()];
}

/** Chooses only a code whose minimum spend is met. The advertised price can
 * already include that coupon, so this never subtracts the discount twice. */
export function couponForPrice(value = '', currentPrice = 0) {
  // Coupon minimums apply to the current basket subtotal, never to an old
  // reference/PVP. Using the previous price could select a coupon that fails
  // at checkout after the product itself has been reduced.
  const priceBeforeCoupon = Number(currentPrice) || 0;
  const tiers = couponOffersFromText(value);
  const eligible = tiers
    .filter((offer) => priceBeforeCoupon >= offer.minimumSpend)
    .sort((left, right) => right.discount - left.discount || right.minimumSpend - left.minimumSpend);
  if (eligible[0]) return eligible[0];
  if (tiers.length) return null;
  const direct = couponCodesFromText(value).split(' / ').filter(Boolean);
  return direct.length === 1 ? { code: direct[0], discount: 0, minimumSpend: 0 } : null;
}

export function aliCoupon(signal, subtotal, catalogueCode = '', enabled = true) {
  const text = signal.sourceText?.trim() || signal.title || '';
  const tiers = couponOffersFromText(text);
  const code = String(catalogueCode || '').trim().toUpperCase();
  const direct = (value) => value ? { code: value, discount: 0, minimumSpend: 0 } : null;
  const selected = code ? tiers.find(item => item.code === code) : couponForPrice(text, subtotal);
  if (!selected) return { coupon: direct(code || (!tiers.length && signal.coupon)), apply: false };
  if (subtotal < selected.minimumSpend) return { coupon: null, apply: false };
  const apply = enabled && !(Number(signal.price) > 0) && selected.discount > 0;
  return { coupon: apply ? selected : direct(selected.code), apply };
}

/** Returns the strongest recent community signal that describes the same
 * product. Two concrete terms are required, so generic words cannot make an
 * unrelated catalogue item look community-validated. */
export function communityMatchForTitle(title = '', signals = []) {
  const haystack = normalise(title);
  let best = null;
  for (const signal of signals) {
    const terms = [...new Set((signal.terms || []).map(normalise).filter((term) => term.length >= 3))];
    const matchedTerms = terms.filter((term) => haystack.includes(term));
    const required = Math.min(3, Math.max(2, Math.ceil(terms.length * 0.4)));
    if (matchedTerms.length < required) continue;
    const score = Number(signal.sourceWeight || 0) + matchedTerms.length * 8;
    if (!best || score > best.score) best = {
      id: signal.id,
      source: signal.source,
      sourceUrl: signal.sourceUrl,
      score,
      matchedTerms,
    };
  }
  return best;
}

export function searchTermsForSignal(title) {
  const withoutPrice = cleanText(title)
    .replace(/(?:por|desde|a)\s*\d+(?:[.,]\d+)?\s*€/gi, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*€/gi, ' ');
  const words = normalise(withoutPrice).match(/[a-z0-9]{3,}/g) || [];
  return [...new Set(words.filter((word) => !STOP_WORDS.has(word)))].slice(0, 7);
}

function makeSignal(source, link, title, publishedAt, merchant = '', sourceText = title) {
  const terms = searchTermsForSignal(title);
  const currentPrice = cleanText(title).match(/\b(?:precio(?:\s+oferta)?|por|ahora|a|desde)\s*:?\s*(\d{1,5}(?:[.,]\d{1,2})?)\s*€/iu)?.[1] || '';
  const previousPrice = cleanText(title).match(/\b(?:antes|pvp|precio\s+(?:anterior|recomendado))\s*:?\s*(\d{1,5}(?:[.,]\d{1,2})?)\s*€/iu)?.[1] || '';
  const amount = (value) => Number.parseFloat(String(value || '').replace(',', '.')) || 0;
  return {
    id: `${source.id}:${link}`,
    source: source.id,
    sourceUrl: link,
    title: cleanText(title).slice(0, 220),
    publishedAt: publishedAt || new Date().toISOString(),
    merchant: cleanText(merchant),
    sourceStore: sourceStore(merchant || title),
    category: categoryFor(title),
    terms,
    searchQuery: cleanText(title)
      .replace(/(?:por|desde|a)\s*\d+(?:[.,]\d+)?\s*€/gi, '')
      .replace(/\b\d+(?:[.,]\d+)?\s*€/gi, '')
      .slice(0, 115),
    sourceWeight: source.weight,
    price: amount(currentPrice),
    previousPrice: amount(previousPrice),
    coupon: couponCodesFromText(sourceText),
    sourceText: cleanText(sourceText).slice(0, 2_000),
  };
}

/** Parses the public WordPress feed used by Nolodejescapar. Unlike its RSS
 * endpoint (10 entries), the REST API can return up to 100 recent posts. The
 * post is only a discovery signal: product data and images are later checked
 * against the merchant's own catalogue/feed before publication. */
export function parseWordPressSignals(source, posts, limit = 100) {
  if (!Array.isArray(posts)) return [];
  return posts.slice(0, limit).flatMap((post) => {
    const link = String(post?.link || '').trim();
    const title = cleanText(post?.title?.rendered || '');
    const content = String(post?.content?.rendered || '');
    const excerpt = cleanText(post?.excerpt?.rendered || '');
    if (!link || !title) return [];
    const merchantUrl = outboundOfferLinkFromHtml(content, link);
    const sourceText = `${title} ${excerpt} ${cleanText(content)}`.trim();
    const merchant = sourceStore(`${title} ${merchantUrl}`);
    const signal = makeSignal(source, link, title, post.date_gmt ? `${post.date_gmt}Z` : post.date || '', merchant, sourceText);
    if (merchantUrl) signal.merchantUrl = merchantUrl;
    // NoLo commonly renders the current and reference prices inside the
    // product table without an "Antes" label. The first amount repeats the
    // title price and the next larger amount is the genuine reference price.
    if (!signal.previousPrice && signal.price > 0) {
      const tablePrices = [...content.matchAll(/(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:€|&euro;)/giu)]
        .map((match) => Number.parseFloat(String(match[1]).replace(',', '.')) || 0)
        .filter((price) => price > signal.price);
      if (tablePrices[0]) signal.previousPrice = tablePrices[0];
    }
    signal.sourceImageUrl = String(post.yoast_head_json?.og_image?.[0]?.url
      || post._embedded?.['wp:featuredmedia']?.[0]?.source_url || '').trim();
    return signal.terms.length >= 2 ? [signal] : [];
  });
}

function queuedTelegramSignals(now) {
  try {
    const queueFile = new URL('../data/telegram-source-queue.json', import.meta.url);
    const queue = JSON.parse(readFileSync(queueFile, 'utf8'));
    const sources = new Map(telegramChannelSources().map((source) => [source.id, source]));
    const pendingItems = (queue.items || [])
      .filter((item) => isSourceItemReady(item, now)
        && (process.env.SMART_QUEUE === 'false' || item.id === process.env.REQUESTED_SOURCE_ITEM_ID || isRecentSourceItem(item, now))
        && /^(Amazon|AliExpress|Miravia)$/u.test(String(item.store || '')));
    const pendingUrlCounts = new Map();
    for (const item of pendingItems) {
      const merchantUrl = String(item.merchantUrl || '').trim();
      if (merchantUrl) pendingUrlCounts.set(merchantUrl, (pendingUrlCounts.get(merchantUrl) || 0) + 1);
    }
    return pendingItems
      // A link repeated below many unrelated posts is a channel/campaign
      // button, not the product itself. It must never consume verification
      // slots or be published as though it were a new deal.
      .filter((item) => (pendingUrlCounts.get(String(item.merchantUrl || '').trim()) || 0) < 3)
      .map((item) => {
        const source = sources.get(item.source) || {
          id: item.source,
          weight: 20,
          username: item.username,
          merchant: item.store,
        };
        const signal = makeSignal(source, item.sourceUrl, item.text, item.publishedAt, item.store);
        signal.id = item.id;
        signal.queueItemId = item.id;
        signal.merchantUrl = item.merchantUrl;
        signal.sourceImageUrl = String(item.sourceImageUrl || '').trim();
        signal.priority = Boolean(item.priority || source.priority);
        signal.retryPolicyVersion = String(item.retryPolicyVersion || '');
        signal.attempts = Number(item.attempts || 0);
        return signal;
      })
      // An exact product URL from a priority channel can be verified by its
      // catalogue identity even when the source caption has a one-word title.
      .filter((signal) => signal.title && (signal.terms.length >= 2 || signal.priority));
  } catch {
    return [];
  }
}

function decodedAttribute(value = '') {
  return cleanText(value)
    .replace(/&amp;/gi, '&')
    .replace(/&#x2F;/gi, '/')
    .replace(/&#x3A;/gi, ':');
}

function productStoreFromUrl(value = '', context = '', expectedStore = '') {
  try {
    const host = new URL(decodedAttribute(value)).hostname.toLowerCase();
    if (host === 'amazon.es' || host.endsWith('.amazon.es') || host === 'amzn.to') return 'Amazon';
    if (host === 'aliexpress.com' || host.endsWith('.aliexpress.com')) return 'AliExpress';
    if (host === 'miravia.es' || host.endsWith('.miravia.es') || host === 'awin1.com' || host.endsWith('.awin1.com')) return 'Miravia';
    // Tiesometro uses chz.to as its public AliExpress shortener. The scanner
    // resolves this address and verifies the final aliexpress.com product
    // before it is ever considered publishable.
    if (host === 'chz.to' && normalise(expectedStore) === 'aliexpress') return 'AliExpress';
    // tidd.ly is Awin's public shortener and can point to many merchants. It
    // is accepted as Miravia only when the same Telegram post explicitly says
    // Miravia; the destination is verified again against the private Awin feed.
    if ((host === 'tidd.ly' || host.endsWith('.tidd.ly')) && /(?:#|\b)miravia\b/iu.test(normalise(context))) return 'Miravia';
  } catch {
    return '';
  }
  return '';
}

/** Reads Telegram's public channel preview without using a personal account.
 * It extracts product links and factual discovery terms only; photographs and
 * promotional copy from the source channel never become publication assets. */
export function parseTelegramPublicSignals(source, html, limit = 12) {
  const page = String(html);
  const starts = [...page.matchAll(/<div[^>]+class=["'][^"']*tgme_widget_message_wrap/giu)]
    .map((match) => match.index)
    .filter(Number.isInteger);
  const blocks = starts.map((start, index) => page.slice(start, starts[index + 1] ?? page.length));
  const signals = [];
  for (const block of blocks) {
    const post = decodedAttribute(block.match(/\bdata-post=["']([^"']+)["']/iu)?.[1] || '');
    const messageId = post.split('/').at(-1) || '';
    const textHtml = block.match(/<div[^>]+class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/iu)?.[1] || '';
    const title = cleanText(textHtml);
    const publishedAt = decodedAttribute(block.match(/<time[^>]+datetime=["']([^"']+)["']/iu)?.[1] || '');
    const links = [...block.matchAll(/\bhref=["']([^"']+)["']/giu)]
      .map((match) => decodedAttribute(match[1]))
      .filter((link) => productStoreFromUrl(link, title, source.merchant));
    for (const merchantUrl of [...new Set(links)]) {
      const merchant = productStoreFromUrl(merchantUrl, title, source.merchant);
      if (source.merchant && normalise(source.merchant) !== normalise(merchant)) continue;
      const sourceUrl = messageId ? `https://t.me/${source.username}/${messageId}` : source.url;
      const signal = makeSignal(source, sourceUrl, title, publishedAt, merchant);
      signal.id = `${source.id}:${post || messageId}:${merchantUrl}`;
      signal.merchantUrl = merchantUrl;
      if (signal.title && signal.terms.length >= 2) signals.push(signal);
      if (signals.length >= limit) return signals;
    }
  }
  return signals;
}

export function parseRssSignals(source, xml, limit = 10) {
  return [...String(xml).matchAll(/<item\b[\s\S]*?<\/item>/gi)]
    .map((match) => {
      const item = match[0];
      const merchantTag = item.match(/<pepper:merchant\b([^>]*)>/i)?.[1] || '';
      const merchant = cleanText(merchantTag.match(/\bname=["']([^"']+)["']/i)?.[1] || '');
      if (source.merchant && normalise(merchant) !== normalise(source.merchant)) return null;
      const rawTitle = xmlField(item, 'title');
      const heat = Number(rawTitle.match(/^\s*(\d{1,4})°\s*[-–—]\s*/u)?.[1] || 0);
      if (Number(source.minHeat || 0) > 0 && heat < Number(source.minHeat)) return null;
      const title = rawTitle.replace(/^\s*\d{1,4}°\s*[-–—]\s*/u, '').trim();
      const signal = makeSignal(source, xmlField(item, 'link'), title, xmlField(item, 'pubDate'), merchant);
      const merchantPrice = Number.parseFloat(
        String(merchantTag.match(/\bprice=["']([^"']+)["']/i)?.[1] || '').replace(/[^\d,.-]/gu, '').replace(',', '.'),
      );
      if (Number.isFinite(merchantPrice) && merchantPrice > 0) signal.price = merchantPrice;
      signal.heat = heat;
      return signal;
    })
    .filter((signal) => signal?.sourceUrl && signal.title && signal.terms.length >= 2)
    .slice(0, limit);
}

export function parseMicholloSitemap(source, compressedXml, limit = 10) {
  const xml = gunzipSync(Buffer.from(compressedXml)).toString('utf8');
  const signals = [];
  const matcher = /<url>\s*<loc>(.*?)<\/loc>\s*(?:<lastmod>(.*?)<\/lastmod>)?[\s\S]*?<\/url>/g;
  let match;
  while (signals.length < limit && (match = matcher.exec(xml))) {
    const link = cleanText(match[1]);
    const slug = new URL(link).pathname
      .replace(/^\//, '')
      .replace(/^chollo-/, '')
      .replace(/-\d+\/?$/, '')
      .replace(/-/g, ' ');
    if (slug) signals.push(makeSignal(source, link, slug, cleanText(match[2])));
  }
  return signals;
}

function isFresh(signal, now) {
  const publishedAt = Date.parse(signal.publishedAt || '');
  // Queued links have a verified original posting time and are checked again
  // against the retailer before publication. Give the backlog a week to drain;
  // the previous 48-hour cut-off silently stranded legitimate pending links.
  const maxAge = signal.queueItemId || signal.source === 'nolodejesescapar' ? MAX_NOLO_SIGNAL_AGE_MS : MAX_SIGNAL_AGE_MS;
  return !Number.isFinite(publishedAt) || now - publishedAt <= maxAge;
}

function shouldRefreshMichollo(state, now) {
  const previous = Date.parse(state?.micholloLastCheckedAt || '');
  return !Number.isFinite(previous) || now - previous >= MICHOLLO_REFRESH_MS;
}

async function fetchSource(url, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: {
      accept: 'application/rss+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.1',
      'user-agent': USER_AGENT,
    },
  });
  if (!response.ok) throw new Error(`source returned ${response.status}`);
  return response;
}

/** Read up to five recent WordPress pages so an active week cannot overflow
 * the first 100 posts. Stop as soon as the oldest page is outside the 7-day
 * source window; this keeps normal polls to one or two requests. */
export async function fetchRecentWordPressPosts({ fetchImpl = fetch, now = Date.now(), maxPages = 5 } = {}) {
  const posts = [];
  const cutoff = now - MAX_NOLO_SIGNAL_AGE_MS;
  for (let page = 1; page <= Math.min(5, Math.max(1, Number(maxPages) || 1)); page += 1) {
    const url = new URL('https://nolodejesescapar.com/wp-json/wp/v2/posts');
    url.search = new URLSearchParams({
      per_page: '100', orderby: 'date', order: 'desc', page: String(page),
      _embed: '1', _fields: 'id,link,date_gmt,date,title,content,excerpt,yoast_head_json,_embedded',
    }).toString();
    const response = await fetchSource(url, fetchImpl);
    const batch = await response.json();
    if (!Array.isArray(batch) || !batch.length) break;
    posts.push(...batch);
    const oldest = batch.reduce((value, post) => {
      const date = Date.parse(post?.date_gmt ? `${post.date_gmt}Z` : post?.date || '');
      return Number.isFinite(date) ? Math.min(value, date) : value;
    }, Number.POSITIVE_INFINITY);
    if (oldest < cutoff || batch.length < 100) break;
  }
  return posts;
}

export async function discoverCommunitySignals({ state = {}, fetchImpl = fetch, now = Date.now(), includeAmazon = false, includeTelegramQueue = true } = {}) {
  const known = new Set((state.seen || []).map((entry) => entry.id));
  const retryAfter = state.retryAfter || {};
  const retryDeferred = (signal) => Date.parse(retryAfter[signal.id] || '') > now;
  const sourceHealth = [];
  const signals = includeTelegramQueue ? queuedTelegramSignals(new Date(now)).filter((signal) => isFresh(signal, now)) : [];
  if (signals.length) sourceHealth.push({ source: 'telegram-source-queue', status: 'ok', found: signals.length });

  for (const source of COMMUNITY_SOURCES) {
    // Telegram is collected by the persistent per-message queue. Reading the
    // same public pages here would create duplicates and could mark a message
    // as seen before every store has classified it.
    if (source.kind === 'telegram-public') continue;
    if (source.id === 'michollo' && !shouldRefreshMichollo(state, now)) {
      sourceHealth.push({ source: source.id, status: 'deferred' });
      continue;
    }
    try {
      const parsed = source.kind === 'wordpress'
        ? parseWordPressSignals(source, await fetchRecentWordPressPosts({ fetchImpl, now }), Number(source.limit) || 500)
        : source.kind === 'rss'
          ? parseRssSignals(source, await (await fetchSource(source.url, fetchImpl)).text(), Number(source.limit) || 10)
          : source.kind === 'telegram-public'
            ? parseTelegramPublicSignals(source, await (await fetchSource(source.url, fetchImpl)).text())
            : parseMicholloSitemap(source, await (await fetchSource(source.url, fetchImpl)).arrayBuffer());
      signals.push(...parsed.filter((signal) => isFresh(signal, now) && !known.has(signal.id)));
      sourceHealth.push({ source: source.id, status: 'ok', found: parsed.length });
    } catch (error) {
      sourceHealth.push({ source: source.id, status: 'unavailable', detail: error instanceof Error ? error.message : 'unknown error' });
    }
  }

  return {
    signals: signals
      .filter((signal) => (includeAmazon || signal.sourceStore !== 'Amazon') && !retryDeferred(signal))
      .sort((left, right) => right.sourceWeight - left.sourceWeight || Date.parse(right.publishedAt) - Date.parse(left.publishedAt)),
    sourceHealth,
    checkedAt: new Date(now).toISOString(),
  };
}

export function nextCommunitySignalState(previous = {}, discovery = {}) {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const retained = (previous.seen || []).filter((entry) => Date.parse(entry.seenAt || '') > cutoff);
  const seen = new Map(retained.map((entry) => [entry.id, entry]));
  const seenAt = discovery.checkedAt || new Date().toISOString();
  const consumedIds = new Set(discovery.consumedSignalIds || (discovery.retrySignals ? [] : (discovery.signals || []).map((signal) => signal.id)));
  for (const id of consumedIds) {
    const entry = { id, seenAt };
    if (discovery.signalDispositions?.[id]) entry.disposition = discovery.signalDispositions[id];
    seen.set(id, entry);
  }
  const retryAfter = Object.fromEntries(Object.entries(previous.retryAfter || {})
    .filter(([, retryAt]) => Date.parse(retryAt) > Date.now()));
  const retryAt = discovery.retryAt || new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
  for (const signal of discovery.retrySignals || []) {
    if (signal.queueItemId && discovery.amazonChecks && !discovery.amazonChecks[signal.queueItemId]) continue;
    if (!consumedIds.has(signal.id)) retryAfter[signal.id] = retryAt;
  }
  for (const id of consumedIds) delete retryAfter[id];
  return {
    seen: [...seen.values()].slice(-250),
    retryAfter: Object.fromEntries(Object.entries(retryAfter).slice(-500)),
    lastCheckedAt: discovery.checkedAt || new Date().toISOString(),
    micholloLastCheckedAt: discovery.sourceHealth?.some((entry) => entry.source === 'michollo' && entry.status !== 'deferred')
      ? discovery.checkedAt || new Date().toISOString()
      : previous.micholloLastCheckedAt,
    sourceHealth: discovery.sourceHealth || [],
  };
}
