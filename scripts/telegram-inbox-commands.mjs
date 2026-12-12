import crypto from 'node:crypto';
import { formatTelegramDealCard, formatWebsiteDealText, improveOfferTitle } from './offer-presentation.mjs';
import { isMiraviaAwinUrl } from './miravia-affiliate-resolver.mjs';

const DEFAULT_POST_IMAGE_URL = 'https://chollosaldia.com/og.png';

function compact(value = '') {
  return String(value).replace(/\s+/gu, ' ').trim();
}

export function isReliableProductTitle(value = '') {
  const title = compact(value);
  return title.length >= 5
    && !/^https?:\/\//iu.test(title)
    && !/^(?:ahorra|ofert[oó]n|oferta|chollo|descuento|precio)\b/iu.test(title)
    && !/^(?:amazon|aliexpress|miravia)(?:\s+(?:españa|espana|es))?$/iu.test(title);
}

/** A forwarded card may be left pending and then accidentally be completed
 * with the next unrelated short URL. Never combine its price or photo with an
 * officially identified AliExpress product unless their meaningful words
 * overlap. This is deliberately a safety guard: a false negative asks for a
 * direct link, while a false positive could publish a wrong price. */
export function metadataMatchesOfficialProduct(officialTitle = '', forwardedTitle = '') {
  if (!isReliableProductTitle(officialTitle) || !isReliableProductTitle(forwardedTitle)) return true;
  const ignored = new Set(['para', 'con', 'sin', 'desde', 'hasta', 'oferta', 'precio', 'producto', 'miravia', 'aliexpress', 'amazon']);
  const words = (value) => new Set(String(value)
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .match(/[a-z0-9]{3,}/gu)
    ?.filter((word) => !ignored.has(word)) || []);
  const official = words(officialTitle);
  const forwarded = words(forwardedTitle);
  if (!official.size || !forwarded.size) return true;
  const overlap = [...official].filter((word) => forwarded.has(word)).length;
  return overlap >= 2 || (overlap >= 1 && (official.size <= 3 || forwarded.size <= 3));
}

/** Keeps facts supplied by the shop/API ahead of text copied from a forwarded
 * card. Forwarded titles are only a fallback: source channels often truncate
 * or embellish them, which made AliExpress posts look inaccurate. */
export function mergeProductMetadata(official = {}, forwarded = {}) {
  const result = { ...official };
  if (!isReliableProductTitle(result.title) && isReliableProductTitle(forwarded.title)) result.title = forwarded.title;
  if (!compact(result.description) && compact(forwarded.description)) result.description = forwarded.description;
  if (!compact(result.imageUrl) && compact(forwarded.imageUrl)) result.imageUrl = forwarded.imageUrl;
  if (!compact(result.coupon) && compact(forwarded.coupon)) result.coupon = forwarded.coupon;
  if (!(Number(result.price) > 0) && Number(forwarded.price) > 0) result.price = Number(forwarded.price);
  if (!(Number(result.previousPrice) > Number(result.price)) && Number(forwarded.previousPrice) > Number(result.price)) {
    result.previousPrice = Number(forwarded.previousPrice);
  }
  return result;
}

function parseAmount(value = '') {
  const clean = String(value)
    .replace(/\u00a0/g, '')
    .replace(/\s/g, '')
    .replace(/[^0-9,.-]/g, '');
  if (!clean) return 0;

  const lastComma = clean.lastIndexOf(',');
  const lastDot = clean.lastIndexOf('.');
  const normalized = lastComma >= 0 && lastDot >= 0
    ? (lastComma > lastDot ? clean.replaceAll('.', '').replace(',', '.') : clean.replaceAll(',', ''))
    : clean.replace(',', '.');
  const amount = Number.parseFloat(normalized);
  return Number.isFinite(amount) ? amount : 0;
}

function euro(amount) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount);
}

export function commandCodeMatches(received, expected) {
  const left = Buffer.from(String(received || ''));
  const right = Buffer.from(String(expected || ''));
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

export function firstUrl(text) {
  const match = String(text).match(/https?:\/\/[^\s<>]+/i);
  return match ? match[0].replace(/[),.;!?]+$/u, '') : '';
}

