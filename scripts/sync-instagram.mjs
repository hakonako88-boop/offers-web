import fs from 'node:fs';
import path from 'node:path';
import {
  instagramCaption,
  instagramImageUrl,
  instagramPublicationWindow,
  publicOfferId,
  selectInstagramOffer,
} from './instagram-publication.mjs';

const ROOT = process.cwd();
const OFFERS_FILE = path.join(ROOT, 'data', 'offers.json');
const STATE_FILE = path.join(ROOT, 'data', 'instagram-publications.json');

// Solo mensajes propios: ni textos de la API ni valores de credenciales.
function report(message) {
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### Instagram · @chollosaldia.esp\n\n' + message + '\n\n');
  }
}

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { throw new Error('Instagram: archivo de datos ilegible. No se publica para evitar duplicados.'); }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

const config = {
  userId: process.env.INSTAGRAM_USER_ID,
  accessToken: process.env.INSTAGRAM_ACCESS_TOKEN,
  graphVersion: process.env.INSTAGRAM_GRAPH_VERSION || 'v25.0',
  siteUrl: process.env.SITE_URL || 'https://chollosaldia.com',
};
const checkOnly = process.env.INSTAGRAM_CHECK_ONLY === 'true';
const missing = Object.entries({
  INSTAGRAM_USER_ID: config.userId,
  INSTAGRAM_ACCESS_TOKEN: config.accessToken,
}).filter(([, value]) => !value).map(([key]) => key);
if (missing.length) {
  const reason = `Falta configurar en GitHub: ${missing.join(', ')}. No se ha publicado nada.`;
  report('Acceso pendiente. ' + reason);
  console.log('::error::' + reason);
  process.exit(1);
}

if (!/^\d+$/u.test(config.userId) || !/^v\d+\.\d+$/u.test(config.graphVersion)) {
  throw new Error('Instagram: identificador o versión no válidos.');
}
const provider = process.env.INSTAGRAM_GRAPH_PROVIDER || 'facebook';
if (!['instagram', 'facebook'].includes(provider)) throw new Error('Proveedor de Instagram no válido.');
const graphBase = `https://graph.${provider}.com/${config.graphVersion}`;
async function graph(pathname, { method = 'GET', parameters } = {}) {
  const response = await fetch(`${graphBase}/${pathname.replace(/^\//u, '')}`, {
    method,
    redirect: 'error',
    headers: {
      authorization: `Bearer ${config.accessToken}`,
      ...(parameters ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: parameters ? new URLSearchParams(parameters) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.error) {
    // Los mensajes de Meta pueden contener datos de autenticación.
    const code = Number(payload.error?.code) || 0;
    throw new Error(`Instagram: HTTP ${response.status}, código ${code}. ` +
      (code === 190 ? 'Revisar el acceso de Meta.' : 'Revisar la conexión y los permisos de publicación.'));
  }
  return payload;
}

async function verifyPublicImage(imageUrl) {
  try {
    const response = await fetch(imageUrl, { signal: AbortSignal.timeout(12_000) });
    const type = (response.headers.get('content-type') || '').split(';')[0].trim();
    await response.body?.cancel();
    return response.ok && /^image\/jpeg$/iu.test(type);
  } catch {
    return false;
  }
}

async function verifyAccount() {
  const profile = await graph(`${config.userId}?fields=username`);
  if (String(profile.username || '').toLowerCase() !== 'chollosaldia.esp') {
    throw new Error('Instagram: la cuenta no coincide con @chollosaldia.esp. No se publica.');
  }
}

async function verifyPublicDetail(url, id) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('text/html')) {
      await response.body?.cancel();
      return false;
    }
    return (await response.text()).includes('data-offer-id="' + id + '"');
  } catch {
    return false;
  }
}

async function checkConnection() {
  await verifyAccount();
  const recent = await graph(`${config.userId}/media?fields=caption&limit=25`);
  if (!Array.isArray(recent.data)) throw new Error('No se pudo consultar el historial de Instagram.');
  return recent.data;
}

