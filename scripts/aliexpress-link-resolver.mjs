import { ALIEXPRESS_ENDPOINT, createAliExpressSignature, highResolutionAliExpressImage } from './aliexpress-offers.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const NETWORK_TIMEOUT_MS = 10_000;
// The affiliate endpoint answers with a short ban when several signed calls are
// made back-to-back. Keep all callers in this Node process on one modest pace.
// This is deliberately only applied to the real network fetch: injected fetch
// functions are used by unit tests and must stay fast and deterministic.
const API_REQUEST_INTERVAL_MS = 1_250;
const API_RATE_LIMIT_RETRIES = 2;
let nextAliExpressApiRequestAt = 0;

const pause = (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs));

export function isTemporaryAliExpressApiLimit(value) {
  return /(?:api access frequency exceeds|rate[ -]?limit|too many requests|throttl)/iu.test(String(value || ''));
}

export async function waitForAliExpressApiSlot(fetchImpl = fetch) {
  if (fetchImpl !== fetch) return;
  const waitMs = Math.max(0, nextAliExpressApiRequestAt - Date.now());
  if (waitMs > 0) await pause(waitMs);
  nextAliExpressApiRequestAt = Date.now() + API_REQUEST_INTERVAL_MS;
}

function boundedFetch(fetchImpl, url, options = {}, timeoutMs = NETWORK_TIMEOUT_MS) {
  return fetchImpl(url, {
    ...options,
    signal: options.signal || AbortSignal.timeout(timeoutMs),
  });
}

function timestamp() {
  return new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
}

function amount(value) {
  const parsed = Number.parseFloat(String(value || '').replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function aliexpressProductId(url = '') {
  const match = String(url).match(/(?:\/item\/(?:product\/)?|productId=)(\d+)(?:\.html|\b)/iu);
  return match?.[1] || '';
}

export function isOwnedAliExpressAffiliateUrl(value = '', invitationCode = '') {
  const expected = String(invitationCode || '').trim();
  if (!expected) return false;
  try {
    const parsed = new URL(value);
    if (!isAliExpressUrl(parsed.toString())) return false;
    return [parsed.searchParams.get('invitationCode'), parsed.searchParams.get('spreadCode')]
      .filter(Boolean)
      .some((code) => code === expected);
  } catch {
    return false;
  }
}

function canonicalAliExpressItemUrl(url = '') {
  const productId = aliexpressProductId(url);
  return productId ? `https://es.aliexpress.com/item/${productId}.html` : String(url || '');
}

function isCurrentAliExpressProductId(value = '') {
  return /^1005\d{12,}$/u.test(String(value));
}

export function metadataFromAliExpressProduct(product = {}) {
  const price = amount(product.target_sale_price);
  const previousPrice = amount(product.target_original_price);
  return {
    ...(String(product.product_id || '').trim() ? { productId: String(product.product_id).trim() } : {}),
    title: String(product.product_title || '').trim(),
    description: String(product.product_title || '').trim(),
    imageUrl: highResolutionAliExpressImage(product.product_main_image_url || ''),
    price,
    previousPrice: previousPrice > price ? previousPrice : 0,
    ...(String(product.promo_code || product.coupon_code || product?.promo_code_info?.promo_code || '').trim()
      ? { coupon: String(product.promo_code || product.coupon_code || product?.promo_code_info?.promo_code).trim() }
      : {}),
  };
}

function isAliExpressUrl(value = '') {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return /(^|\.)aliexpress\./u.test(host);
  } catch {
    return false;
  }
}

function isShortAliExpressUrl(value = '') {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === 's.click.aliexpress.com' || host === 'a.aliexpress.com';
  } catch {
    return false;
  }
}

