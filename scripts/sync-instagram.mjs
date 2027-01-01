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
  console.log(checkOnly ? '::error::' + reason : '::notice::' + reason);
  process.exit(checkOnly ? 1 : 0);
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
  const response = await fetch(imageUrl, { signal: AbortSignal.timeout(20_000) });
  const type = response.headers.get('content-type') || '';
  if (!response.ok || !type.toLowerCase().startsWith('image/')) {
    throw new Error(`La foto pública todavía no está disponible (${response.status}).`);
  }
  await response.body?.cancel();
}

async function verifyAccount() {
  const profile = await graph(`${config.userId}?fields=username`);
  if (String(profile.username || '').toLowerCase() !== 'chollosaldia.esp') {
    throw new Error('Instagram: la cuenta no coincide con @chollosaldia.esp. No se publica.');
  }
}

if (checkOnly) {
  await verifyAccount();
  console.log('Instagram: perfil @chollosaldia.esp verificado en modo de lectura. Sin publicar.');
  process.exit(0);
}
const state = readJson(STATE_FILE, { published: [] });
if (!Array.isArray(state?.published)) throw new Error('Historial de Instagram no válido.');
const force = String(process.env.INSTAGRAM_FORCE || '').toLowerCase() === 'true';
const window = instagramPublicationWindow(state, { force });
if (!window.allowed) {
  console.log(`Instagram publication deferred: ${window.reason}.`);
  process.exit(0);
}

const offers = readJson(OFFERS_FILE, []);
const offer = selectInstagramOffer(offers, state, { siteUrl: config.siteUrl });
if (!offer) {
  console.log('Instagram publication skipped: no recent unpublished offer with a public photo.');
  process.exit(0);
}

await verifyAccount();
// Si un envío llegó a Instagram pero falló el guardado en Git, no repetirlo.
const recent = await graph(`${config.userId}/media?fields=caption&limit=25`);
if (!Array.isArray(recent.data)) throw new Error('No se pudo consultar el historial de Instagram.');
const detail = `${config.siteUrl.replace(/\/$/u, '')}/oferta/${encodeURIComponent(publicOfferId(offer))}/`;
if (recent.data.some(item => item.caption?.includes(detail))) {
  console.log('La oferta ya aparece en Instagram. No se repite.');
  process.exit(0);
}
const imageUrl = instagramImageUrl(offer, config.siteUrl);
await verifyPublicImage(imageUrl);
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
console.log(`Instagram published offer ${publicOfferId(offer)} as media ${publishedMedia.id}.`);
