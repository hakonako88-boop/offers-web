import {brickOnly} from './brick-route.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { automaticInterest, interestFamily, selectInterestingOffers } from './editorial-interest.mjs';
import { editorialReason } from './editorial-selection.mjs';
import { couponOptions } from './coupon-options.mjs';

const ROOT = process.cwd();
const OFFERS_FILE = path.join(ROOT, 'data', 'offers.json');
const POSTS_FILE = path.join(ROOT, 'data', 'posts.json');
const STATE_FILE = path.join(ROOT, 'data', 'daily-summary-state.json');
const TIME_ZONE = 'Europe/Madrid';
const MAX_OFFERS = process.env.DAILY_TOP_FIVE === 'false' ? 3 : 5;
const MAX_PER_STORE = 2;
const SITE_URL = 'https://chollosaldia.com';

function readJson(file, fallback) {
  try { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback; } catch { return fallback; }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function madridParts(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date).reduce((result, part) => ({ ...result, [part.type]: part.value }), {});
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), minute: Number(parts.minute) };
}

export function previousMadridDate(date) {
  const currentDate = madridParts(date).date;
  const middayUtc = new Date(`${currentDate}T12:00:00Z`);
  middayUtc.setUTCDate(middayUtc.getUTCDate() - 1);
  return middayUtc.toISOString().slice(0, 10);
}

function numericPrice(value = '') {
  const raw = String(value).replace(/\u00a0|\s/gu, '').replace(/[^0-9,.-]/gu, '');
  if (!raw) return 0;
  const comma = raw.lastIndexOf(',');
  const dot = raw.lastIndexOf('.');
  return Number(comma > dot ? raw.replaceAll('.', '').replace(',', '.') : raw.replaceAll(',', '')) || 0;
}

function offerMetrics(offer) {
  const price = numericPrice(offer.price);
  const previous = numericPrice(offer.previousPrice);
  const saving = previous > price ? previous - price : 0;
  const discount = saving > 0 ? Math.round((saving / previous) * 100) : 0;
  return { price, previous, saving, discount };
}

function euroAmount(value) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(value);
}

