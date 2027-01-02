import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render(route = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const env = { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } };
  const context = { waitUntil() {}, passThroughOnException() {} };
  let response = await worker.fetch(new Request(`http://localhost${route}`, { headers: { accept: "text/html" } }), env, context);
  if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
    response = await worker.fetch(new Request(new URL(response.headers.get("location"), `http://localhost${route}`), { headers: { accept: "text/html" } }), env, context);
  }
  return response;
}

test("homepage does not present an expired fixed campaign month as current", async () => {
  const response = await render();
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.doesNotMatch(html, /TU RADAR DE OFERTAS · NOVIEMBRE 2026/i);
});

test("renders the Chollos al Día storefront and SEO metadata", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /<html lang="es">/i);
  assert.match(html, /Chollos de hoy y ofertas del día/);
  assert.match(html, /chollos del día/i);
  assert.match(html, /role="search"/);
  assert.match(html, /Últimos chollos/);
  assert.match(html, /aria-label="Selección destacada"/);
  assert.match(html, /Guardadas/);
  assert.match(html, /Guardar oferta/);
  assert.match(html, /Compartir ↗/);
  assert.match(html, /PRECIO AHORA/);
  assert.match(html, /application\/ld\+json/);
  assert.match(html, /rel="canonical" href="https:\/\/chollosaldia\.com\/"/);
  assert.match(html, /href="\/oferta\//);
  assert.match(html, /storeRail/);
  assert.match(html, /Alertas de chollos/);
  assert.match(html, /sectionCover storeAmazon/);
  assert.match(html, /sectionCover categoryGaming/);
  assert.match(html, /href="\/chollos\/cocina\/"/);
  assert.match(html, /class="resultsSummary"/);
  assert.ok((html.match(/class="dealCard"/g) ?? []).length <= 43, "homepage should not render hundreds of offer cards at once");
  assert.match(html, /og-chollosaldia-v3\.png/);
  assert.match(html, /rel="icon" href="\/favicon\.ico" sizes="48x48"/);
  assert.match(html, /rel="icon" href="\/brand-mark-2026\.svg" type="image\/svg\+xml"/);
  assert.match(html, /href="\/site\.webmanifest"/);
  assert.match(html, /chollosaldia@gmail\.com/);
  assert.match(html, /"@type":"ContactPoint"/);
  assert.match(html, /"@type":"SearchAction"/);
  assert.match(html, /buscar\/\?q=\{search_term_string\}/);
  assert.ok(html.indexOf("Últimos chollos") < html.indexOf("Novedades para ahorrar mejor"), "offers must appear before editorial posts");
  assert.doesNotMatch(html, /Precio 54,40/);
  assert.doesNotMatch(html, /AHORRA UN 34%/);
  assert.doesNotMatch(html, /https:\/\/amzn\.to\/4gryAR2/);
  assert.doesNotMatch(html, /Relleno de coj[ií]n|Mantel impermeable|Malla Ocultaci[oó]n/i);
  assert.doesNotMatch(html, /t\.href/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton/);
  assert.doesNotMatch(html, /ca-pub-(?:0000|1234|x+)/i);
});

test("publishes an ads.txt endpoint without inventing an AdSense publisher", async () => {
  const response = await render("/ads.txt");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/plain\b/i);
  const text = await response.text();
  assert.match(text, /AdSense pendiente de configuración|google\.com, pub-\d+, DIRECT, f08c47fec0942fa0/);
  assert.doesNotMatch(text, /pub-(?:0000|1234)/);
});

test("publishes a feed with only the reviewed active offers", async () => {
  const response = await render("/feed.xml");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^application\/rss\+xml\b/i);
  const xml = await response.text();
  assert.match(xml, /<rss version="2.0">/);
  assert.match(xml, /<title>Chollos al Día - Ofertas nuevas<\/title>/);
  assert.match(xml, /https:\/\/chollosaldia\.com\/oferta\//);
  assert.doesNotMatch(xml, /Relleno de coj[ií]n|Mantel impermeable|Malla Ocultaci[oó]n/i);
});