function decodeAliExpressMarkup(value = '') {
  return String(value)
    .replace(/\\u003c/giu, '<')
    .replace(/\\u003e/giu, '>')
    .replace(/\\u0026/giu, '&')
    .replace(/\\u0022/giu, '"')
    .replace(/\\u0027/giu, "'")
    .replace(/\\\//gu, '/')
    .replace(/\\"/gu, '"');
}

function metaContent(html = '', key = '') {
  for (const tag of decodeAliExpressMarkup(html).match(/<meta\b[^>]*>/giu) || []) {
    const property = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/iu)?.[1]?.toLowerCase();
    if (property !== key.toLowerCase()) continue;
    return String(tag.match(/\bcontent\s*=\s*["']([^"']*)["']/iu)?.[1] || '')
      .replaceAll('&amp;', '&')
      .trim();
  }
  return '';
}

function cleanAliExpressTitle(value = '') {
  const title = String(value)
    .replace(/\s+-\s+AliExpress(?:\s+\d+)?\s*$/iu, '')
    .trim();
  return /captcha|maintaining|page under maintenance|^URL Source\s*:/iu.test(title) ? '' : title;
}

/** Reads the public text snapshot of an AliExpress page. This is used only
 * when GitHub's network is intercepted before it reaches the mobile redirect.
 * No API key, secret or tracking id is ever sent to the reader. */
export function metadataFromAliExpressReader(text = '') {
  const body = String(text || '');
  const productId = aliexpressProductId(body);
  // Keep horizontal whitespace here: `\s*` can consume the newline after an
  // empty Title field and incorrectly promote `URL Source:` into the title.
  const candidateTitle = cleanAliExpressTitle(body.match(/^Title:[^\S\r\n]*(.*)$/imu)?.[1] || '');
  const title = /^(?:AliExpress(?:\.com)?\b|Captcha Interception\b)|\bMaintaining\b/iu.test(candidateTitle)
    ? ''
    : candidateTitle;
  const images = [...body.matchAll(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/giu)]
    .map((match) => match[1])
    .filter((image) => /\/(?:kf|k)\//iu.test(image));
  const image = images.find((value) => /_9\d{2}x9\d{2}/u.test(value)) || images.at(-1) || '';
  return {
    ...(productId ? { productId } : {}),
    ...(title ? { title, description: title } : {}),
    ...(image ? { imageUrl: highResolutionAliExpressImage(image) } : {}),
  };
}

async function inspectAliExpressReader(url, fetchImpl) {
  if (!isAliExpressUrl(url)) return { finalUrl: '', metadata: {} };
  const parsed = new URL(url);
  const readerUrls = [
    `https://r.jina.ai/https://${parsed.host}${parsed.pathname}${parsed.search}`,
    `https://r.jina.ai/http://${parsed.host}${parsed.pathname}${parsed.search}`,
  ];
  let lastMetadata = {};
  for (const readerUrl of readerUrls) {
    for (const bypassCache of [false, true]) {
      const response = await boundedFetch(fetchImpl, readerUrl, {
        headers: {
          accept: 'text/plain',
          'user-agent': 'ChollosAlDiaBot/1.0 (+https://chollosaldia.com/aviso-legal)',
          ...(bypassCache ? { 'x-no-cache': 'true' } : {}),
        },
      }, 25_000);
      if (!response?.ok && response?.ok !== undefined) continue;
      const text = typeof response?.text === 'function' ? await response.text() : '';
      const attemptMetadata = metadataFromAliExpressReader(text);
      lastMetadata = {
        ...lastMetadata,
        ...Object.fromEntries(Object.entries(attemptMetadata).filter(([, value]) => value)),
      };
      const productId = String(lastMetadata.productId || '');
      if (productId && lastMetadata.title && lastMetadata.imageUrl) {
        return {
          finalUrl: `https://es.aliexpress.com/item/${productId}.html`,
          metadata: lastMetadata,
        };
      }
    }
  }
  const productId = String(lastMetadata.productId || '');
  return {
    finalUrl: productId ? `https://es.aliexpress.com/item/${productId}.html` : '',
    metadata: lastMetadata,
  };
}

/** AliExpress embeds the useful social card as escaped HTML inside its shell
 * document. Reading that card gives us the exact title and full-size image
 * even when the interactive product application is unavailable to GitHub. */
export function metadataFromAliExpressHtml(html = '') {
  const decoded = decodeAliExpressMarkup(html);
  const productId = aliexpressProductId(metaContent(decoded, 'al:android:url'))
    || aliexpressProductId(metaContent(decoded, 'al:iphone:url'));
  return {
    ...(productId ? { productId } : {}),
    title: cleanAliExpressTitle(metaContent(decoded, 'og:title')),
    description: String(metaContent(decoded, 'og:description') || '').trim(),
    imageUrl: highResolutionAliExpressImage(metaContent(decoded, 'og:image')),
  };
}

async function resolveWithCurl(url, execFileImpl) {
  const { stdout } = await execFileImpl('curl', [
    '--location', '--silent', '--show-error', '--max-time', '12',
    '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36',
    '--header', 'Accept-Language: es-ES,es;q=0.9',
    '--output', process.platform === 'win32' ? 'NUL' : '/dev/null',
    '--write-out', '%{url_effective}', String(url),
  ]);
  const finalUrl = String(stdout || '').trim();
  return isAliExpressUrl(finalUrl) ? finalUrl : '';
}

async function inspectAliExpressDestination(url, fetchImpl) {
  if (!isAliExpressUrl(url)) return { finalUrl: '', metadata: {} };
  const response = await boundedFetch(fetchImpl, url, {
    redirect: 'follow',
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36',
      'accept-language': 'es-ES,es;q=0.9',
      accept: 'text/html,application/xhtml+xml',
    },
  });
  const responseUrl = isAliExpressUrl(response?.url) ? String(response.url) : String(url);
  let metadata = {};
  if (typeof response?.text === 'function') {
    try {
      metadata = metadataFromAliExpressHtml((await response.text()).slice(0, 1_500_000));
    } catch {
      // The redirect URL alone is still useful when the body cannot be read.
    }
  }
  const embeddedProductId = String(metadata.productId || '');
  const finalUrl = embeddedProductId
    ? `https://es.aliexpress.com/item/${embeddedProductId}.html`
    : responseUrl;
  return { finalUrl, metadata };
}

async function canonicalAliExpressDestination(url, fetchImpl) {
  let current = String(url || '');
  let metadata = {};
  for (let attempt = 0; attempt < 3 && isAliExpressUrl(current); attempt += 1) {
    const inspected = await inspectAliExpressDestination(current, fetchImpl);
    metadata = { ...metadata, ...Object.fromEntries(Object.entries(inspected.metadata).filter(([, value]) => value)) };
    // Strip invitation codes and another publisher's aff_fcid/aff_fsk before
    // the URL is sent to this account's link-generation endpoint.
    const next = canonicalAliExpressItemUrl(inspected.finalUrl || current);
    if (next === current && aliexpressProductId(next)) break;
    current = next;
  }
  return { finalUrl: current, metadata };
}

/**
 * AliExpress frequently rejects GitHub's normal page reader on its shortened
 * tracking URLs. Resolve only known AliExpress links, first through fetch and
 * then through curl's redirect engine as a safe server-side fallback.
 */
export async function resolveAliExpressProductUrl(url, {
  fetchImpl = fetch,
  execFileImpl = execFileAsync,
  resolveShortUrl,
} = {}) {
  if (!isAliExpressUrl(url)) return String(url || '');
  // A submitted item URL already contains the exact catalogue identity. Do
  // not let AliExpress's compatibility redirect replace it with an obsolete
  // legacy id before the affiliate API lookup.
  if (!isShortAliExpressUrl(url) && aliexpressProductId(url)) {
    return canonicalAliExpressItemUrl(url);
  }
  if (typeof resolveShortUrl === 'function') {
    try {
      const finalUrl = await resolveShortUrl(url);
      if (isAliExpressUrl(finalUrl)) {
        if (isCurrentAliExpressProductId(aliexpressProductId(finalUrl))) return canonicalAliExpressItemUrl(finalUrl);
        try {
          return (await canonicalAliExpressDestination(finalUrl, fetchImpl)).finalUrl || String(finalUrl);
        } catch {
          return String(finalUrl);
        }
      }
    } catch {
      // Continue with the browser-like redirect readers below.
    }
  }
  // A short link can make fetch stop on a generic storefront or an old
  // redirect. curl's redirect engine gives the actual item destination, so
  // make it the primary resolver for submitted a.aliexpress/s.click links.
  if (isShortAliExpressUrl(url)) {
    try {
      const finalUrl = await resolveWithCurl(url, execFileImpl);
      if (aliexpressProductId(finalUrl)) {
        if (isCurrentAliExpressProductId(aliexpressProductId(finalUrl))) return canonicalAliExpressItemUrl(finalUrl);
        try {
          return (await canonicalAliExpressDestination(finalUrl, fetchImpl)).finalUrl || finalUrl;
        } catch {
          return finalUrl;
        }
      }
    } catch {
      // The fetch reader below is a useful fallback when curl is unavailable.
    }
  }
  try {
    const inspected = await canonicalAliExpressDestination(url, fetchImpl);
    if (aliexpressProductId(inspected.finalUrl)) return inspected.finalUrl;
  } catch {
    // curl below handles redirects when a shop blocks fetch.
  }
  try {
    const finalUrl = await resolveWithCurl(url, execFileImpl);
    if (finalUrl) {
      try {
        const canonical = (await canonicalAliExpressDestination(finalUrl, fetchImpl)).finalUrl || finalUrl;
        if (aliexpressProductId(canonical)) return canonical;
      } catch {
        if (aliexpressProductId(finalUrl)) return finalUrl;
      }
    }
  } catch {
    // The public snapshot below is the final bounded fallback.
  }
  try {
    const reader = await inspectAliExpressReader(url, fetchImpl);
    if (aliexpressProductId(reader.finalUrl)) return reader.finalUrl;
  } catch {
    // Keep the submitted AliExpress URL for a controlled error response.
  }
  return String(url || '');
}

function apiProducts(data = {}, responseKey = '') {
  const products = data?.[responseKey]?.resp_result?.result?.products?.product || [];
  return Array.isArray(products) ? products : (products ? [products] : []);
}

async function callAliExpressApi(method, fields, config, fetchImpl) {
  let lastRateLimitError;
  for (let attempt = 0; attempt <= API_RATE_LIMIT_RETRIES; attempt += 1) {
    await waitForAliExpressApiSlot(fetchImpl);
    try {
      const unsigned = {
        app_key: config.appKey,
        format: 'json',
        method,
        ...fields,
        sign_method: 'sha256',
        timestamp: timestamp(),
        v: '2.0',
      };
      const params = { ...unsigned, sign: createAliExpressSignature(unsigned, config.appSecret) };
      const response = await boundedFetch(fetchImpl, `${ALIEXPRESS_ENDPOINT}?${new URLSearchParams(params)}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok && response.ok !== undefined) {
        throw new Error(`AliExpress API responded ${response.status || 'without status'}.`);
      }
      const apiError = data?.error_response || data?.error;
      const responsePayload = Object.values(data || {}).find((value) => value?.resp_result)?.resp_result;
      const responseCode = Number(responsePayload?.resp_code || 0);
      if (apiError || (responseCode && responseCode !== 200)) {
        const message = String(apiError?.msg || apiError?.message || responsePayload?.resp_msg || 'affiliate request rejected')
          .replace(/[\r\n]+/gu, ' ')
          .slice(0, 180);
        throw new Error(`AliExpress ${method} failed: ${message}`);
      }
      return data;
    } catch (error) {
      if (attempt < API_RATE_LIMIT_RETRIES && isTemporaryAliExpressApiLimit(error?.message)) {
        lastRateLimitError = error;
        continue;
      }
      throw error;
    }
  }
  throw lastRateLimitError || new Error(`AliExpress ${method} failed after retrying.`);
}

export async function cataloguePrices(ids, config, fetchImpl = fetch, details=false) {
  const data = await callAliExpressApi('aliexpress.affiliate.productdetail.get', {
    country: 'ES', product_ids: ids.join(','), target_currency: 'EUR',
    target_language: 'ES', tracking_id: config.trackingId,
    fields: 'product_id,target_sale_price,target_sale_price_currency'+(details?',product_title,product_main_image_url,promotion_link':''),
  }, config, fetchImpl);
  return apiProducts(data, 'aliexpress_affiliate_productdetail_get_response');
}

export async function searchBrickProducts(keywords,config){
  const data=await callAliExpressApi('aliexpress.affiliate.product.query',{
    country:'ES',keywords,page_no:'1',page_size:'12',target_currency:'EUR',target_language:'ES',
    tracking_id:config.trackingId,
    fields:'product_id,product_title,target_sale_price,target_sale_price_currency,target_original_price,target_original_price_currency,product_main_image_url,promotion_link,lastest_volume',
  },config,fetch);
  return apiProducts(data,'aliexpress_affiliate_product_query_response');
}

async function queryAliExpressProductById(productId, config, fetchImpl) {
  const data = await callAliExpressApi('aliexpress.affiliate.product.query', {
    country: 'ES',
    keywords: productId,
    page_no: '1',
    page_size: '50',
    target_currency: 'EUR',
    target_language: 'ES',
    tracking_id: config.trackingId,
    fields: 'product_id,product_title,target_sale_price,target_original_price,product_main_image_url,promotion_link,promo_code,promo_code_info,coupon_code',
  }, config, fetchImpl);
  return apiProducts(data, 'aliexpress_affiliate_product_query_response')
    .find((entry) => String(entry?.product_id || '') === String(productId));
}

export async function generateAliExpressAffiliateLink(sourceUrl, config, fetchImpl = fetch) {
  const data = await callAliExpressApi('aliexpress.affiliate.link.generate', {
    promotion_link_type: '0',
    source_values: sourceUrl,
    tracking_id: config.trackingId,
  }, config, fetchImpl);
  const links = data?.aliexpress_affiliate_link_generate_response?.resp_result?.result?.promotion_links?.promotion_link || [];
  const first = Array.isArray(links) ? links[0] : links;
  return String(first?.promotion_link || '').trim().replace(/^http:\/\//iu, 'https://');
}

/** Fetches product facts through the affiliate API, preserving the original
 * user-supplied tracking link for publication. */
export async function resolveAliExpressAffiliateProduct(url, config, options = {}) {
  const { fetchImpl = fetch, sourceMetadata = {} } = options;
  const canonicalUrl = await resolveAliExpressProductUrl(url, options);
  const productId = aliexpressProductId(canonicalUrl);
  if (!productId || !config.appKey || !config.appSecret || !config.trackingId) return {};
  let pageMetadata = {};
  try {
    pageMetadata = (await inspectAliExpressDestination(canonicalUrl, fetchImpl)).metadata;
  } catch {
    // The exact affiliate detail endpoint remains authoritative.
  }
  const completeCorroboratingSource = Boolean(sourceMetadata.title && sourceMetadata.imageUrl);
  if ((!pageMetadata.title || !pageMetadata.imageUrl
    || (pageMetadata.productId && String(pageMetadata.productId) !== productId))
    && !completeCorroboratingSource) {
    for (const readerUrl of [...new Set([url, canonicalUrl])]) {
      try {
        const reader = await inspectAliExpressReader(readerUrl, fetchImpl);
        pageMetadata = {
          ...reader.metadata,
          ...Object.fromEntries(Object.entries(pageMetadata).filter(([, value]) => value)),
        };
        // The dynamic AliExpress shell can expose a legacy compatibility id
        // even though the canonical redirect and the public snapshot point to
        // the current item. Prefer the snapshot identity only when it exactly
        // matches the canonical product we are converting.
        if (String(reader.metadata?.productId || '') === productId) {
          pageMetadata.productId = productId;
        }
        if (pageMetadata.title && pageMetadata.imageUrl) break;
      } catch {
        // Try the other safe URL before relying on product detail alone.
      }
    }
  }
  const resolutionIssues = [];
  let product;
  try {
    const detailData = await callAliExpressApi('aliexpress.affiliate.productdetail.get', {
      country: 'ES',
      product_ids: productId,
      target_currency: 'EUR',
      target_language: 'ES',
      tracking_id: config.trackingId,
      fields: 'product_id,product_title,target_sale_price,target_original_price,product_main_image_url,promotion_link,promo_code,promo_code_info,coupon_code',
    }, config, fetchImpl);
    product = apiProducts(detailData, 'aliexpress_affiliate_productdetail_get_response')
      .find((entry) => String(entry?.product_id || '') === productId);
  } catch (error) {
    resolutionIssues.push(error instanceof Error ? error.message : 'AliExpress product detail failed');
  }
  let exactMetadata = product ? metadataFromAliExpressProduct(product) : {};
  let affiliateUrl = String(product?.promotion_link || product?.promotion_link_url || '').trim().replace(/^http:\/\//iu, 'https://');
  const linkCandidates = [...new Set([
    canonicalUrl,
    `https://www.aliexpress.com/item/${productId}.html`,
    isShortAliExpressUrl(url) ? url : '',
  ].filter(Boolean))];
  for (const candidate of linkCandidates) {
    try {
      affiliateUrl = await generateAliExpressAffiliateLink(candidate, config, fetchImpl) || affiliateUrl;
      if (affiliateUrl) break;
    } catch (error) {
      resolutionIssues.push(error instanceof Error ? error.message : 'AliExpress link generation failed');
      // Try the next exact URL representation. Product detail's verified
      // promotion link remains the final safe fallback.
    }
  }
  // Some valid catalogue products disappear temporarily from productdetail
  // and reject direct conversion while remaining available to this account in
  // the normal affiliate query. Query the exact id as the final official
  // fallback and accept only an exact id match; never substitute a similarly
  // named product returned by AliExpress search.
  if (!product && !affiliateUrl) {
    try {
      product = await queryAliExpressProductById(productId, config, fetchImpl);
      if (product) {
        exactMetadata = metadataFromAliExpressProduct(product);
        affiliateUrl = String(product.promotion_link || product.promotion_link_url || '')
          .trim()
          .replace(/^http:\/\//iu, 'https://');
      } else {
        resolutionIssues.push('AliExpress product query did not return the exact product id');
      }
    } catch (error) {
      resolutionIssues.push(error instanceof Error ? error.message : 'AliExpress product query failed');
    }
  }
  // AliExpress sometimes returns an empty productdetail response for a real
  // item while its public product page and link-generation endpoint still
  // work. In that case the identity remains verifiable without trusting the
  // forwarded caption: the canonical redirect supplies the product id, the
  // official page supplies title/photo, and this account's API supplies the
  // new affiliate URL. Reject any contradictory product id from the page.
  const pageIdentityMatches = !pageMetadata.productId
    || String(pageMetadata.productId) === productId;
  const verifiedByOfficialPage = Boolean(
    pageIdentityMatches
    && pageMetadata.title
    && pageMetadata.imageUrl
    && affiliateUrl,
  );
  return {
    // A public Telegram source can temporarily be the only reachable copy of
    // the product's title/photo while AliExpress serves CAPTCHA or maintenance
    // pages to GitHub. These fields are used only after the short URL yielded
    // an exact product id and this account's API generated a fresh affiliate
    // link. `identityVerified` deliberately remains false unless AliExpress
    // itself verified the product; the caller must corroborate the title.
    ...Object.fromEntries(Object.entries(sourceMetadata).filter(([, value]) => value)),
    ...Object.fromEntries(Object.entries(pageMetadata).filter(([, value]) => value)),
    ...Object.fromEntries(Object.entries(exactMetadata).filter(([, value]) => value)),
    productId,
    canonicalUrl,
    affiliateUrl,
    identityVerified: Boolean(product) || verifiedByOfficialPage,
    identityVerificationSource: product ? 'affiliate-product-detail' : (verifiedByOfficialPage ? 'official-page-and-affiliate-link' : ''),
    resolutionIssues: [...new Set(resolutionIssues)].slice(0, 6),
  };
}