function cleanTitle(value = '', maximum = 92) {
  const clean = String(value).replace(/[*_`<>#[\]]/gu, '').replace(/\s+/gu, ' ').trim();
  if (clean.length <= maximum) return clean;
  const cut = [...clean].slice(0, maximum - 1).join('');
  const words = cut.replace(/\s+\S*$/u,'').replace(/[ ,|·:–-]+$/u,'');
  return (words || cut) + '…';
}

function escapeHtml(value = '') {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function escapeXml(value = '') {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

function titleLines(value = '', maximum = 38) {
  const words = cleanTitle(value, 120).split(/\s+/u);
  const lines = [];
  for (const word of words) {
    if (!lines.length) {
      lines.push(word);
      continue;
    }
    const candidate = `${lines.at(-1)} ${word}`.trim();
    if (candidate.length <= maximum) lines[lines.length - 1] = candidate;
    else if (lines.length < 2) lines.push(word);
  }
  if (words.join(' ').length > lines.join(' ').length && lines.length) lines[lines.length - 1] = `${lines.at(-1).slice(0, maximum - 1)}…`;
  return lines.slice(0, 2);
}

async function summaryImageInput(value = '', fetchImpl = fetch) {
  if (String(value).startsWith('/')) return fs.readFileSync(path.join(ROOT, 'public', String(value).replace(/^\/+/, '')));
  const response = await fetchImpl(String(value), { signal: AbortSignal.timeout(15_000), headers: { 'user-agent': 'ChollosAlDiaBot/1.0' } });
  if (!response.ok) throw new Error(`La foto del resumen respondió ${response.status}.`);
  return Buffer.from(await response.arrayBuffer());
}

export async function createDailySummaryCard(offers, targetDate, { fetchImpl = fetch } = {}) {
  const displayDate = new Date(`${targetDate}T12:00:00Z`).toLocaleDateString('es-ES', {
    day: 'numeric', month: 'long', timeZone: TIME_ZONE,
  }).toUpperCase();
  const composites = [];
  const count = Math.min(offers.length, MAX_OFFERS);
  const height = 270 + count * 310;
  for (const [index, offer] of offers.slice(0, count).entries()) {
    try {
      const image = await sharp(await summaryImageInput(offer.image, fetchImpl), { failOn: 'none' })
        .rotate().resize({ width: 275, height: 245, fit: 'contain', background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
      composites.push({ input: image, left: 54, top: 205 + index * 310 });
    } catch {
      // The row remains readable even when one merchant CDN is unavailable.
    }
  }
  const rows = offers.slice(0, count).map((offer, index) => {
    const y = 190 + index * 310;
    const { saving, discount } = offerMetrics(offer);
    const lines = titleLines(offer.title, 32).map((line, lineIndex) =>
      `<text x="390" y="${y + 70 + lineIndex * 46}" font-family="Arial,sans-serif" font-size="34" font-weight="800" fill="#18213e">${escapeXml(line)}</text>`).join('');
    const previous = numericPrice(offer.previousPrice) > numericPrice(offer.price)
      ? `<text x="365" y="${y + 221}" font-family="Arial,sans-serif" font-size="25" fill="#7b8495">Antes ${escapeXml(offer.previousPrice)}</text>` : '';
    const primaryCoupon = couponOptions(offer.coupon).codes[0];
    const coupon = primaryCoupon ? `<rect x="760" y="${y + 195}" width="370" height="54" rx="16" fill="#fff2df"/><text x="945" y="${y + 232}" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" font-weight="800" fill="#9a4d00">${primaryCoupon.length <= 18 ? `CUPÓN ${escapeXml(primaryCoupon)}` : 'VER CUPÓN EN FICHA'}</text>` : '';
    const badge = discount >= 18 ? `<rect x="1000" y="${y + 130}" width="130" height="50" rx="25" fill="#eafff3"/><text x="1065" y="${y + 164}" text-anchor="middle" font-family="Arial,sans-serif" font-size="25" font-weight="900" fill="#087a46">−${discount}%</text>` : '';
    return `<rect x="35" y="${y}" width="1130" height="280" rx="30" fill="#ffffff" stroke="#e6e8ee" stroke-width="3"/>
      <circle cx="350" cy="${y + 42}" r="20" fill="#a74325"/><text x="350" y="${y + 50}" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" font-weight="900" fill="#fff">${index + 1}</text>
      ${badge}${lines}<text x="365" y="${y + 184}" font-family="Arial,sans-serif" font-size="51" font-weight="900" fill="#b63000">${escapeXml(offer.price)}</text>${previous}${coupon}
      <text x="365" y="${y + 265}" font-family="Arial,sans-serif" font-size="20" fill="#68635f">${escapeXml(cleanTitle(`${offer.store || 'Oferta'} · ${editorialReason(offer)}`, 72))}</text>`;
  }).join('');
  const overlay = Buffer.from(`<svg width="1200" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect width="1200" height="${height}" fill="#f7f6f3"/><rect width="1200" height="165" fill="#123e30"/>
    <text x="55" y="72" font-family="Arial,sans-serif" font-size="53" font-weight="900" fill="#fff">TOP ${count}  /  CHOLLOS DEL DÍA</text>
    <text x="57" y="126" font-family="Arial,sans-serif" font-size="28" font-weight="700" fill="#ffb59f">${escapeXml(displayDate)} · Selección ChollosAlDía</text>
    ${rows}<rect x="35" y="${height-70}" width="1130" height="50" rx="20" fill="#123e30"/><text x="600" y="${height-35}" text-anchor="middle" font-family="Arial,sans-serif" font-size="25" font-weight="800" fill="#fff">CHOLLOSALDIA.COM · @ALDIACHOLLOS</text>
  </svg>`);
  return sharp({ create: { width: 1200, height, channels: 3, background: '#f6f7fb' } })
    .composite([{ input: overlay, left: 0, top: 0 }, ...composites]).jpeg({ quality: 91, mozjpeg: true }).toBuffer();
}

function validHttpUrl(value = '') {
  try { return ['http:', 'https:'].includes(new URL(String(value)).protocol); } catch { return false; }
}

function titlePriceMatches(offer) {
  const shown = [...String(offer.title || '').matchAll(/(\d{1,4}(?:[.,]\d{2}))\s*€/gu)]
    .map((match) => numericPrice(match[1])).filter(Boolean);
  const price = numericPrice(offer.price);
  return !shown.length || shown.some((amount) => Math.abs(amount - price) <= Math.max(0.05, price * 0.02));
}

function offerScore(offer) {
  const price = numericPrice(offer.price);
  const previous = numericPrice(offer.previousPrice);
  const saving = previous > price ? previous - price : 0;
  const discount = saving > 0 ? (saving / previous) * 100 : 0;
  const couponBonus = String(offer.coupon || '').trim() ? 20 : 0;
  return Math.round(discount * 2 + Math.min(saving, 250) + couponBonus + automaticInterest(offer) * 35);
}

