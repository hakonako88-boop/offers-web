import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const source = path.join(root, "dist", "client");
const output = path.join(root, "out-github");

await rm(output, { recursive: true, force: true });
await cp(source, output, { recursive: true });

const workerUrl = pathToFileURL(path.join(root, "dist", "server", "index.js"));
workerUrl.searchParams.set("export", Date.now().toString());
const { default: worker } = await import(workerUrl.href);

const assets = { fetch: async () => new Response("Not found", { status: 404 }) };
const context = { waitUntil() {}, passThroughOnException() {} };

function publicDealId(value) {
  return String(value || "").trim().replace(/[^a-z0-9._~-]+/giu, "-").replace(/^-+|-+$/gu, "");
}

async function render(route, destination, expectedOfferId = "") {
  let response = await worker.fetch(new Request(`https://chollosaldia.com${route}`, { headers: { accept: "text/html" } }), { ASSETS: assets }, context);
  if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
    const redirectedUrl = new URL(response.headers.get("location"), `https://chollosaldia.com${route}`);
    response = await worker.fetch(new Request(redirectedUrl, { headers: { accept: "text/html" } }), { ASSETS: assets }, context);
  }
  if (!response.ok) throw new Error(`No se pudo exportar ${route}: ${response.status}`);
  const html = await response.text();
  if (expectedOfferId && !html.includes(`data-offer-id="${expectedOfferId}"`)) {
    throw new Error(`La ficha exportada no coincide con la oferta solicitada: ${route}`);
  }
  const target = path.join(output, destination);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, html, "utf8");
}

/**
 * Render a historical offer only when the application can still reconstruct
 * its real product data. This keeps URLs already shared in Telegram alive
 * after the offer expires without turning rejected/raw catalogue records into
 * thin "not found" pages that Google would classify as soft 404s.
 */
async function renderHistoricalOffer(id) {
  const encodedId = encodeURIComponent(id);
  const route = `/oferta/${encodedId}`;
  let response = await worker.fetch(new Request(`https://chollosaldia.com${route}`, { headers: { accept: "text/html" } }), { ASSETS: assets }, context);
  if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
    const redirectedUrl = new URL(response.headers.get("location"), `https://chollosaldia.com${route}`);
    response = await worker.fetch(new Request(redirectedUrl, { headers: { accept: "text/html" } }), { ASSETS: assets }, context);
  }
  if (!response.ok) return false;
  const html = await response.text();
  if (html.includes("Esta oferta ya no está disponible") || html.includes("Oferta no encontrada")) return false;
  // A legacy message id can collide with another product's canonical id.
  // A successful HTTP response alone does not prove it is the requested item.
  if (!html.includes(`data-offer-id="${id}"`)) return false;
  const target = path.join(output, "oferta", encodedId, "index.html");
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, html, "utf8");
  return true;
}