test("keeps thin daily recaps out of the search sitemap", async () => {
  const response = await render("/sitemap.xml");
  assert.equal(response.status, 200);
  const xml = await response.text();
  assert.doesNotMatch(xml, /\/publicacion\/resumen-diario-/);
  assert.doesNotMatch(xml, /\/publicacion\/post-\d+/);
  assert.match(xml, /\/publicacion\/cupon-amazon-get5off\//);
});

test("renders an individual offer with price analysis, pros, cons and Product SEO", async () => {
  const home = await render();
  const homeHtml = await home.text();
  const id = homeHtml.match(/href="\/oferta\/([^/"?#]+)\/"/)?.[1] ?? "";
  assert.ok(id, "Expected at least one published offer");
  assert.match(id, /^[a-z0-9_~-][a-z0-9._~-]*$/iu, "The offer id must be safe for a static URL");
  const response = await render(`/oferta/${id}`);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /data-offer-state="(?:active|expired)"/);
  assert.doesNotMatch(html, /<title>REACONDICIONADO Seminuevo Muy bueno/);
  assert.doesNotMatch(html, /<title>[^<]*\be \| Chollos al Día<\/title>/);
  assert.match(html, /Datos de la publicación/);
  assert.match(html, /Recibe el próximo chollo antes de que se agote/);
  assert.match(html, /Unirme a @aldiachollos/);
  assert.match(html, /A tener en cuenta/);
  assert.match(html, /Otras ofertas que te pueden interesar/);
  assert.match(html, /Compartir por WhatsApp/);
  assert.match(html, /t\.me\/share\/url/);
  assert.match(html, /Ha cambiado el precio o el stock/);
  assert.match(html, /Aviso%20sobre%20una%20oferta/);
  assert.match(html, /PRECIO DE OFERTA/);
  assert.match(html, /"@type":"Product"/);
  assert.match(html, /"@type":"BreadcrumbList"/);
  assert.doesNotMatch(html, /priceValidUntil/);
  assert.match(html, /rel="nofollow sponsored noreferrer"/);
  assert.match(html, new RegExp(`rel="canonical" href="https://chollosaldia\\.com/oferta/${id}/"`));
});

test("keeps an expired Telegram AliExpress offer as an honest historical page", async () => {
  const response = await render("/oferta/4473");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Tronsmart altavoz bluetooth/i);
  assert.match(html, /38,94/);
  assert.match(html, /manual-4473\.jpg/);
  assert.match(html, /data-offer-state="expired"/);
  assert.doesNotMatch(html, /https:\/\/schema\.org\/InStock/);
  assert.doesNotMatch(html, /href="https:\/\/s\.click\.aliexpress\.com/);
});

test("keeps older Telegram offers beyond the homepage card limit without a stale buy link", async () => {
  const response = await render("/oferta/4472");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Silla de Playa Plegable/i);
  assert.match(html, /11,27/);
  assert.match(html, /manual-4472\.jpg/);
  assert.match(html, /data-offer-state="expired"/);
  assert.doesNotMatch(html, /https:\/\/schema\.org\/InStock/);
  assert.doesNotMatch(html, /href="https:\/\/s\.click\.aliexpress\.com/);
});

test("does not present an expired coupon as currently valid", async () => {
  const response = await render("/oferta/amazon-B0GBV9WYXK");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /data-offer-state="expired"/);
  assert.doesNotMatch(html, /SZ5C67KL/);
  assert.doesNotMatch(html, /Ver oferta en Amazon/);
});

test("shows a bounded homepage grid with a recent-offers sorting option", async () => {
  const response = await render("/");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /class="dealCard"[\s\S]{0,1200}href="\/oferta\//);
  assert.match(html, /mostrando[\s\S]{0,30}\d+/);
  assert.match(html, /Más recientes/);
  assert.ok((html.match(/class="dealCard"/g) ?? []).length <= 18);
});

test("keeps the historical contact URL as a useful, indexable page", async () => {
  const response = await render("/contacto");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Has visto un chollo/i);
  assert.match(html, /t\.me\/aldiachollos/);
  assert.match(html, /mailto:chollosaldia@gmail\.com/);
  assert.match(html, /rel="canonical" href="https:\/\/chollosaldia\.com\/contacto\/"/);
});

test("explains the editorial verification method in an indexable page", async () => {
  const response = await render("/como-verificamos-ofertas");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /C[oó]mo verificamos las ofertas/);
  assert.match(html, /Filtramos el ruido/);
  assert.match(html, /"@type":"Article"/);
  assert.match(html, /rel="canonical" href="https:\/\/chollosaldia\.com\/como-verificamos-ofertas\/"/);
});