if (checkOnly) {
  await checkConnection();
  report('Perfil e historial verificados en modo de lectura. No se ha publicado nada.');
  process.exit(0);
}
const state = readJson(STATE_FILE, { published: [] });
if (!Array.isArray(state?.published)) throw new Error('Historial de Instagram no válido.');
if (process.env.INSTAGRAM_BATCH_TODAY === 'true') {
  const {publishAlbums} = await import('./instagram-today.mjs');
  await publishAlbums({
    batch:readJson(path.join(ROOT,'data','instagram-batch.json'),null),
    offers:readJson(OFFERS_FILE,[]),state,recent:await checkConnection(),config,graph,
    verifyPublicImage,verifyPublicDetail,save:value=>writeJson(STATE_FILE,value),report,
  });
  process.exit(0);
}
const force = String(process.env.INSTAGRAM_FORCE || '').toLowerCase() === 'true';
const window = instagramPublicationWindow(state, { force });
if (!window.allowed) {
  report('Sin publicar: ' + ({
    'quiet-hours': 'fuera del horario de Madrid',
    'daily-limit': 'límite diario alcanzado',
    'publication-interval': 'todavía no han pasado tres horas',
  }[window.reason] || 'fuera de turno') + '.');
  process.exit(0);
}

const offers = readJson(OFFERS_FILE, []);
const recent = await checkConnection();
const excluded = { published: [...state.published] };
let offer, imageUrl;
let unavailable = 0;
for (let i = 0; i < 6; i++) {
  const candidate = selectInstagramOffer(offers, excluded, { siteUrl: config.siteUrl });
  if (!candidate) break;
  const offerId = publicOfferId(candidate);
  excluded.published.push({ offerId }); // Solo en memoria, no cuenta como envío.
  const detail = `${config.siteUrl.replace(/\/$/u, '')}/oferta/${encodeURIComponent(offerId)}/`;
  if (recent.some(item => item.caption?.includes(detail))) continue;
  if (!(await verifyPublicDetail(detail, offerId))) {
    unavailable++;
    continue;
  }
  const image = instagramImageUrl(candidate, config.siteUrl);
  if (!(await verifyPublicImage(image))) {
    unavailable++;
    continue;
  }
  offer = candidate;
  imageUrl = image;
  break;
}
if (!offer) {
  report(`Sin publicar: no hay otra oferta apta. Fichas o fotos no disponibles: ${unavailable}.`);
  process.exit(0);
}
// No cambiar de oferta después de empezar a enviar contenido a Meta.
const container = await graph(`${config.userId}/media`, {
  method: 'POST',
  parameters: { image_url: imageUrl, caption: instagramCaption(offer, config.siteUrl) },
});
if (!container.id) throw new Error('Instagram did not return a media container id.');
for (let attempt = 0; attempt < 6; attempt++) {
  const status = await graph(`${encodeURIComponent(container.id)}?fields=status_code`);
  if (status.status_code === 'FINISHED') break;
  if (status.status_code !== 'IN_PROGRESS' || attempt === 5) {
    throw new Error('Instagram no confirmó que la imagen esté lista. No se ha enviado la publicación.');
  }
  await new Promise(resolve => setTimeout(resolve, 10_000));
}
const publishedMedia = await graph(`${config.userId}/media_publish`, {
  method: 'POST',
  parameters: { creation_id: container.id },
});
if (!publishedMedia.id) throw new Error('Instagram did not confirm the publication id.');

const publishedAt = new Date().toISOString();
writeJson(STATE_FILE, {
  published: [
    ...(state.published || []),
    {
      offerId: publicOfferId(offer),
      mediaId: publishedMedia.id,
      containerId: container.id,
      publishedAt,
      store: offer.store || '',
      title: offer.title || '',
    },
  ].slice(-500),
  lastRunAt: publishedAt,
  lastResult: 'published',
});
report('Meta confirmó la publicación. Se ha actualizado el historial local de la ejecución.');
try {
  const media = await graph(`${encodeURIComponent(publishedMedia.id)}?fields=permalink`);
  if (/^https:\/\/(?:www\.)?instagram\.com\/p\/[a-zA-Z0-9_-]+\/?$/u.test(media.permalink)) {
    report('Ver publicación: ' + media.permalink);
  }
} catch {
  console.log('Envío confirmado; enlace público no disponible todavía.');
}