/** Reads a normal URL as well as the hidden destination of Telegram's
 * clickable text (for example, a forwarded “Ver aquí en Amazon” button). */
export function urlFromTelegramMessage(message = {}, text = '') {
  // When a card shows its real shop URL in the text, it is more reliable than
  // Telegram's hidden preview/button URL. A forwarded preview can retain a
  // stale hidden target from another offer even though the visible product
  // link is correct.
  const visibleShopUrl = [...String(text).matchAll(/https?:\/\/[^\s<>]+/giu)]
    .map((match) => match[0].replace(/[),.;!?]+$/u, ''))
    .find((url) => ['Amazon', 'AliExpress', 'Miravia'].includes(storeFromUrl(url)));
  if (visibleShopUrl) return visibleShopUrl;
  const keyboardUrl = message.reply_markup?.inline_keyboard
    ?.flat()
    ?.find((button) => typeof button?.url === 'string' && button.url)?.url;
  if (keyboardUrl) return String(keyboardUrl);
  const entities = [...(message.entities || []), ...(message.caption_entities || [])];
  const linked = entities.find((entity) => entity?.type === 'text_link' && entity.url)?.url;
  if (linked) return String(linked);
  for (const entity of entities) {
    if (entity?.type !== 'url') continue;
    const candidate = String(text).slice(Number(entity.offset || 0), Number(entity.offset || 0) + Number(entity.length || 0));
    if (candidate) return candidate;
  }
  return firstUrl(text);
}

export function storeFromUrl(url) {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return 'Tienda';
  }
  if (/(^|\.)amazon\./.test(host) || host === 'amzn.to') return 'Amazon';
  if (/(^|\.)aliexpress\./.test(host) || /s\.click\.aliexpress\.com/.test(host)) return 'AliExpress';
  if (/(^|\.)miravia\./.test(host) || isMiraviaAwinUrl(url)) return 'Miravia';
  return 'Tienda';
}

function fieldValue(lines, names) {
  for (const line of lines) {
    const match = line.match(/^\s*([^:]+)\s*:\s*(.+)\s*$/u);
    if (!match) continue;
    const key = match[1]
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .trim();
    if (names.includes(key)) return compact(match[2]);
  }
  return '';
}

function fallbackTitle(lines) {
  return lines
    .map((line) => compact(line))
    .find((line) => line
      && !/^https?:\/\//i.test(line)
      && !/^[^:]{1,22}:\s*/u.test(line)
      && !/^\/(?:publicar|start|ayuda)/i.test(line))
    || '';
}

export function controlHelp() {
  return [
    '👋 Envíame un enlace de una oferta y prepararé la publicación.',
    '',
    'Después basta con pegar un enlace. El bot obtiene título, foto, descripción y precio de la ficha pública. Si la tienda oculta el precio, te pedirá solo ese dato.',
    '',
    'Amazon: añade tu tag automáticamente. AliExpress y Miravia: convierte el enlace directo o acortado a tu propia afiliación antes de publicar.',
    '',
    'También puedes reenviar una publicación con foto y pegar después su enlace de compra.',
    '',
    'Para crear una oferta tú mismo, envía /oferta en la primera línea y después Título:, Precio:, Antes: (opcional), Cupón: (opcional), Descripción: (opcional) y el enlace del producto. El bot buscará la foto oficial, convertirá el enlace a tu afiliación y te mostrará una vista previa antes de publicar.',
    '',
    'Para publicar una novedad o aviso sin precio, envía una foto con /post en la primera línea, el título en la segunda y el texto debajo. El enlace es opcional.',
    '',
    ...(process.env.ROCKY_RADAR === 'false' ? [] : ['/radar · Selección por tienda, publicaciones y descartes en privado.']),
    'Comandos útiles: /estado abre el panel privado con la cola, tiendas, errores y publicaciones del día. /cancelar borra el borrador actual sin publicar nada.',
  ].join('\n');
}

/** Parses all owner corrections from one reply. This lets a blocked shop page
 * be completed without making the owner answer several separate questions. */