export function selectDailyOffers(offers, targetDate, maximum = 3) {
  const eligible = selectInterestingOffers(offers
    .filter((offer) => madridParts(new Date(Number(offer.date) * 1000)).date === targetDate)
    .filter((offer) => cleanTitle(offer.title, 500).length >= 5 && numericPrice(offer.price) > 0
      && String(offer.image || '').trim() && validHttpUrl(offer.url) && titlePriceMatches(offer))
    .filter((offer) => {
      const price = numericPrice(offer.price);
      const previous = numericPrice(offer.previousPrice);
      const discount = previous > price ? ((previous - price) / previous) * 100 : 0;
      const coupon = String(offer.coupon || '').trim();
      const store = String(offer.store || '').toLowerCase();
      // Marketplace feeds sometimes report an inflated reference price. A
      // dubious PVP must not win the nightly "best deals" ranking.
      const credibleMarketplacePrice = !store.includes('aliexpress')
        || (discount <= 50 && previous <= price * 2);
      // High-priced catalogue products are especially prone to comparing the
      // offer with a launch price, another capacity or a business bundle. Do
      // not award the nightly top position when that reference exceeds twice
      // the current price. A coupon cannot verify a reference price.
      const credibleHighValueReference = price <= 250 || !previous || previous <= price * 2;
      const meaningfulDeal = discount >= 20 || (coupon && automaticInterest(offer) >= 2 && discount >= 10);
      return automaticInterest(offer) >= 0 && credibleMarketplacePrice && credibleHighValueReference && meaningfulDeal;
    })
    .map((offer) => ({ ...offer, summaryScore: offerScore(offer) })))
    .sort((left, right) => right.summaryScore - left.summaryScore || Number(right.date) - Number(left.date));

  const selected = [];
  const selectedIds = new Set();
  const storeCounts = new Map();
  const familyCounts = new Map();
  const add = (offer) => {
    const identity = String(offer.source_product_id || offer.url);
    if (selectedIds.has(identity)) return false;
    const store = String(offer.store || 'Oferta');
    if ((storeCounts.get(store) || 0) >= MAX_PER_STORE) return false;
    const family = interestFamily(offer);
    if (family !== 'otros' && (familyCounts.get(family) || 0) >= 1) return false;
    selected.push(offer);
    selectedIds.add(identity);
    storeCounts.set(store, (storeCounts.get(store) || 0) + 1);
    familyCounts.set(family, (familyCounts.get(family) || 0) + 1);
    return true;
  };
  // La primera vuelta da espacio a la mejor oferta de cada comercio. Después
  // se completan los huecos por puntuación, con un máximo de dos por tienda.
  for (const offer of eligible) {
    if (!storeCounts.has(String(offer.store || 'Oferta'))) add(offer);
    if (selected.length >= maximum) return selected;
  }
  for (const offer of eligible) {
    add(offer);
    if (selected.length >= maximum) break;
  }
  return selected;
}