test("renders store pages with active offers and collection SEO", async () => {
  const response = await render("/ofertas/amazon");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<h1>Chollos de Amazon de hoy<\/h1>/);
  assert.match(html, /<title>Chollos Amazon hoy: ofertas, precios y cupones/);
  assert.match(html, /href="\/guias\/ofertas-amazon\/"/);
  assert.match(html, /"@type":"CollectionPage"/);
  assert.match(html, /rel="canonical" href="https:\/\/chollosaldia\.com\/ofertas\/amazon\/"/);
  assert.match(html, /href="\/oferta\//);
});

test("renders the technology category with its own collection SEO", async () => {
  const response = await render("/chollos/tecnologia");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Chollos de tecnolog[ií]a/);
  assert.match(html, /"@type":"CollectionPage"/);
  assert.match(html, /rel="canonical" href="https:\/\/chollosaldia\.com\/chollos\/tecnologia\/"/);
  assert.match(html, /name="robots" content="index, follow"/);
  assert.match(html, /Modelo y capacidad exactos/);
  assert.match(html, /Antes de comprar/);
});

test("renders expanded category landing pages with canonical metadata", async () => {
  const response = await render("/chollos/cocina");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Chollos de cocina/);
  assert.match(html, /"@type":"BreadcrumbList"/);
  assert.match(html, /rel="canonical" href="https:\/\/chollosaldia\.com\/chollos\/cocina\/"/);
  assert.match(html, /pequeños electrodomésticos/);
  assert.match(html, /Capacidad y medidas reales/);
});

test("renders a useful Amazon guide with Article and FAQ SEO", async () => {
  const response = await render("/guias/ofertas-amazon");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Como encontrar ofertas reales en Amazon/);
  assert.match(html, /"@type":"Article"/);
  assert.match(html, /"@type":"FAQPage"/);
  assert.match(html, /rel="canonical" href="https:\/\/chollosaldia\.com\/guias\/ofertas-amazon\/"/);
});

test("renders the GTA VI regional-price guide with transparent SEO and Wise affiliation", async () => {
  const response = await render("/gta-vi-mas-barato-ps5");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Dónde comprar GTA VI para PS5 en España/);
  assert.match(html, /Ya puedes ver.*GTA VI: An Extended Look/s);
  assert.match(html, /youtube-nocookie\.com\/embed\/tJbzMqJGH4k/);
  assert.match(html, /<title>GTA 6 barato: precio PS5, reserva y ahorro/);
  assert.match(html, /comprar GTA 6 barato PS5/);
  assert.match(html, /precio GTA VI España/);
  assert.match(html, /Reservar GTA VI para PS5/);
  assert.match(html, /Grand Theft Auto VI/);
  assert.match(html, /19 de noviembre de 2026/);
  assert.match(html, /PlayStation Store India/);
  assert.match(html, /"@type":"Article"/);
  assert.match(html, /"@type":"BreadcrumbList"/);
  assert.match(html, /"@type":"FAQPage"/);
  assert.match(html, /"@type":"VideoObject"/);
  assert.match(html, /"dateModified":"\d{4}-\d{2}-\d{2}T[^\"]+"/);
  assert.match(html, /href="\/chollos\/videojuegos\/"/);
  assert.match(html, /wise\.com\/invite\/ahpc\/pedrojesush5/);
  assert.equal((html.match(/<a href="https:\/\/wise\.com\/invite\/ahpc\/pedrojesush5"/g) ?? []).length, 3);
  assert.match(html, /rel="sponsored noopener noreferrer"/);
  assert.match(html, /no recomienda proporcionar datos inexactos/);
  assert.doesNotMatch(html, /100 % legal|más barato del mundo|jugar ahora/i);
});

test("renders conservative product pages with honest offer status and history", async () => {
  const sitemapResponse = await render("/sitemap.xml");
  const sitemap = await sitemapResponse.text();
  const productPaths = [...sitemap.matchAll(/https:\/\/chollosaldia\.com(\/producto\/[^<]+)/gu)].map((match) => match[1]);
  assert.ok(productPaths.length, "the sitemap should expose active product pages");
  const response = await render(productPaths[0]);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Mejor precio activo|Ahora mismo no hay una oferta activa/u);
  assert.match(html, /COMPARA TIENDAS/);
  assert.match(html, /HISTÓRICO REAL/);
  assert.match(html, /"@type":"Product"/);
  assert.doesNotMatch(html, /mínimo histórico garantizado/i);
});

