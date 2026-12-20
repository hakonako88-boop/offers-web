import {AMAZON_MARKETPLACE} from './amazon-offers.mjs';
import {resolveAmazonAsin,canonicalAmazonAffiliateUrl} from './amazon-review-drafts.mjs';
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

export async function getAmazonAccessToken(config) {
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

export async function searchAmazon(accessToken, config, topic) {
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