export function buildDailySummary(offers, targetDate) {
  offers = offers.slice(0, MAX_OFFERS);
  const headingText = targetDate >= '2026-11-19' && targetDate <= '2026-11-30'
    ? `ESPECIAL ${targetDate === '2026-11-30' ? 'CYBER MONDAY' : 'BLACK FRIDAY'} · TOP ${offers.length}`
    : `TOP ${offers.length} CHOLLOS DEL DÍA`;
  const displayDate = new Date(`${targetDate}T12:00:00Z`).toLocaleDateString('es-ES', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: TIME_ZONE,
  });
  const lines = offers.map((offer, index) => {
    const { previous, discount, saving } = offerMetrics(offer);
    const price = numericPrice(offer.price);
    const primaryCoupon = couponOptions(offer.coupon).codes[0];
    if (offers.length > 3) {
      const code = primaryCoupon && primaryCoupon.length <= 32 ? ' · 🎟 <code>'+escapeHtml(primaryCoupon)+'</code>' : '';
      const saved = saving > 0 ? ' · Ahorras '+escapeHtml(euroAmount(saving)) : '';
      const label = index ? (index+1)+'.' : '⭐';
      return label+' <a href="'+escapeHtml(offer.url)+'">'+escapeHtml(cleanTitle(offer.title,44))+'</a>\n<b>'+escapeHtml(offer.price)+'</b>'+saved+code;
    }
    const coupon = primaryCoupon ? `\n🎟 Cupón: ${escapeHtml(primaryCoupon)}` : '';
    const before = previous > price ? ` · <s>${escapeHtml(offer.previousPrice)}</s>` : '';
    const savingLine = `\n💡 ${escapeHtml(editorialReason(offer))}`;
    const label = index === 0 ? '⭐ MEJOR CHOLLO' : `🔥 CHOLLO ${index + 1}`;
    return `<b>${label}</b>\n<b>${escapeHtml(cleanTitle(offer.title, 52))}</b>\n💶 <b>${escapeHtml(offer.price)}</b>${before}${discount ? ` · −${discount}%` : ''}${savingLine}${coupon}\n<a href="${escapeHtml(offer.url)}">${escapeHtml(offer.store || 'Oferta')} · VER OFERTA</a>`;
  });
  const telegram = `🏆 <b>${headingText}</b>\n${escapeHtml(displayDate)}\n\n${lines.join('\n\n')}\n\n⚠️ Confirma precio, cupón y envío en la tienda.\n@aldiachollos · #Publi`;
  const body = offers.map((offer, index) => {
    const { previous, discount, saving } = offerMetrics(offer);
    const { codes, cashback } = couponOptions(offer.coupon);
    const coupon = codes.length ? ` Código publicado: ${codes[0]}.${codes.length > 1 ? ` Alternativas: ${codes.slice(1).join(', ')}. Usa solo un código, no los sumes.` : ''} Comprueba su aplicación en la cesta.` : '';
    const cashbackNote = cashback.length ? ' El cashback se consulta aparte; no es un código ni una rebaja inmediata en caja.' : '';
    const before = previous > numericPrice(offer.price) ? ` frente a ${offer.previousPrice} registrados anteriormente` : '';
    return `${index + 1}. ${cleanTitle(offer.title, 160)}\n\nPrecio publicado: ${offer.price} en ${offer.store || 'la tienda'}${before}. ${saving > 0 ? `Ahorro calculado: ${euroAmount(saving)} (${discount} %).` : ''}${coupon}${cashbackNote}\n\nPor qué entra en la selección: ${editorialReason(offer)} Consulta la ficha enlazada más abajo para revisar la variante, el precio actual, los gastos de envío y la disponibilidad.`;
  }).join('\n\n');
  const editorialDay = [2, 4, 6].includes(new Date(`${targetDate}T12:00:00Z`).getUTCDay());
  const editorialPost = editorialDay && offers.length >= 3;
  return {
    telegram,
    album: offers.map((offer, index) => {
      const price = numericPrice(offer.price);
      const previous = numericPrice(offer.previousPrice);
      const discount = previous > price ? Math.round(((previous - price) / previous) * 100) : 0;
      const primaryCoupon = couponOptions(offer.coupon).codes[0];
      const coupon = primaryCoupon ? `\n🎟 <b>Cupón:</b> <code>${escapeHtml(primaryCoupon)}</code>` : '';
      const heading = index === 0 ? `🏆 <b>${headingText}</b>\n${escapeHtml(displayDate)}\n\n` : '';
      const before = previous > price ? `\n<s>${escapeHtml(offer.previousPrice)}</s>${discount ? ` · 🔻 ${discount}%` : ''}` : '';
      return {
        type: 'photo',
        media: String(offer.image || '').startsWith('/') ? `${SITE_URL}${offer.image}` : String(offer.image || ''),
        parse_mode: 'HTML',
        caption: `${heading}<b>${index + 1}. ${escapeHtml(cleanTitle(offer.title, 76))}</b>\n\n🔥 <b>${escapeHtml(offer.price)}</b>${before}${coupon}\n💡 ${escapeHtml(editorialReason(offer))}\n🛍 ${escapeHtml(offer.store || 'Oferta')}\n\n👉 <a href="${escapeHtml(offer.url)}"><b>VER OFERTA</b></a>${index === offers.length - 1 ? '\n\n🔔 @aldiachollos · #Publi' : ''}`,
      };
    }),
    keyboard: { inline_keyboard: offers.map((offer, index) => [{
      text: `${index === 0 ? '⭐' : '🛒'} ${offer.price} · VER EN ${String(offer.store || 'TIENDA').toUpperCase()}`.slice(0, 60),
      url: offer.url,
    }]) },
    post: {
      id: editorialPost ? `mejores-productos-dia-${targetDate}` : `resumen-diario-${targetDate}`,
      source_product_id: `daily-summary:${targetDate}`,
      date: Math.floor(Date.now() / 1000),
      title: editorialPost ? `Top ${offers.length} productos rebajados del ${displayDate}` : `Las mejores ofertas del ${displayDate}`,
      body: `Selección de Chollos al Día del ${displayDate}. Reunimos productos con fotografía, precio publicado y ficha individual para ayudarte a comparar antes de comprar.\n\n${body}\n\nCómo aprovechar estas rebajas\n\nEl precio y el stock pueden cambiar. Antes de comprar, revisa la variante, el envío y el total de la cesta. Si hay cupón, confirma que se haya aplicado. Las fichas enlazadas muestran los datos de cada oferta y permiten volver a comprobarlos.`,
      image: offers[0].image,
      images: offers.map((offer) => offer.image).filter(Boolean),
      offer_ids: offers.map((offer) => String(offer.source_product_id || offer.message_id || '')).filter(Boolean),
      url: 'https://chollosaldia.com/',
      source: editorialPost ? 'daily-editorial' : 'daily-summary',
    },
  };
}