export function ownerOfferDetails(text = '') {
  const lines = String(text).replace(/\r\n/gu, '\n').split('\n').map((line) => compact(line)).filter(Boolean);
  const title = fieldValue(lines, ['titulo', 'título', 'title', 'producto']);
  const description = fieldValue(lines, ['descripcion', 'descripción', 'detalle', 'texto']);
  const coupon = fieldValue(lines, ['cupon', 'cupón', 'codigo', 'código']);
  const price = parseAmount(fieldValue(lines, ['precio', 'precio final', 'precio oferta', 'ahora']));
  const previousPrice = parseAmount(fieldValue(lines, ['antes', 'precio anterior', 'pvp']));
  return {
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    ...(coupon ? { coupon } : {}),
    ...(price > 0 ? { price } : {}),
    ...(previousPrice > price ? { previousPrice } : {}),
  };
}

export function missingOfferDetailsReply(missing = [], temporaryShopFailure = false) {
  const fields = Array.isArray(missing) ? missing.filter(Boolean) : [];
  const lines = [
    `⚠️ Todavía no he publicado nada. Falta: ${fields.join(', ') || 'información de la ficha'}.`,
    temporaryShopFailure ? 'La tienda ha bloqueado la lectura automática en este intento.' : '',
    '',
    'Puedes completar todo lo que falte en un único mensaje:',
    fields.some((field) => /título/iu.test(field)) ? 'Título: nombre exacto del producto' : '',
    fields.some((field) => /precio/iu.test(field)) ? 'Precio: 19,99 €' : '',
    'Antes: 29,99 € (opcional)',
    'Cupón: CODIGO (opcional)',
    '',
    'También puedes reenviar el enlace directo del producto para que vuelva a comprobarlo.',
  ];
  return lines.filter((line, index) => line || index === 2 || index === lines.length - 2).join('\n');
}

/** A quick acknowledgement prevents a forwarded offer from looking ignored
 * while the shop page or the affiliate catalogue is being checked. */
export function processingOfferReply(store = 'Tienda') {
  const label = ['Amazon', 'AliExpress', 'Miravia'].includes(store) ? store : 'la tienda';
  return `🔎 Estoy comprobando la ficha de ${label}: título, precio, foto y enlace. Te confirmaré aquí si se publica o si falta el enlace directo.`;
}

export function activateChatFromMessage({ text = '', controlCode = '' } = {}) {
  const match = String(text).trim().match(/^\/(?:activar|autorizar)(?:@\w+)?\s+(\S+)\s*$/i);
  if (!match) return { status: 'ignore' };
  return commandCodeMatches(match[1], controlCode)
    ? { status: 'authorized' }
    : { status: 'unauthorized' };
}

function amazonUrlWithTag(url, partnerTag) {
  if (!partnerTag || storeFromUrl(url) !== 'Amazon') return url;
  try {
    const parsed = new URL(url);
    if (parsed.hostname.toLowerCase() === 'amzn.to') return url;
    parsed.searchParams.set('tag', partnerTag);
    return parsed.toString();
  } catch {
    return url;
  }
}

/** Amazon's public ASIN image endpoint is a reliable fallback when the
 * product page rejects an automated metadata request. */
export function amazonProductImageFromUrl(url = '') {
  try {
    const parsed = new URL(url);
    if (!/(^|\.)amazon\./iu.test(parsed.hostname)) return '';
    const asin = parsed.pathname.match(/\/(?:dp|gp\/product)\/([a-z0-9]{10})(?:[/?]|$)/iu)?.[1];
    return asin ? `https://m.media-amazon.com/images/P/${asin.toUpperCase()}.01._SCLZZZZZZZ_.jpg` : '';
  } catch {
    return '';
  }
}

function hasAffiliateLink(url, store) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (store === 'AliExpress') return /(^|\.)s\.click\.aliexpress\.com$/.test(host) || /(^|\.)a\.aliexpress\.com$/.test(host);
    if (store === 'Miravia') return isMiraviaAwinUrl(url)
      && (new URL(url).searchParams.get('a') === '2023977' || new URL(url).searchParams.get('awinaffid') === '2023977');
    return true;
  } catch {
    return false;
  }
}

