import { isGamingOffer } from './editorial-interest.mjs';
import { coverTitle, tidy, saving, photoRef, offerTopic, shownPrice } from './instagram-design.mjs';

import { createHash } from 'node:crypto';
const TIME_ZONE = 'Europe/Madrid';

export function assetName(o) {
  const hash=createHash('sha256').update(JSON.stringify([publicOfferId(o),o.title,o.store,o.price,o.image,o.date,o.previousPrice,o.previous_price,o.priceCondition,o.coupon])).digest('hex');
  return hash.slice(0,24)+'.jpg';
}

function compact(value = '') {
  return String(value).replace(/\s+/gu, ' ').trim();
}

export function publicOfferId(offer = {}) {
  return String(offer.chollometroId || offer.source_product_id || offer.message_id || '')
    .trim()
    .replace(/[^a-z0-9._~-]+/giu, '-')
    .replace(/^-+|-+$/gu, '');
}

export function instagramImageUrl(offer = {}, siteUrl = 'https://chollosaldia.com') {
  const image = compact(offer.image);
  if (!image) return '';
  try {
    const url = new URL(image, `${String(siteUrl).replace(/\/$/u, '')}/`);
    return url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

function offerDiscount(offer = {}) {
  const text = `${offer.text || ''} ${offer.discount || ''}`;
  const explicit = Number(text.match(/(?:−|-|DESCUENTO:\s*)(\d{1,2})\s*%/iu)?.[1] || 0);
  return Number.isFinite(explicit) ? explicit : 0;
}

function stamp(offer = {}) {
  const raw = Number(offer.date);
  return Number.isFinite(raw) ? (raw > 10_000_000_000 ? raw : raw * 1000) : 0;
}

export function selectInstagramOffer(offers = [], state = {}, { now = new Date(), siteUrl = 'https://chollosaldia.com' } = {}) {
  const publishedIds = new Set((state.published || []).map((entry) => String(entry.offerId || '')));
  const recentCutoff = now.getTime() - 72 * 60 * 60 * 1000;
  const last = [...(state.published || [])].filter(p=>p.publishedAt && p.title)
    .sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt))[0];
  const repeated = o => {
    if(!last) return 0;
    const topic = offerTopic(o)[0];
    const sameTopic = topic !== 'Compras' && topic === offerTopic(last)[0];
    const sameShop = o.store && o.store === last.store;
    return (sameTopic ? 3_600_000 : 0) + (sameShop ? 900_000 : 0);
  };
  return offers
    .filter((offer) => {
      const id = publicOfferId(offer);
      return id
        && !publishedIds.has(id)
        && !isGamingOffer(offer)
        // No promocionar bebidas con alcohol desde el publicador general.
        && !/\b(?:cervezas?|alhambra especial|mahou maestra|whisk(?:e)?y|ginebra|vodka|ron añejo|vino (?:tinto|blanco|rosado)|licor|champ[aá]n)\b/iu.test(compact(offer.title))
        && stamp(offer) >= recentCutoff && stamp(offer) <= now.getTime()
        && !offer.expired && !offer.removed && !offer.hidden
        && !/^(?:expired|deleted|rejected|inactive|sold_out)$/iu.test(compact(offer.status))
        && compact(offer.title).length >= 8
        && shownPrice(offer.price)
        && instagramImageUrl(offer, siteUrl)
        && !/daily-summary|campaign/iu.test(String(offer.source || ''));
    })
    .sort((left, right) => {
      const leftScore = offerDiscount(left) * 1_000 + stamp(left) - repeated(left);
      const rightScore = offerDiscount(right) * 1_000 + stamp(right) - repeated(right);
      return rightScore - leftScore;
    })[0] || null;
}

export function instagramPublicationWindow(state = {}, { now = new Date(), force = false } = {}) {
  if (force) return { allowed: true, reason: 'manual-force' };
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).reduce((all, part) => ({ ...all, [part.type]: part.value }), {});
  const hour = Number(parts.hour);
  if (hour < 9 || hour >= 22) return { allowed: false, reason: 'quiet-hours' };
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const today = new Set((state.published || []).filter(entry=>{
    const stamp = Date.parse(entry.publishedAt || '');
    if (!Number.isFinite(stamp)) return false;
    const local = new Intl.DateTimeFormat("sv-SE",{timeZone:TIME_ZONE}).format(stamp);
    return local===date;
  }).map((entry,i)=>entry.mediaId || "single-"+i));
  if (today.size >= 4) return { allowed: false, reason: 'daily-limit' };
  const lastPublishedAt = Math.max(0, ...(state.published || []).map((entry) => Date.parse(entry.publishedAt || '') || 0));
  if (lastPublishedAt && now.getTime() - lastPublishedAt < 3 * 60 * 60 * 1000) {
    return { allowed: false, reason: 'publication-interval' };
  }
  return { allowed: true, reason: 'slot-available' };
}

export function instagramCaption(offer = {}, siteUrl = 'https://chollosaldia.com') {
  const id = publicOfferId(offer);
  const title = compact(offer.title).slice(0, 150);
  const store = compact(offer.store || 'Tienda');
  const price = compact(offer.price);
  const [topic,tip,tag] = offerTopic(offer);
  const old = saving(offer);
  const raw = tidy(offer.coupon);
  const coupon = /^[A-Z0-9][A-Z0-9_-]{2,23}$/iu.test(raw) && (!offer.couponExpiresAt || Date.parse(offer.couponExpiresAt)>Date.now()) ? raw : "";
  const detailUrl = `${String(siteUrl).replace(/\/$/u, '')}/oferta/${encodeURIComponent(id)}/`;
  const name=coverTitle(title);
  const ref=photoRef(id);
  const shopTag=store.replace(/[^\p{L}\p{N}]/gu,'');
  return [
    name + " · " + price + (offer.store ? " en " + store : "") + (old ? "\n📛 Antes: "+old.before : ""),
    "🔎 Abre chollosaldia.com/instagram y toca la foto del producto. Busca "+ref+".",
    'Publicidad · Enlace de afiliado',
    [name !== title && !title.startsWith(name+" ·") ? title : "",
      coupon ? "✂️ Código: "+coupon+" · comprueba las condiciones en la cesta." : "",
      offer.priceCondition ? tidy(offer.priceCondition).slice(0,200) : ""].filter(Boolean).join("\n"),
    tip,
    "Ficha: "+detailUrl,
    ["Guárdalo para comparar precios y sigue la cuenta si buscas más ofertas de "+topic.toLowerCase()+".",
     "¿Con quién compartirías esta oferta? Envíale la foto y la referencia.",
     "¿Qué modelo te gustaría que comparásemos la próxima vez? Te leemos en comentarios."
    ][parseInt(ref.slice(-2),36)%3],
    [...new Set(["#ChollosAlDia",tag,shopTag && "#"+shopTag])].filter(Boolean).join(" "),
  ].filter(Boolean).join("\n\n").slice(0,2000);
}
