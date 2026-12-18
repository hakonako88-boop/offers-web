import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { improveOfferTitle, telegramTitle } from './offer-presentation.mjs';
import { couponOptions } from './coupon-options.mjs';

const CARD_SIZE = 1200;
const PHOTO_HEIGHT = 760;
const TITLE_FONT = fileURLToPath(new URL('../public/fonts/BarlowCondensed-ExtraBold.ttf',import.meta.url));

function compact(value = '') {
  return String(value).replace(/\s+/gu, ' ').trim();
}

function escapeXml(value = '') {
  return compact(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function storeTheme(store = '') {
  const name = compact(store).toLowerCase();
  if (name === 'aliexpress') return { label: 'ALIEXPRESS', accent: '#ff4747', soft: '#fff0f0' };
  if (name === 'miravia') return { label: 'MIRAVIA', accent: '#7d2ae8', soft: '#f4edff' };
  if (name === 'amazon') return { label: 'AMAZON', accent: '#ff9900', soft: '#fff6e5' };
  return { label: compact(store).toUpperCase() || 'OFERTA', accent: '#ff5a4f', soft: '#fff0ed' };
}

function priceText(value = '') {
  return compact(value).replace(/\s*€/u, ' €');
}

function previousPriceLine(previousPrice = '') {
  const value = priceText(previousPrice);
  if (!value) return '';
  const safeValue = escapeXml(value);
  return [
    `<text x="600" y="1035" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="34" font-weight="700" fill="#676b68">Antes ${safeValue}</text>`,
    '<line x1="430" y1="1023" x2="770" y2="1023" stroke="#b9653c" stroke-width="3" stroke-linecap="round"/>',
  ].join('');
}

function discountBadge(discount = 0, accent = '#ff5a4f') {
  const amount = Math.round(Number(discount) || 0);
  if (amount <= 0 || amount >= 100) return '';
  return [
    `<rect x="930" y="534" width="206" height="100" rx="24" fill="#ed4b12"/>`,
    `<text x="1033" y="601" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="52" font-weight="900" fill="#ffffff">−${amount}%</text>`,
  ].join('');
}

function couponBadge(coupon = '', accent = '#ff5a4f') {
  const originalCode = couponOptions(coupon).codes[0] || '';
  const code = originalCode.length <= 20 ? escapeXml(originalCode) : '';
  if (!code) return '';
  return [
    `<rect x="64" y="1062" width="1072" height="72" rx="18" fill="#fff0d7" stroke="#e3b77c" stroke-width="2"/>`,
    `<text x="90" y="1109" font-family="Arial, Helvetica, sans-serif" font-size="26" font-weight="700" fill="#70421b">CUPÓN AL PAGAR</text>`,
    `<text x="1106" y="1110" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="38" font-weight="900" fill="#713108">${code}</text>`,
  ].join('');
}

export function dealImageTitleLines(title = '') {
  // The image is a shop window, not a copy of the supplier's full catalogue.
  const improved=compact(process.env.TELEGRAM_CLEAR_LAYOUT === 'false' ? improveOfferTitle(title) : telegramTitle(title));
  const candidate=improved.includes('…') ? compact(title).split(/[,|;]/u)[0] : improved;
  const selected=[];
  for(const word of candidate.split(' ').filter(Boolean)) {
    if(selected.length && [...selected,word].join(' ').length>64) break;
    selected.push(word);
  }
  const words = selected;
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line && `${line} ${word}`.length > 32 && !lines.length) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

export function cardOverlay({ title = '', store, price, extraHeight = 0 } = {}) {
  const theme = storeTheme(store);
  const currentPrice = escapeXml(priceText(price));
  return Buffer.from(`
    <svg width="${CARD_SIZE}" height="${CARD_SIZE+extraHeight}" viewBox="0 0 ${CARD_SIZE} ${CARD_SIZE+extraHeight}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="1200" height="1200" fill="none"/>
      <title>${escapeXml(title)} · ${currentPrice}</title>
      <rect x="0" y="0" width="1200" height="121" fill="#123e30"/>
      <rect x="48" y="40" width="58" height="58" rx="18" fill="#ff641c"/>
      <path d="M85 53a17 17 0 1 0 0 31" fill="none" stroke="#163c2f" stroke-width="8" stroke-linecap="round"/>
      <path d="m79 70 7 7 13-16" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="124" y="79" font-family="Arial, Helvetica, sans-serif" font-size="29" font-weight="900" fill="#ffffff">CHOLLOS AL DÍA</text>
      <rect x="860" y="40" width="292" height="58" rx="29" fill="#ff7a2c"/>
      <text x="1006" y="79" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="29" font-weight="800" fill="#123e30">${escapeXml(theme.label)}</text>
      <line x1="0" y1="120" x2="1200" y2="120" stroke="#ff641c" stroke-width="4"/>
      <g transform="translate(0 ${extraHeight})">
      <rect x="48" y="922" width="1104" height="218" rx="28" fill="#fff5ec" stroke="#f66116" stroke-width="5"/>
      <path d="M296 938V1124" stroke="#e78c55" stroke-width="4" stroke-dasharray="9 10"/>
      <path d="M185 947l-44 55h29l-10 34 47-57h-30z" fill="#f66116"/>
      <text x="172" y="1094" text-anchor="middle" font-family="Arial, sans-serif" font-size="39" font-weight="800" fill="#123e30">Precio</text>
      <text x="724" y="1081" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${Math.min(146,Math.floor(1080/Math.max(1,priceText(price).length)))}" font-weight="900" fill="#b63000">${currentPrice}</text>
      <rect x="0" y="1150" width="1200" height="50" fill="#123e30"/>
      <text x="48" y="1183" font-family="Arial, Helvetica, sans-serif" font-size="25" font-weight="700" fill="#ffffff">@aldiachollos</text>
      <text x="1152" y="1183" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="24" fill="#ffffff">chollosaldia.com · Publicidad</text>
      </g>
    </svg>
  `);
}

async function imageBytesFromUrl(imageUrl, fetchImpl = fetch) {
  const response = await fetchImpl(imageUrl, {
    headers: {
      accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
      'user-agent': 'ChollosAlDiaBot/1.0 (+https://chollosaldia.com/aviso-legal)',
    },
    signal: AbortSignal.timeout(15_000),
  });
  const contentType = response.headers.get('content-type') || '';
  if (!response.ok || !contentType.toLowerCase().startsWith('image/')) {
    throw new Error(`La fotografía del producto respondió ${response.status}.`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 2_000) throw new Error('La fotografía del producto es demasiado pequeña.');
  return bytes;
}

/** Builds a square Telegram-ready JPEG from the shop's clean product image.
 * The external channel image is never required: the caller should pass the
 * official catalogue image whenever it is available. */
export async function createDealImageCard({
  title = '',
  imageUrl = '',
  imageBytes,
  imageBuffer,
  store,
  price,
  previousPrice = '',
  discount = 0,
  coupon = '',
  fetchImpl = fetch,
} = {}) {
  const suppliedImage = imageBytes || imageBuffer;
  const input = suppliedImage ? Buffer.from(suppliedImage) : await imageBytesFromUrl(imageUrl, fetchImpl);
  const imageTitle=dealImageTitleLines(title).join('\n');
  const titleImage = title ? await sharp({text:{text:`<span foreground="#172c24" weight="heavy">${escapeXml(imageTitle)}</span>`,font:'Barlow Condensed ExtraBold 76',fontfile:TITLE_FONT,width:1072,height:process.env.TELEGRAM_CLEAR_LAYOUT !== 'false' && !imageTitle.includes('\n') ? 86 : 170,align:'left',rgba:true,wrap:'word-char'}}).png().toBuffer() : null;
  const top = process.env.TELEGRAM_CLEAR_LAYOUT === 'false' ? 340 :
    titleImage ? 170 + (await sharp(titleImage).metadata()).height : 140;
  const product = await sharp(input, { failOn: 'none' })
    .rotate()
    .trim({ threshold: 8 })
    .resize({
      width: 1080,
      height: 900 - top,
      fit: 'contain',
      background: '#ffffff',
      withoutEnlargement: false,
    })
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
    .toBuffer();

  const extraHeight = 0;
  const titleLayers = titleImage ? [{input:titleImage,left:64,top:151}] : [];

  return sharp({
    create: {
      width: CARD_SIZE,
      height: CARD_SIZE+extraHeight,
      channels: 3,
      background: '#ffffff',
    },
  })
    .composite([
      { input: product, left: 60, top },
      { input: cardOverlay({ title, store, price, extraHeight }), left: 0, top: 0 },
      ...titleLayers,
    ])
    .jpeg({ quality: 91, chromaSubsampling: '4:4:4', mozjpeg: true })
    .toBuffer();
}

export function dealImageCardFilename(store = '', id = '') {
  const safeStore = compact(store).toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'oferta';
  const safeId = compact(id).replace(/[^a-z0-9_-]+/gi, '-').slice(0, 80) || Date.now();
  return `${safeStore}-${safeId}-telegram.jpg`;
}
