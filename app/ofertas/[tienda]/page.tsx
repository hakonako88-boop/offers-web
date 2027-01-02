import BrandLink from "../../components/BrandLink";
import type { Metadata } from "next";
import Link from "next/link";
import CouponCopy from "../../components/CouponCopy";
import AliCouponShelf from "../../components/AliCouponShelf";
import { offerDisplayTitle } from '../../lib/display-title';
import { notFound } from "next/navigation";
import { dealDiscount, dealHref, dealSavings, publishedDeals } from "../../lib/deals";
import "../mediamarkt.css";

const siteUrl = "https://chollosaldia.com";
const money = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

const stores = {
  amazon: {
    name: "Amazon",
    label: "Ofertas Amazon",
    eyebrow: "SELECCION AMAZON",
    title: "Ofertas de Amazon España: chollos y bajadas de precio",
    description: "Chollos de Amazon España para comparar por modelo y precio. Busca el cupón si lo hay y consulta qué ofertas requieren Prime o compra recurrente.",
    guidance: "Compara el mismo tamaño, capacidad y vendedor. Si ves un cupón, comprueba si hay que marcarlo en la ficha. Revisa si el precio requiere Prime o una compra recurrente y cuánto cuesta el envío sin suscripción.",
  },
  aliexpress: {
    name: "AliExpress",
    label: "Ofertas AliExpress",
    eyebrow: "SELECCION ALIEXPRESS",
    title: "Chollos de AliExpress España y cupones de descuento",
    description: "Ofertas de AliExpress en España: consulta el precio y los códigos publicados. Antes de pagar, revisa la variante, el mínimo de compra y los gastos de envío.",
    guidance: "Selecciona la variante y el destino antes de aplicar el código. Si te faltan 4 € para conseguir un cupón de 3 €, añadir algo que no necesitas encarece el pedido en 1 €. Compara los dos totales con envío.",
  },
  miravia: {
    name: "Miravia",
    label: "Ofertas Miravia",
    eyebrow: "SELECCION MIRAVIA",
    title: "Ofertas de Miravia seleccionadas para ahorrar.",
    description: "Ofertas y descuentos de Miravia en productos de belleza, hogar y tecnología. Consulta el precio publicado y el cupón cuando esté disponible.",
    guidance: "Comprueba el vendedor, las condiciones de envio y los cupones activos de Miravia antes de finalizar el pedido.",
  },
  xiaomi: {
    name: "Xiaomi",
    label: "Ofertas Xiaomi",
    eyebrow: "SELECCION XIAOMI",
    title: "Ofertas oficiales de Xiaomi con descuento real.",
    description: "Móviles, wearables y productos Xiaomi seleccionados desde el catálogo oficial, con precio anterior y enlace de afiliación comprobado.",
    guidance: "Comprueba la configuración, el color, el almacenamiento, el envío y la garantía indicados por Xiaomi antes de comprar.",
  },
  pccomponentes: {
    name: "PcComponentes",
    label: "Ofertas PcComponentes",
    eyebrow: "SELECCION PCCOMPONENTES",
    title: "Chollos de PcComponentes para renovar tu tecnología.",
    description: "Ofertas de PcComponentes filtradas por ahorro real en informática, gaming, móviles y electrónica de consumo.",
    guidance: "Revisa si el producto lo vende directamente PcComponentes, su estado, el plazo de entrega y las condiciones de devolución.",
  },
  "el-corte-ingles": {
    name: "El Corte Inglés",
    label: "Ofertas El Corte Inglés",
    eyebrow: "SELECCION EL CORTE INGLES",
    title: "Ofertas seleccionadas de El Corte Inglés.",
    description: "Descuentos de El Corte Inglés con precio anterior comprobable en tecnología, hogar, belleza, moda y otras categorías útiles.",
    guidance: "Comprueba la talla o variante, el vendedor, la entrega y si la promoción exige alguna condición adicional.",
  },
  mediamarkt: {
    name: "MediaMarkt",
    label: "Ofertas de MediaMarkt",
    eyebrow: "TECNOLOGÍA Y HOGAR",
    title: "Ofertas de MediaMarkt de hoy",
    description: "Encuentra ofertas de MediaMarkt por modelo y precio. Compara tecnología y electrodomésticos, consulta cuándo se publicó cada precio y revisa si requiere cupón.",
    guidance: "Comprueba la disponibilidad, la modalidad de entrega o recogida, la variante y el vendedor antes de finalizar la compra.",
  },
} as const;

type StoreSlug = keyof typeof stores;
type StorePageProps = { params: Promise<{ tienda: string }> };

function getStore(slug: string) {
  return stores[slug as StoreSlug];
}

function absoluteImageUrl(value: string) {
  try {
    return new URL(value, siteUrl).toString();
  } catch {
    return `${siteUrl}/og-chollosaldia-v2.png`;
  }
}

