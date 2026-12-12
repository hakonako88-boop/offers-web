import { formatTelegramDealCard, formatWebsiteDealText, improveOfferTitle } from './offer-presentation.mjs';

export const AMAZON_MARKETPLACE = 'www.amazon.es';

function euroCents(value) {
  const match = String(value).trim().match(/^((?:\d{1,3}(?:\.\d{3})+|\d+))(?:,(\d{2}))?\s*€$/u);
  if (!match) return 0;
  const cents = Number(match[1].replaceAll('.', '') + (match[2] || '00'));
  return Number.isSafeInteger(cents) ? cents : 0;
}

export function amazonRepostAllowed(offer, history, now = Date.now()) {
  const cents = euroCents(offer.price);
  if (!cents || cents !== Math.round(offer.priceAmount * 100)) return false;
  const rows = history.filter(row => row.asin === offer.asin);
  return rows.length > 0 && rows.every(row => {
    const before = euroCents(row.price);
    return now - Date.parse(row.publishedAt) >= 86400000 &&
      before - cents >= 300 && cents * 10 <= before * 9;
  });
}
export function amazonRadarNote(offer, history, now = Date.now()) {
  const recent = history.filter(row => Date.parse(row.publishedAt) > now - 120 * 86400000);
  if (!amazonRepostAllowed(offer, recent, now)) return '';
  const best = Math.min(...recent.filter(row => row.asin === offer.asin).map(row => euroCents(row.price)));
  const saving = ((best - euroCents(offer.price)) / 100).toFixed(2).replace('.', ',');
  return saving + ' € menos que nuestro mejor precio publicado en 120 días';
}

export const SEARCH_TOPICS = [
  { keywords: 'smartphone 5G', searchIndex: 'All', category: 'Tecnología' },
  { keywords: 'televisor 4K', searchIndex: 'All', category: 'Tecnología' },
  { keywords: 'detergente lavadora', searchIndex: 'All', category: 'Hogar' },
  { keywords: 'estación de energía portátil', searchIndex: 'All', category: 'Tecnología' },
  { keywords: 'tablet Android', searchIndex: 'All', category: 'Tecnología' },
  { keywords: 'organizador consola Tesla Model Y', searchIndex: 'All', category: 'Motor' },
  { keywords: 'aceite de oliva virgen extra', searchIndex: 'All', category: 'Supermercado' },
  { keywords: 'auriculares inalámbricos', searchIndex: 'Electronics', category: 'Tecnología' },
  { keywords: 'robot aspirador', searchIndex: 'HomeAndKitchen', category: 'Hogar' },
  { keywords: 'teclado mecánico', searchIndex: 'Electronics', category: 'Tecnología' },
  { keywords: 'monitor IPS', searchIndex: 'Electronics', category: 'Tecnología' },
  { keywords: 'herramientas bricolaje', searchIndex: 'ToolsAndHomeImprovement', category: 'Bricolaje' },
  { keywords: 'freidora de aire', searchIndex: 'HomeAndKitchen', category: 'Hogar' },
  { keywords: 'smartwatch', searchIndex: 'Electronics', category: 'Tecnología' },
  { keywords: 'cafetera', searchIndex: 'HomeAndKitchen', category: 'Hogar' },
  { keywords: 'juguetes', searchIndex: 'ToysAndGames', category: 'Juguetes' },
];

export function topicsForRun(cursor = 0, count = 2) {
  return Array.from({ length: count }, (_, index) => SEARCH_TOPICS[(cursor + index) % SEARCH_TOPICS.length]);
}

function isInStock(listing) {
  const availability = String(listing?.availability?.type || '').toUpperCase();
  return !availability || availability === 'IN_STOCK';
}

function chooseListing(listings = []) {
  return [...listings]
    .filter((listing) => isInStock(listing) && listing?.condition?.value === 'New' && listing?.price?.money?.amount)
    .sort((a, b) => {
      const aScore = Number(Boolean(a.isBuyBoxWinner)) * 100 + Number(Boolean(a.dealDetails)) * 10 + Number(a.price?.savings?.percentage || 0);
      const bScore = Number(Boolean(b.isBuyBoxWinner)) * 100 + Number(Boolean(b.dealDetails)) * 10 + Number(b.price?.savings?.percentage || 0);
      return bScore - aScore;
    })[0] || null;
}

export function normalizeAmazonItem(item, category, { selectedSource = false } = {}) {
  const listing = chooseListing(item?.offersV2?.listings || []);
  const title = String(item?.itemInfo?.title?.displayValue || '').trim();
  const primary = item?.images?.primary || {};
  const photos = [primary.large, primary.medium, primary.small].filter(photo => photo?.url);
  const image = photos.reduce((best, photo) =>
    photo.width * photo.height > best.width * best.height ? photo : best, photos[0])?.url || '';
  const price = listing?.price?.money;
  const savings = listing?.price?.savings;
  const discount = Number(savings?.percentage || 0);
  const isDeal = Boolean(listing?.dealDetails) || /DEAL/i.test(String(listing?.type || ''));

  if (!item?.asin || !title || !image || !item?.detailPageURL || !price?.displayAmount) return null;
  if (!listing || !Number.isFinite(Number(price.amount)) || Number(price.amount) <= 0) return null;
  if (!selectedSource && (price.amount < 5 || (!isDeal && discount < 20) || discount < 12)) return null;

  return {
    asin: item.asin,
    title: improveOfferTitle(title),
    url: item.detailPageURL,
    image,
    category,
    price: price.displayAmount,
    priceAmount: Number(price.amount),
    basisAmount: Number(listing.price?.savingBasis?.money?.amount || 0),
    verifiedDeal: isDeal && price.currency === 'EUR' && listing.price?.savingBasis?.money?.currency === 'EUR',
    previousPrice: listing.price?.savingBasis?.money?.displayAmount || '',
    discount,
    savings: savings?.money?.displayAmount || '',
    dealType: String(listing?.type || ''),
    isPrime: String(listing?.dealDetails?.accessType || '').toUpperCase().includes('PRIME'),
    score: discount + (isDeal ? 35 : 0) + (listing.isBuyBoxWinner ? 10 : 0),
  };
}

export function formatAmazonCaption(offer) {
  const card = formatWebsiteDealText({
    title: offer.title,
    store: 'Amazon',
    price: offer.price,
    previousPrice: offer.previousPrice,
    savings: offer.savings,
    discount: offer.discount,
  });
  return `${card}\nPrecio Amazon comprobado: ${amazonCheckedAt(offer.checkedAt)}. El precio y la disponibilidad pueden cambiar; se aplican los mostrados en Amazon al comprar.`;
}

function amazonCheckedAt(value) {
  const date = Number.isFinite(Date.parse(value || '')) ? new Date(value) : new Date();
  return new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

export function formatAmazonTelegramCaption(offer) {
  const highlights = [
    offer.radarNote,
    offer.dealType === 'LIGHTNING_DEAL' ? 'Oferta flash' : '',
    offer.isPrime ? 'Consulta condiciones Prime' : '',
  ].filter(Boolean).join(' · ');
  const card = formatTelegramDealCard({
    title: offer.title,
    store: 'Amazon',
    category: offer.category,
    price: offer.price,
    previousPrice: offer.previousPrice,
    savings: offer.savings,
    discount: offer.discount,
    highlight: highlights,
    url: offer.url,
  });
  return `${card}\n\n⚠️ Precio Amazon comprobado: ${amazonCheckedAt(offer.checkedAt)}. Puede cambiar; se aplica el mostrado en Amazon al comprar.`.slice(0, 1024);
}