export function aliExpressPublicationUrl({ generatedUrl = '', productId = '', fallbackUrl = '' } = {}) {
  const generated = String(generatedUrl || '').trim().replace(/^http:\/\//iu, 'https://');
  if (/^https:\/\/(?:s\.click|a)\.aliexpress\.com\//iu.test(generated)) return generated;

  const submittedId = /^\d{8,}$/u.test(String(productId || ''))
    ? String(productId)
    : String(fallbackUrl || '').match(/\/item\/(\d{8,})(?:\.html)?(?:[/?#]|$)/iu)?.[1] || '';

  // A short/shared URL may contain another publisher's tracking. Until the
  // API creates this account's link, keep only a clean canonical product URL.
  return submittedId
    ? `https://es.aliexpress.com/item/${submittedId}.html`
    : 'https://es.aliexpress.com/';
}

export function offerFromProductMetadata({ url = '', metadata = {}, partnerTag = '' } = {}) {
  const store = storeFromUrl(url);
  if (!['Amazon', 'AliExpress', 'Miravia'].includes(store)) {
    return {
      status: 'needs_store',
      message: 'No he encontrado una ficha directa de Amazon, AliExpress o Miravia detrás de ese enlace. No publico imágenes ni enlaces de otros canales. Pega el enlace real del producto y prepararé el título, la foto y tu enlace de afiliado.',
    };
  }
  const finalUrl = amazonUrlWithTag(url, partnerTag);
  const title = compact(metadata.title);
  const price = Number(metadata.price) || 0;
  const previousPrice = Number(metadata.previousPrice) > price ? Number(metadata.previousPrice) : 0;
  const imageUrl = compact(metadata.imageUrl);
  if (!isReliableProductTitle(title) || !imageUrl || !price) {
    return {
      status: 'needs_details',
      missing: [!isReliableProductTitle(title) && 'título fiable', !imageUrl && 'foto', !price && 'precio'].filter(Boolean),
    };
  }
  if (store === 'Amazon' && !/[?&]tag=/i.test(finalUrl)) {
    return { status: 'needs_affiliate', message: 'Necesito un enlace directo de Amazon para poder añadir y verificar tu tag de afiliado.' };
  }
  if ((store === 'AliExpress' || store === 'Miravia') && !hasAffiliateLink(finalUrl, store)) {
    return { status: 'needs_affiliate', message: `No he podido generar y verificar tu enlace de afiliado de ${store}. No he publicado el enlace original. Envía el enlace directo del producto y volveré a intentarlo.` };
  }
  const discount = previousPrice ? Math.round(((previousPrice - price) / previousPrice) * 100) : 0;
  return {
    status: 'ready',
    offer: {
      id: `manual-${Date.now()}`,
      title: improveOfferTitle(title),
      store,
      category: 'Ofertas',
      coupon: compact(metadata.coupon).slice(0, 40),
      price,
      priceLabel: euro(price),
      previousPrice,
      previousPriceLabel: previousPrice ? euro(previousPrice) : '',
      discount,
      url: finalUrl,
      imageUrl,
      // Keep a store-provided identifier so the inbox can distinguish two
      // different products with similar wording without using title guesses.
      sourceProductId: store === 'Amazon' && /^[A-Z0-9]{10}$/iu.test(String(metadata.productId || ''))
        ? `amazon:${String(metadata.productId).toUpperCase()}`
        : (store === 'AliExpress' && /^\d{8,}$/u.test(String(metadata.productId || ''))
            ? `aliexpress:${metadata.productId}`
            : ''),
      description: compact(metadata.description).slice(0, 220) || `${title.slice(0, 180)} · Oferta publicada en Chollos al Día.`,
    },
  };
}

/** Turns a forwarded deal card into factual product metadata. It preserves
 * the original price wording and does not invent a discount or description. */
export function forwardedOfferMetadata(text = '', photoFileId = '') {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n').map((line) => compact(line)).filter(Boolean);
  const isOwnerManualOffer = /^\/(?:oferta|publicar)(?:@\w+)?(?:\s|$)/iu.test(lines[0] || '');
  if (isOwnerManualOffer) {
    const bodyLines = lines.slice(1);
    const title = fieldValue(bodyLines, ['titulo', 'título', 'title', 'producto']) || fallbackTitle(bodyLines);
    const price = parseAmount(fieldValue(bodyLines, ['precio', 'precio final', 'precio oferta']));
    const previousPrice = parseAmount(fieldValue(bodyLines, ['antes', 'precio anterior', 'pvp']));
    const description = fieldValue(bodyLines, ['descripcion', 'descripción', 'detalle', 'texto']);
    const coupon = fieldValue(bodyLines, ['cupon', 'cupón', 'codigo', 'código']);
    return {
      title,
      description,
      imageUrl: photoFileId,
      price,
      previousPrice: previousPrice > price ? previousPrice : 0,
      coupon,
      photoFileId,
      ownerSupplied: true,
    };
  }
  const headline = lines.find((line) => !/^https?:\/\//iu.test(line)
    && !/(?:descuento\s*:|precio(?:\s+(?:oferta|final|actual))?\s*:|precio más bajo|compra recurrente|compra única|ver aquí)/iu.test(line)) || '';
  const title = compact(headline.replace(/[🔥✨💥]+/gu, '').replace(/\|\s*#.+$/u, ''));
  const priceLine = lines.find((line) => (
    /(?:precio(?:\s+(?:oferta|final|actual))?|compra\s+(?:recurrente|única)|ahora|solo)\b/iu.test(line)
    && !/(?:precio\s+m[aá]s\s+bajo|antes|pvp)\b/iu.test(line)
  )) || lines.find((line) => /\d+(?:[.,]\d{1,2})?\s*€/u.test(line)) || '';
  const previousLine = lines.find((line) => /precio\s+m[aá]s\s+bajo|\b(?:pvp|antes)\b/iu.test(line)) || '';
  const coupon = String(text).match(/(?:cup[oó]n|c[oó]digo)\s*[:：]\s*([a-z0-9][a-z0-9_-]{2,39})\b/iu)?.[1] || '';
  const lastAmount = (value = '') => [...String(value).matchAll(/\d+(?:[.,]\d{1,2})?/gu)].at(-1)?.[0] || '';
  const price = parseAmount(lastAmount(priceLine));
  const previousPrice = parseAmount(lastAmount(previousLine));
  return {
    title,
    // “Forwarded” is an internal ingestion detail, never public copy. Keeping
    // the factual title here lets the presentation layer create its normal
    // concise product description without revealing how it arrived.
    description: title,
    imageUrl: photoFileId,
    price,
    previousPrice: previousPrice > price ? previousPrice : 0,
    coupon,
    photoFileId,
  };
}

export function metadataForIncomingProductLink({ pending = null, text = '', photoFileId = '' } = {}) {
  // Reuse a saved forwarded card only while it is explicitly waiting for its
  // first shop URL. A new URL after an existing pending product is a separate
  // offer and must not inherit the previous product's title or photograph.
  if (pending?.draft && !pending?.url) return pending.draft;
  return forwardedOfferMetadata(text, photoFileId);
}

/** Applies the fields deliberately typed by the owner while retaining the
 * verified product identity and official catalogue image. Empty optional
 * fields do not erase information returned by the shop. */
export function mergeOwnerSuppliedMetadata(official = {}, supplied = {}) {
  const merged = mergeProductMetadata(official, supplied);
  if (!supplied.ownerSupplied) return merged;
  return {
    ...merged,
    ...Object.fromEntries(Object.entries({
      title: supplied.title,
      description: supplied.description,
      price: supplied.price,
      previousPrice: supplied.previousPrice,
      coupon: supplied.coupon,
    }).filter(([, value]) => value !== '' && value !== 0 && value != null)),
    imageUrl: compact(official.imageUrl) || compact(merged.imageUrl),
  };
}

/** Recognises an editorial promotion (dates, coupon ladder and one shop link)
 * so it is not sent through the product resolver. These posts intentionally
 * use the owner's supplied image and link and do not invent product facts. */
export function campaignFromTelegramMessage({ text = '', photoFileId = '', url = '' } = {}) {
  const source = String(text || '').replace(/\r\n/gu, '\n').trim();
  const campaignSignals = [
    /fase\s+de\s+calentamiento/iu,
    /comienza\s+la\s+promoci[oó]n/iu,
    /cupones?/iu,
    /compra(?:s)?\s+(?:m[ií]nima|superior)/iu,
  ].filter((pattern) => pattern.test(source)).length;
  if (campaignSignals < 3) return { status: 'ignore' };

  const campaignUrl = String(url || firstUrl(source)).trim();
  if (storeFromUrl(campaignUrl) !== 'AliExpress') {
    return { status: 'invalid', message: 'La campaña necesita un enlace de AliExpress válido.' };
  }
  if (!photoFileId) {
    return { status: 'invalid', message: 'La campaña necesita una foto. Envía el texto, el enlace y la imagen en el mismo mensaje.' };
  }

  const body = source
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.includes(campaignUrl) && !/^\[[^\]]+\]\(https?:\/\//iu.test(line))
    .join('\n\n')
    .slice(0, 850);
  const identity = crypto.createHash('sha256').update(`${campaignUrl}\n${body}`).digest('hex').slice(0, 16);
  return {
    status: 'ready',
    offer: {
      kind: 'campaign',
      title: 'Campaña de cupones AliExpress',
      store: 'AliExpress',
      category: 'Cupones',
      price: 0,
      priceLabel: '',
      previousPrice: 0,
      previousPriceLabel: '',
      discount: 0,
      coupon: '',
      url: campaignUrl,
      imageUrl: photoFileId,
      photoFileId,
      description: body.slice(0, 220),
      campaignText: body,
      sourceProductId: `campaign:${identity}`,
    },
  };
}

/** Creates an editorial post from the owner's private Telegram chat. Unlike
 * an offer, a post does not require a price, shop or affiliate link. */
export function editorialPostFromMessage({ text = '', photoFileId = '', allowImplicit = false } = {}) {
  const source = String(text || '').replace(/\r\n/gu, '\n').trim();
  const lines = source.split('\n');
  const explicitCommand = /^\/(?:post|publicacion)(?:@\w+)?\s*$/iu.test(lines[0]?.trim() || '');
  if (!explicitCommand && !allowImplicit) return { status: 'ignore' };
  if (!explicitCommand && /^\/\w+/u.test(lines[0]?.trim() || '')) return { status: 'ignore' };

  const supplied = (explicitCommand ? lines.slice(1) : lines).map((line) => line.trim());
  const url = firstUrl(supplied.join('\n'));
  const contentLines = supplied
    .filter((line) => line && line !== url && !/^enlace\s*:\s*https?:\/\//iu.test(line))
    .map((line) => line.replace(/^texto\s*:\s*/iu, ''));
  const explicitTitle = fieldValue(contentLines, ['titulo', 'título', 'title']);
  const titleLine = explicitTitle
    ? contentLines.findIndex((line) => /^(?:titulo|título|title)\s*:/iu.test(line))
    : contentLines.findIndex(Boolean);
  const title = compact(explicitTitle || contentLines[titleLine] || '').slice(0, 180);
  const body = contentLines.filter((_, index) => index !== titleLine).join('\n\n').trim().slice(0, 3500) || title;
  if (title.length < 5) return { status: 'invalid', message: 'Escribe un título de al menos 5 caracteres debajo de /post.' };
  if (!explicitCommand && body.length < 30) return { status: 'ignore' };
  const identity = crypto.createHash('sha256').update(`${title}\n${body}\n${url}`).digest('hex').slice(0, 16);
  return {
    status: 'ready',
    offer: {
      kind: 'post', title, description: body, postBody: body, url,
      imageUrl: photoFileId || DEFAULT_POST_IMAGE_URL,
      photoFileId,
      sourceProductId: `post:${identity}`,
    },
  };
}

export function manualOfferFromMessage({ text = '', photoFileId = '', controlCode = '', authorized = false } = {}) {
  const source = String(text || '').replace(/\r\n/g, '\n').trim();
  const lines = source.split('\n').map((line) => line.trim()).filter(Boolean);
  const first = lines[0] || '';
  const simpleCommand = /^\/oferta(?:@\w+)?\s*$/i.test(first);
  const protectedCommand = first.match(/^\/publicar(?:@\w+)?\s+(\S+)\s*$/i);

  if (!simpleCommand && !protectedCommand) return { status: 'ignore' };
  if (simpleCommand && !authorized) return { status: 'unauthorized' };
  if (protectedCommand && !commandCodeMatches(protectedCommand[1], controlCode)) return { status: 'unauthorized' };

  const bodyLines = lines.slice(1);
  const url = firstUrl(bodyLines.join('\n'));
  const store = storeFromUrl(url);
  const title = fieldValue(bodyLines, ['titulo', 'title', 'producto']) || fallbackTitle(bodyLines);
  const price = parseAmount(fieldValue(bodyLines, ['precio', 'precio final', 'precio oferta']));
  const oldPrice = parseAmount(fieldValue(bodyLines, ['antes', 'precio anterior', 'pvp']));
  const category = fieldValue(bodyLines, ['categoria', 'category']) || 'Ofertas';
  const description = fieldValue(bodyLines, ['descripcion', 'descripción', 'detalle', 'texto']);
  const coupon = fieldValue(bodyLines, ['cupon', 'cupón', 'codigo', 'código']);

  const missing = [];
  if (!url) missing.push('el enlace');
  if (!title) missing.push('el título');
  if (!price) missing.push('el precio');
  // /oferta messages that include a shop URL are completed by the product
  // resolver in process-telegram-inbox.mjs. This standalone parser still
  // accepts a supplied photo for backwards compatibility.
  if (!photoFileId) missing.push('la foto oficial (el bot la buscará desde el enlace)');
  if (store === 'Amazon' && !/[?&]tag=/i.test(url)) missing.push('un enlace de Amazon directo con tag=');

  if (missing.length) {
    return {
      status: 'invalid',
      message: `Falta ${missing.join(', ')}.\n\n${controlHelp()}`,
    };
  }

  const previousPrice = oldPrice > price ? oldPrice : 0;
  const discount = previousPrice ? Math.round(((previousPrice - price) / previousPrice) * 100) : 0;
  return {
    status: 'ready',
    offer: {
      id: `manual-${Date.now()}`,
      title: improveOfferTitle(title),
      store,
      category: category.slice(0, 60),
      coupon: coupon.slice(0, 40),
      price,
      priceLabel: euro(price),
      previousPrice,
      previousPriceLabel: previousPrice ? euro(previousPrice) : '',
      discount,
      url,
      photoFileId,
      description: description.slice(0, 220) || `${title.slice(0, 180)} · Oferta publicada en Chollos al Día.`,
    },
  };
}

export function formatManualTelegramCaption(offer) {
  if (offer.kind === 'post') {
    const escape = (value) => String(value || '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return [
      `<b>${escape(offer.title)}</b>`, '',
      escape(offer.postBody || offer.description), '',
      offer.url ? '<b>👇 Pulsa el botón para abrir el enlace</b>' : '', '',
      '🪐 Más en @aldiachollos',
    ].join('\n').slice(0, 1024);
  }
  if (offer.kind === 'campaign') {
    const escaped = String(offer.campaignText || '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
    return [
      '<b>🔥 CAMPAÑA DE CUPONES ALIEXPRESS</b>',
      '',
      escaped,
      '',
      '<b>👇 Pulsa el botón para ver la promoción</b>',
      '',
      '🪐 Más en @aldiachollos #Publi',
    ].join('\n').slice(0, 1024);
  }
  return formatTelegramDealCard({
    title: offer.title,
    store: offer.store,
    category: offer.category,
    price: offer.priceLabel,
    previousPrice: offer.previousPriceLabel,
    savings: offer.previousPrice > offer.price ? euro(offer.previousPrice - offer.price) : '',
    discount: offer.discount,
    coupon: offer.coupon,
    url: offer.url,
    description: offer.description,
  });
}

export function formatManualWebsiteText(offer) {
  if (offer.kind === 'campaign') return `CAMPAÑA ALIEXPRESS\n${offer.campaignText || offer.description || ''}`;
  return formatWebsiteDealText({
    title: offer.title,
    store: offer.store,
    price: offer.priceLabel,
    previousPrice: offer.previousPriceLabel,
    savings: offer.previousPrice > offer.price ? euro(offer.previousPrice - offer.price) : '',
    discount: offer.discount,
    coupon: offer.coupon,
  });
}