async function telegramRequest(token, method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(`Telegram ${method} failed: ${data.description || response.status}`);
  return data.result;
}

async function sendTelegramAlbum(token, channelId, media) {
  return telegramRequest(token, 'sendMediaGroup', {
    chat_id: channelId, media, disable_notification: true,
  });
}

async function sendProfessionalSummary(token, channelId, summary, card) {
  const form = new FormData();
  form.set('chat_id', String(channelId));
  form.set('caption', summary.telegram);
  form.set('parse_mode', 'HTML');
  form.set('disable_notification', 'true');
  form.set('reply_markup', JSON.stringify(summary.keyboard));
  form.set('photo', new Blob([card], { type: 'image/jpeg' }), 'mejores-chollos-del-dia.jpg');
  const response = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: form });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(`Telegram sendPhoto failed: ${data.description || response.status}`);
  return [data.result];
}

async function main() {
  const now = new Date();
  const force = String(process.env.DAILY_SUMMARY_FORCE || '').toLowerCase() === 'true';
  const current = madridParts(now);
  // GitHub scheduled jobs can start late. Keep the same Madrid day eligible
  // after 21:45 instead of silently discarding a delayed run.
  if (!force && (current.hour < 21 || (current.hour === 21 && current.minute < 45))) {
    console.log(`Resumen omitido: en Madrid son las ${String(current.hour).padStart(2, '0')}:${String(current.minute).padStart(2, '0')}.`);
    return;
  }

  const targetDate = String(process.env.DAILY_SUMMARY_DATE || '').trim()
    || current.date;
  const state = readJson(STATE_FILE, { publishedDates: [] });
  const posts = readJson(POSTS_FILE, []);
  if ((state.publishedDates || []).includes(targetDate) || posts.some((post) => post.id === `resumen-diario-${targetDate}` || post.id === `mejores-productos-dia-${targetDate}`)) {
    console.log(`El resumen ${targetDate} ya estaba publicado.`);
    return;
  }

  const selected = selectDailyOffers(readJson(OFFERS_FILE, []).filter(o=>!brickOnly(o)), targetDate, MAX_OFFERS);
  if (selected.length < 2) {
    console.log(`Resumen omitido: solo hay ${selected.length} oferta completa del ${targetDate}.`);
    return;
  }

  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const channelId = String(process.env.TELEGRAM_CHANNEL_ID || '').trim();
  if (!token || !channelId) throw new Error('Faltan TELEGRAM_BOT_TOKEN o TELEGRAM_CHANNEL_ID.');
  const summary = buildDailySummary(selected, targetDate);
  let card;
  try {
    card = await createDailySummaryCard(selected, targetDate);
  } catch (error) {
    console.warn(`No se pudo crear la portada única; se usa el álbum de respaldo: ${error.message}`);
  }
  const messages = card ? await sendProfessionalSummary(token, channelId, summary, card)
    : await sendTelegramAlbum(token, channelId, summary.album);
  summary.post.message_id = messages[0].message_id;
  writeJson(POSTS_FILE, [summary.post, ...posts]);
  writeJson(STATE_FILE, {
    publishedDates: [...new Set([...(state.publishedDates || []), targetDate])].slice(-90),
    lastPublishedAt: now.toISOString(),
    lastMessageId: messages[0].message_id,
    lastOfferIds: selected.map((offer) => offer.source_product_id || offer.url),
  });
  console.log(`Resumen ${targetDate} publicado con ${selected.length} ofertas.`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