async function writeRedirect(destination, target) {
  const escapedTarget = target.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="robots" content="noindex,follow">
  <meta http-equiv="refresh" content="0;url=${escapedTarget}">
  <link rel="canonical" href="https://chollosaldia.com${escapedTarget}">
  <title>Página trasladada | Chollos al Día</title>
</head>
<body>
  <p>Esta página se ha trasladado. <a href="${escapedTarget}">Continuar en Chollos al Día</a>.</p>
</body>
</html>`;
  const targetFile = path.join(output, destination, "index.html");
  await mkdir(path.dirname(targetFile), { recursive: true });
  await writeFile(targetFile, html, "utf8");
}

await render("/", "index.html");
await render("/aviso-legal", "aviso-legal/index.html");
await render("/privacidad", "privacidad/index.html");
await render("/terminos", "terminos/index.html");
await render("/afiliacion", "afiliacion/index.html");
await render("/contacto", "contacto/index.html");
await render("/como-verificamos-ofertas", "como-verificamos-ofertas/index.html");
await render("/blog", "blog/index.html");
await render("/buscar", "buscar/index.html");
await render("/telegram", "telegram/index.html");
await render("/chollosbrick", "chollosbrick/index.html");
await render("/tesla", "tesla/index.html");
await render("/tesla/guias/model-3", "tesla/guias/model-3/index.html");
await render("/tesla/guias/model-y", "tesla/guias/model-y/index.html");
await render("/tesla/guias/alfombrillas", "tesla/guias/alfombrillas/index.html");
await render("/tesla/guias/organizadores", "tesla/guias/organizadores/index.html");
await render("/tesla/gestion", "tesla/gestion/index.html");
await render("/gta-vi-mas-barato-ps5", "gta-vi-mas-barato-ps5/index.html");
await render("/fiesta-ofertas-prime-2026", "fiesta-ofertas-prime-2026/index.html");
await render("/black-friday-2026", "black-friday-2026/index.html");
// Discover editorial and offer routes from the application's sitemap so a new
// indexable guide cannot be published in the blog while missing from Pages.
const sitemapResponse = await worker.fetch(new Request("https://chollosaldia.com/sitemap.xml"), { ASSETS: assets }, context);
if (!sitemapResponse.ok) throw new Error("No se pudo leer el mapa del sitio para exportar las páginas públicas.");
const sitemap = await sitemapResponse.text();
for (const store of ["amazon", "aliexpress", "miravia", "xiaomi", "pccomponentes", "el-corte-ingles", "mediamarkt"]) {
  await render(`/ofertas/${store}`, `ofertas/${store}/index.html`);
}
for (const category of ["tecnologia", "videojuegos", "hogar", "cocina", "bricolaje", "juguetes", "moda", "deporte", "belleza"]) {
  await render(`/chollos/${category}`, `chollos/${category}/index.html`);
}
const guideIds = [...new Set([...sitemap.matchAll(/<loc>https:\/\/chollosaldia\.com\/guias\/([^<]+)<\/loc>/g)]
  .map((match) => decodeURIComponent(match[1]).replace(/\/$/, ""))
  .filter(Boolean))];
for (const guide of guideIds) {
  await render(`/guias/${guide}`, `guias/${guide}/index.html`);
}
// The sitemap is built from the same reviewed list used by the application.
// Exporting every raw inbox/history entry here used to create stale deal pages
// that the homepage had intentionally hidden.
const offerIds = [...new Set([...sitemap.matchAll(/<loc>https:\/\/chollosaldia\.com\/oferta\/([^<]+)<\/loc>/g)]
  .map((match) => decodeURIComponent(match[1]).replace(/\/$/, ""))
  .filter(Boolean))];
for (const id of offerIds) {
  const encodedId = encodeURIComponent(id);
  await render(`/oferta/${encodedId}`, `oferta/${encodedId}/index.html`, id);
}

// Keep every previously published, reconstructable offer URL available. The
// page itself marks expired offers noindex and removes the purchase button;
// only active offers above remain in the sitemap. Previously, deployments
// deleted these files and generated hundreds of avoidable 404s in Search
// Console whenever a deal crossed the 14-day freshness threshold.
const storedOffers = JSON.parse(await readFile(path.join(root, "data", "offers.json"), "utf8"));
const historicalIds = [...new Set(storedOffers
  .filter((offer) => offer.source !== "removed")
  .map((offer) => publicDealId(offer.chollometroId || offer.source_product_id || offer.message_id || ""))
  .filter((id) => id && !offerIds.includes(id)))];
let historicalOfferCount = 0;
const exportedOfferIds = new Set(offerIds);
// Render in small parallel batches: this keeps GitHub Actions fast while
// avoiding an unbounded burst of in-process requests and file writes.
for (let offset = 0; offset < historicalIds.length; offset += 12) {
  const results = await Promise.all(historicalIds.slice(offset, offset + 12).map(renderHistoricalOffer));
  historicalOfferCount += results.filter(Boolean).length;
  results.forEach((rendered, index) => {
    if (rendered) exportedOfferIds.add(historicalIds[offset + index]);
  });
}
// Preserve links already shared by Telegram before product ids became the
// canonical offer URL. Search engines and older channel buttons are redirected
// to the same real product page instead of landing on a 404.
const legacyDestinations = new Map();
for (const offer of storedOffers) {
  if (offer.source === "removed") continue;
  const legacyId = String(offer.message_id || "").trim();
  const stableId = publicDealId(offer.chollometroId || offer.source_product_id || "");
  if (!legacyId || !stableId || legacyId === stableId) continue;
  const destinations = legacyDestinations.get(legacyId) || new Set();
  destinations.add(stableId);
  legacyDestinations.set(legacyId, destinations);
}
for (const [legacyId, destinations] of legacyDestinations) {
  if (destinations.size !== 1 || exportedOfferIds.has(legacyId)) continue;
  const [stableId] = destinations;
  if (!exportedOfferIds.has(stableId)) continue;
  if (process.env.EXPORT_HISTORICAL_TELEGRAM_REDIRECTS === "false" && !offerIds.includes(stableId)) continue;
  await writeRedirect(`oferta/${encodeURIComponent(legacyId)}`, `/oferta/${encodeURIComponent(stableId)}/`);
}
// Only high-value comparisons are submitted in sitemap.xml. Render the rest
// with their existing noindex metadata so old shared or indexed URLs remain
// useful historical pages instead of becoming fresh 404 errors.
const productManifestResponse = await worker.fetch(new Request("https://chollosaldia.com/productos-manifest.json"), { ASSETS: assets }, context);
if (!productManifestResponse.ok) throw new Error("No se pudo leer el manifiesto de productos para preservar enlaces históricos.");
const productManifest = await productManifestResponse.json();
const productSlugs = [...new Set((Array.isArray(productManifest.products) ? productManifest.products : [])
  .map((slug) => String(slug || "").trim())
  .filter(Boolean))];
for (const slug of productSlugs) {
  const encodedSlug = encodeURIComponent(slug);
  await render(`/producto/${encodedSlug}`, `producto/${encodedSlug}/index.html`);
}
const postIds = [...new Set([...sitemap.matchAll(/<loc>https:\/\/chollosaldia\.com\/publicacion\/([^<]+)<\/loc>/g)]
  .map((match) => decodeURIComponent(match[1]).replace(/\/$/, ""))
  .filter(Boolean))];
for (const id of postIds) {
  const encodedId = encodeURIComponent(id);
  await render(`/publicacion/${encodedId}`, `publicacion/${encodedId}/index.html`);
}
await render("/robots.txt", "robots.txt");
await render("/ads.txt", "ads.txt");
await render("/sitemap.xml", "sitemap.xml");
await render("/feed.xml", "feed.xml");

// Only redirect obsolete URLs when there is a clear equivalent destination.
// Expired product URLs intentionally remain 404 instead of being redirected
// to unrelated deals, which would be misleading for visitors and search bots.
await writeRedirect("publicacion/[id]/page", "/");
await writeRedirect("&", "/");
await writeRedirect("$", "/");
await writeRedirect("blog/top-5-chollos-julio", "/guias/detectar-chollos-reales/");
await writeRedirect("blog/mejores-chollos-julio-2025", "/guias/detectar-chollos-reales/");
await writeFile(path.join(output, "CNAME"), "chollosaldia.com\n", "utf8");
await writeFile(path.join(output, ".nojekyll"), "", "utf8");

console.log(`Web estática preparada en ${output}`);
console.log(`${historicalOfferCount} fichas históricas válidas conservadas fuera del sitemap activo.`);