export function generateStaticParams() {
  return Object.keys(stores).map((tienda) => ({ tienda }));
}

export async function generateMetadata({ params }: StorePageProps): Promise<Metadata> {
  const { tienda } = await params;
  const store = getStore(tienda);
  if (!store) return { title: "Pagina no encontrada", robots: { index: false, follow: false } };
  const path = `/ofertas/${tienda}/`;
  const title = tienda === "amazon" ? "Chollos Amazon hoy: ofertas, precios y cupones" : tienda === "mediamarkt" ? "Ofertas MediaMarkt hoy: tecnología y electrodomésticos" : tienda==='aliexpress' ? 'Ofertas AliExpress de hoy: cupones y chollos' : `${store.label} de hoy: descuentos y precios`;
  return {
    title,
    description: store.description,
    alternates: { canonical: path },
    openGraph: { title: `${title} | Chollos al Dia`, description: store.description, url: path, images: [{ url: "/og-chollosaldia-v2.png", width: 1731, height: 909, alt: store.label }] },
    twitter: { card: "summary_large_image", title, description: store.description, images: ["/og-chollosaldia-v2.png"] },
  };
}

export default async function StoreOffersPage({ params }: StorePageProps) {
  const { tienda } = await params;
  const store = getStore(tienda);
  if (!store) notFound();

  const deals = publishedDeals.filter((deal) => deal.store === store.name);
  const displayedDeals = deals.slice(0, 60).map(deal=>({...deal,title:offerDisplayTitle(deal.title)}));
  // Selección entre los artículos visibles, sin dar por comprobados precios históricos.
  const picks = tienda === "mediamarkt" ? displayedDeals
    .filter(d => !d.priceCondition && !d.coupon && dealSavings(d) > 0)
    .sort((a,b) => dealSavings(b) - dealSavings(a))
    .filter((d,i,all) => all.findIndex(other => other.category === d.category) === i)
    .slice(0,3) : [];
  const averageDiscount = deals.length ? Math.round(deals.reduce((total, deal) => total + dealDiscount(deal), 0) / deals.length) : 0;
  const collectionSchema = {
    "@context": "https://schema.org",
    "@graph": [{
      "@type": "CollectionPage", "@id": `${siteUrl}/ofertas/${tienda}/`,
      name: store.label, description: store.description, inLanguage: "es-ES", isPartOf: { "@id": `${siteUrl}/#website` },
      mainEntity: { "@type": "ItemList", numberOfItems: displayedDeals.length, itemListElement: displayedDeals.map((deal, index) => ({ "@type": "ListItem", position: index + 1, url: `${siteUrl}${dealHref(deal.id)}`, name: deal.title, image: absoluteImageUrl(deal.imageUrl) })) },
    }, {
      "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Inicio", item: siteUrl },
        { "@type": "ListItem", position: 2, name: store.label, item: `${siteUrl}/ofertas/${tienda}/` },
      ],
    }],
  };

  return (
    <main className="storePage">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionSchema).replace(/</g, "\\u003c") }} />
      <div className="announcement"><div className="shell announcementInner"><span><b>Ofertas actualizadas</b> · descuentos y enlaces revisados al publicar</span><a href="https://t.me/aldiachollos" target="_blank" rel="noreferrer">Alertas en Telegram ↗</a></div></div>
      <header className="siteHeader"><div className="shell headerInner"><BrandLink /><nav aria-label="Navegacion principal"><Link href="/#ofertas">Ofertas de hoy</Link><a className="telegramLink" href="https://t.me/aldiachollos" target="_blank" rel="noreferrer">Telegram ↗</a></nav></div></header>
      <article className="storeArticle shell">
        <nav className="offerBreadcrumb" aria-label="Migas de pan"><Link href="/">Inicio</Link><span>/</span><b>{store.label}</b></nav>
        <header className="storeHero"><div><h1>{tienda === "amazon" ? "Chollos de Amazon de hoy" : store.title}</h1><p>{store.description}</p></div><aside><strong>{deals.length}</strong><span>ofertas activas</span><b>{averageDiscount ? `-${averageDiscount}%` : "Precio"}</b><small>{averageDiscount ? "descuento medio" : "registrado al publicar"}</small></aside></header>
        {picks.length > 0 && <section className="mmPicks" aria-label="Selección de MediaMarkt">
          <h2>Una oferta por categoría</h2>
          <p>De las ofertas que ves abajo, elegimos en cada categoría la que más euros rebaja sobre el precio de referencia publicado. No contamos cupones ni precios condicionados.</p>
          <ul>{picks.map(d => <li key={d.id}>
            <Link href={dealHref(d.id)}>
              <img src={d.imageUrl} alt="" width="80" height="80" />
              <div><small>{d.category}</small><b>{d.title}</b><strong>{money.format(d.price)}</strong> <span>Ver ficha →</span></div>
            </Link>
          </li>)}</ul>
          <p>¿Buscas alternativas? <Link href="/ofertas/amazon/">Amazon</Link> · <Link href="/ofertas/pccomponentes/">PcComponentes</Link> · <Link href="/instagram/">Ofertas de Instagram por foto</Link></p>
        </section>}
        {tienda === "aliexpress" && <AliCouponShelf deals={deals.filter(d => d.coupon && d.couponExpiresAt).map(({id,title,coupon,couponDiscount,couponMinimumSpend,couponExpiresAt,verifiedDate})=>({id,title,coupon,couponDiscount,couponMinimumSpend,couponExpiresAt,verifiedDate}))} />}
        <section className="storeDeals" aria-labelledby="store-deals-title"><div className="sectionIntro"><div><h2 id="store-deals-title">{store.label} de hoy</h2></div><p>Mostramos primero las {Math.min(60, deals.length)} ofertas más recientes. Los precios, el stock y los cupones pueden cambiar.</p></div>{deals.length ? <div className="dealGrid storeDealGrid">{displayedDeals.map((deal) => {
          const discount = dealDiscount(deal); const savings = dealSavings(deal);
          return <article className="dealCard" key={deal.id}><Link className="imageWrap dealPreviewLink" href={dealHref(deal.id)} aria-label={`Ver oferta: ${deal.title}`}><img src={deal.imageUrl} alt={deal.title} width={720} height={560} />{discount > 0 && <span className="discountBadge">-{discount}%</span>}<span className="storeBadge">{deal.store}</span></Link><div className="dealBody"><p className="categoryLabel">{deal.category}</p><h3><Link href={dealHref(deal.id)}>{deal.title}</Link></h3><div className="priceRow"><strong>{money.format(deal.price)}</strong>{discount > 0 && <span>Antes <s>{money.format(deal.oldPrice)}</s></span>}</div>{tienda === "mediamarkt" && deal.verifiedDate && Number.isFinite(Date.parse(deal.verifiedDate)) && <p>Precio comprobado: <time dateTime={deal.verifiedDate}>{new Intl.DateTimeFormat("es-ES", {day:"numeric", month:"short", year:"numeric", timeZone:"Europe/Madrid"}).format(new Date(deal.verifiedDate))}</time></p>}{savings > 0 && <p className="saving">Ahorras {money.format(savings)}</p>}{deal.coupon ? <CouponCopy code={deal.coupon} compact /> : <p className="noCoupon">{tienda === "mediamarkt" ? "Sin código de cupón registrado" : "Precio directo, sin cupon extra"}</p>}<Link className="dealButton" href={dealHref(deal.id)}>Ver oferta y analisis <span aria-hidden="true">→</span></Link></div></article>;
        })}</div> : <div className="empty"><b>Ahora mismo no hay ofertas activas de {store.name} que pasen nuestro filtro.</b><span>Vuelve pronto o consulta todas las ofertas seleccionadas.</span><Link href="/#ofertas">Ver todas las ofertas</Link></div>}</section>
        <section className="storeAdvice"><div><h2>Cómo comprar más barato en {store.name}</h2></div><div><p>{store.guidance}</p>
          {tienda === "amazon" && <p><strong>¿Te sale otro precio en Amazon?</strong> Si cuesta 35 € y el cupón resta 5 €, pagarás 30 € solo si se aplica a esa variante. Con 4 € de envío, el coste sería 34 €. <Link href="/guias/ofertas-amazon/">Cómo comparar las ofertas de Amazon</Link>.</p>}
          {tienda === "mediamarkt" && <p><strong>¿Es el mismo modelo?</strong> Busca el código completo, incluidas las letras finales. Si una tienda marca 299 € más 19 € de entrega y otra 309 € con envío incluido, la segunda cuesta 9 € menos. <Link href="/guias/detectar-chollos-reales/">Cómo comprobar una rebaja</Link>.</p>}
          {(tienda==='amazon'||tienda==='aliexpress')&&<p><Link href={tienda==='amazon'?'/tesla/#amazon':'/tesla/#productos-recibidos'}>Accesorios Tesla en {store.name}</Link> · <Link href="/tesla/#comparar">Comparar el coste final</Link></p>}
          <p><Link href="/telegram/">Recibir avisos gratis en Telegram</Link> · <Link href="/como-verificamos-ofertas/">Cómo revisamos las ofertas</Link></p></div></section>
      </article>
      <footer><div className="shell footnote"><span>© {new Date().getFullYear()} Chollos al Dia</span><p>Algunos enlaces son de afiliacion y pueden generar una comision sin cambiar el precio para ti.</p></div></footer>
    </main>
  );
}