test("renders new electronics and kitchen search guides", async () => {
  const [electronicsResponse, kitchenResponse] = await Promise.all([
    render("/guias/chollos-electronica"),
    render("/guias/ofertas-cocina"),
  ]);
  assert.equal(electronicsResponse.status, 200);
  assert.equal(kitchenResponse.status, 200);
  const [electronics, kitchen] = await Promise.all([electronicsResponse.text(), kitchenResponse.text()]);
  assert.match(electronics, /modelo ofertado/);
  assert.match(electronics, /href="\/chollos\/tecnologia\/"/);
  assert.match(electronics, /rel="canonical" href="https:\/\/chollosaldia\.com\/guias\/chollos-electronica\/"/);
  assert.match(kitchen, /capacidad, las medidas, la potencia/);
  assert.match(kitchen, /href="\/chollos\/cocina\/"/);
  assert.match(kitchen, /"@type":"FAQPage"/);
});

test("renders the unified search without indexing internal result URLs", async () => {
  const response = await render("/buscar");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Encuentra la oferta, el producto o la guía que necesitas/);
  assert.match(html, /Buscar producto, marca, categoría, tienda o guía/);
  assert.match(html, /name="robots" content="noindex, follow"/);
  assert.match(html, /rel="canonical" href="https:\/\/chollosaldia\.com\/buscar\/"/);
});

test("renders an indexable blog hub for existing search demand", async () => {
  const response = await render("/blog");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Buenas compras empiezan aquí/);
  assert.match(html, /<h1>Blog de chollos y guías de compra<\/h1>/);
  for (const shop of ["amazon","aliexpress","mediamarkt"]) assert.ok(html.includes('href="/ofertas/'+shop+'/"'));
  assert.match(html, /ÚLTIMA PUBLICACIÓN/);
  assert.match(html, /"@type":"CollectionPage"/);
  assert.match(html, /rel="canonical" href="https:\/\/chollosaldia\.com\/blog\/"/);
  assert.match(html, /href="\/guias\/chollos-electronica\/"/);
});

test("renders an indexable Telegram acquisition page with a direct join action", async () => {
  const response = await render("/telegram");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Canal de Telegram de chollos y ofertas/);
  assert.match(html, /Unirme gratis a @aldiachollos/);
  assert.match(html, /href="https:\/\/t\.me\/aldiachollos"/);
  assert.match(html, /rel="canonical" href="https:\/\/chollosaldia\.com\/telegram\/"/);
  assert.match(html, /"@type":"FAQPage"/);
});

test("keeps affiliate credentials out of the client source", async () => {
  const [client, example] = await Promise.all([
    readFile(new URL("../app/components/DealExplorer.tsx", import.meta.url), "utf8"),
    readFile(new URL("../.env.example", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(client, /TELEGRAM_BOT_TOKEN|IMPORT_SECRET|AMAZON_ASSOCIATE_TAG/);
  assert.match(example, /AMAZON_ASSOCIATE_TAG=/);
  assert.match(example, /TELEGRAM_BOT_TOKEN=/);
});

test("exports every linked store and category to GitHub Pages", async () => {
  const exporter = await readFile(new URL("../scripts/export-github.mjs", import.meta.url), "utf8");
  assert.match(exporter, /blog\/index\.html/);
  assert.match(exporter, /gta-vi-mas-barato-ps5\/index\.html/);
  assert.match(exporter, /buscar\/index\.html/);
  assert.match(exporter, /telegram\/index\.html/);
  for (const slug of ["amazon", "aliexpress", "miravia", "xiaomi", "pccomponentes", "el-corte-ingles", "mediamarkt"]) {
    assert.match(exporter, new RegExp(`\\b${slug}\\b`));
  }
  for (const slug of ["tecnologia", "videojuegos", "hogar", "cocina", "bricolaje", "juguetes", "moda", "deporte", "belleza"]) {
    assert.match(exporter, new RegExp(`\\b${slug}\\b`));
  }
  assert.match(exporter, /const guideIds =/);
  assert.match(exporter, /guias\/\$\{guide\}/);
});
