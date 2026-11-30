import BrandLink from "../../components/BrandLink";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import CouponCopy from "../../components/CouponCopy";
import OfferFreshness from "../../components/OfferFreshness";
import AdSlot from "../../components/AdSlot";
import { adsenseOfferSlot } from "../../lib/adsense";
import {
  dealDescription,
  dealDiscount,
  dealHref,
  dealPriceAssessment,
  dealSavings,
  dealSearchTitle,
  dealIsIndexable,
  getDealById,
  publishedDeals,
  allDeals,
} from "../../lib/deals";
import { categorySlugForName } from "../../lib/categories";
import { getProductForDeal, productHref } from "../../lib/products";
import StoreLogo from "../../components/StoreLogo";
import { offerDisplayTitle } from '../../lib/display-title';
import { offerBuyingNotes, priceConditionSummary } from '../../../scripts/offer-buying-notes.mjs';
import {verifiedProductSpecs} from '../../../scripts/verified-product-specs.mjs';
import styles from './price-panel.module.css';
import { isCollectableCoupon } from '../../../scripts/coupon-options.mjs';
import priceHistory from "../../../data/price-history.json";

const money = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const siteUrl = "https://chollosaldia.com";

function absoluteImageUrl(value: string) {
  try {
    return new URL(value, siteUrl).toString();
  } catch {
    return `${siteUrl}/og-chollosaldia-v2.png`;
  }
}

type OfferPageProps = {
  params: Promise<{ id: string }>;
};

export function generateStaticParams() {
  return allDeals.map((deal) => ({ id: deal.id }));
}

export async function generateMetadata({ params }: OfferPageProps): Promise<Metadata> {
  const { id } = await params;
  const deal = getDealById(id);
  if (!deal) return { title: "Oferta no encontrada", robots: { index: false, follow: false } };

  const productTitle = dealSearchTitle(deal.title);
  const compactTitle = productTitle.length > 68 ? `${productTitle.slice(0, 68).replace(/\s+\S*$/u, "")}…` : productTitle;
  const title = deal.active
    ? `${compactTitle} por ${money.format(deal.price)}${deal.coupon ? " con cupón" : ""}`
    : `${compactTitle} · Oferta finalizada`;
  const description = dealDescription(deal);
  const path = dealHref(deal.id);

  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: `${title} | Chollos al Día`,
      description,
      url: path,
      images: [{ url: absoluteImageUrl(deal.imageUrl), alt: productTitle }],
    },
    twitter: { card: "summary_large_image", title, description, images: [absoluteImageUrl(deal.imageUrl)] },
    robots: dealIsIndexable(deal.id) ? { index: true, follow: true } : { index: false, follow: true },
  };
}

function schemaFor(deal: NonNullable<ReturnType<typeof getDealById>>) {
  const publicUrl = `${siteUrl}${dealHref(deal.id)}`;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${publicUrl}#product`,
    url: publicUrl,
    name: dealSearchTitle(deal.title),
    image: [absoluteImageUrl(deal.imageUrl)],
    description: dealDescription(deal),
    category: deal.category,
    offers: deal.priceCondition ? undefined : {
      "@type": "Offer",
      url: publicUrl,
      priceCurrency: "EUR",
      price: deal.price.toFixed(2),
      seller: { "@type": "Organization", name: deal.store },
    },
  };
}

function breadcrumbSchemaFor(deal: NonNullable<ReturnType<typeof getDealById>>) {
  const categorySlug = categorySlugForName(deal.category);
  const categoryUrl = categorySlug ? `${siteUrl}/chollos/${categorySlug}/` : siteUrl;
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Inicio", item: siteUrl },
      { "@type": "ListItem", position: 2, name: deal.category, item: categoryUrl },
      { "@type": "ListItem", position: 3, name: deal.title, item: `${siteUrl}${dealHref(deal.id)}` },
    ],
  };
}

export default async function OfferPage({ params }: OfferPageProps) {
  const { id } = await params;
  const deal = getDealById(id);
  if (!deal) notFound();

  const discount = dealDiscount(deal);
  const savings = dealSavings(deal);
  const description = dealDescription(deal);
  const assessment = dealPriceAssessment(deal);
  const product = getProductForDeal(deal);
  const productTitle = dealSearchTitle(deal.title);
  const publicOfferUrl = `${siteUrl}${dealHref(deal.id)}`;
  const categorySlug = categorySlugForName(deal.category);
  const categoryHref = categorySlug ? `/chollos/${categorySlug}` : "/#ofertas";
  const shareText = `${productTitle} por ${money.format(deal.price)} en Chollos al Día`;
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText} ${publicOfferUrl}`)}`;
  const telegramShareUrl = `https://t.me/share/url?url=${encodeURIComponent(publicOfferUrl)}&text=${encodeURIComponent(shareText)}`;
  const reportUrl = `mailto:chollosaldia@gmail.com?subject=${encodeURIComponent(`Aviso sobre una oferta: ${deal.title}`)}&body=${encodeURIComponent(`Hola, he visto un cambio de precio, stock o cupón en esta oferta:\n\n${publicOfferUrl}\n\nCambio observado:`)}`;
  const relatedDeals = publishedDeals
    .filter((candidate) => candidate.id !== deal.id && candidate.active && candidate.category === deal.category && deal.category !== 'Otros / Sin clasificar')
    .sort((left, right) => Number(right.category === deal.category) - Number(left.category === deal.category) || Number(right.store === deal.store) - Number(left.store === deal.store))
    .slice(0, 3);
  const notes = offerBuyingNotes(deal);
  const specs = verifiedProductSpecs(deal.sourceProductId || deal.id, deal.title);
  const pros = [
    discount > 0 ? `Descuento visible del ${discount}% frente al precio anterior.` : "Precio localizado y enlazado directamente a la tienda.",
    ...notes.facts,
  ];
  const cons = notes.checks;
  const productSchema = JSON.stringify(schemaFor(deal)).replace(/</g, "\\u003c");
  const breadcrumbsSchema = JSON.stringify(breadcrumbSchemaFor(deal)).replace(/</g, "\\u003c");
  const historyKey = `${deal.store.toLowerCase()}:${deal.sourceProductId || ""}`;
  // Older snapshots were repeated by the scheduler without a new store check.
  // Only dated publication observations with explicit provenance are usable.
  const observations = ((priceHistory as Record<string, { date: string; price: number; source?: string }[]>)[historyKey] || []).filter(point => point.source === 'publication' && Number.isFinite(point.price) && point.price > 0).sort((a,b) => a.date.localeCompare(b.date));
  const minimumObserved = observations.length > 1 ? Math.min(...observations.map((point) => point.price)) : null;
  const maximumObserved = observations.length > 1 ? Math.max(...observations.map((point) => point.price)) : null;
  const chartWidth = 600;
  const chartHeight = 90;
  const chartPoints = observations.map((point, index) => `${(index / Math.max(1, observations.length - 1)) * chartWidth},${chartHeight - ((point.price - (minimumObserved ?? point.price)) / Math.max(1, (maximumObserved ?? point.price) - (minimumObserved ?? point.price))) * chartHeight}`).join(" ");

  return (
    <main className="offerPage">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: productSchema }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbsSchema }} />
      <div className="announcement">
        <div className="shell announcementInner"><span><b>Oferta analizada</b> · precio y enlace revisados al publicarla</span><a href="https://t.me/aldiachollos" target="_blank" rel="noreferrer">Alertas en Telegram ↗</a></div>
      </div>
      <header className="siteHeader">
        <div className="shell headerInner">
          <BrandLink />
          <nav aria-label="Navegación principal"><Link href="/">Ofertas de hoy</Link><a className="telegramLink" href="https://t.me/aldiachollos" target="_blank" rel="noreferrer">Telegram ↗</a></nav>
        </div>
      </header>

      <article className="offerArticle shell" data-offer-id={deal.id} data-offer-price={deal.price.toFixed(2)} data-offer-state={deal.active ? 'active' : 'expired'}>
        <nav className="offerBreadcrumb" aria-label="Migas de pan"><Link href="/">Inicio</Link><span>/</span><Link href={categoryHref}>{deal.category}</Link><span>/</span><b>Oferta</b></nav>
        <div className="offerHero">
          <div className="offerGallery"><div className="offerImageWrap"><img src={deal.imageUrl} alt={productTitle} width={960} height={760} fetchPriority="high" decoding="async" /><span className="storeBadge"><StoreLogo store={deal.store} /></span>{discount > 0 && <span className="offerDiscount">−{discount}%</span>}</div><p>Imagen del producto. Comprueba la variante elegida en la tienda.</p></div>
          <div className="offerSummary">
            <p className="offerKicker">{deal.category}{deal.subcategory ? ` · ${deal.subcategory}` : ""} · {deal.active ? (deal.oldPrice > deal.price ? "Rebaja anunciada" : "Precio localizado") : "Oferta finalizada"}</p>
            <h1>{offerDisplayTitle(productTitle)}</h1>
            <p className="offerLead">{notes.summary}</p>
            <div className="offerPriceBox">
              <span>{deal.priceCondition ? 'PRECIO CON CONDICIONES · DESDE' : deal.oldPrice > deal.price ? 'PRECIO DE OFERTA' : 'PRECIO LOCALIZADO'}</span>
              <strong>{money.format(deal.price)}</strong>
              {deal.priceCondition && <p role="note">{priceConditionSummary(deal.priceCondition)}</p>}
              {deal.active && deal.coupon && <CouponCopy code={deal.coupon} discount={deal.couponDiscount} minimumSpend={deal.couponMinimumSpend} />}
              <dl className={styles.comparison}>
                {deal.oldPrice > deal.price && <div><dt>Precio anterior anunciado</dt><dd><s>{money.format(deal.oldPrice)}</s></dd></div>}
                {savings > 0 && <div><dt>Ahorro frente al anterior</dt><dd>{money.format(savings)} · {discount}%</dd></div>}
                {minimumObserved !== null && new Set(observations.map(point=>point.date.slice(0,10))).size >= 2 && <div><dt>Menor precio publicado aquí</dt><dd>{money.format(minimumObserved)}</dd></div>}
              </dl>
              {observations.length === 1 && <p>Primer precio registrado para este producto.</p>}
              {observations.length >= 2 && observations.at(-1)?.price === deal.price && <p>Frente al registro del {observations.at(-2)!.date}: {observations.at(-2)!.price === deal.price ? "sin cambio de precio" : `${observations.at(-2)!.price > deal.price ? "ha bajado" : "ha subido"} ${money.format(Math.abs(observations.at(-2)!.price - deal.price))}`}. Son precios publicados, no un mínimo histórico.</p>}
            </div>
            {deal.active ? <a className="offerCta" href={deal.affiliateUrl} target="_blank" rel="nofollow sponsored noreferrer">Ir a la oferta en {deal.store} <span aria-hidden="true">→</span></a> : <div className="expiredNotice"><b>Oferta finalizada</b><p>Este fue el último precio registrado. La tienda puede haber cambiado el precio o retirado el producto.</p></div>}
            {deal.coupon && Number(deal.couponMinimumSpend) > deal.price && <p>El mínimo de cesta es {money.format(deal.couponMinimumSpend!)}. Si la tienda cuenta el precio mostrado de {money.format(deal.price)} para ese mínimo, faltan {money.format(deal.couponMinimumSpend! - deal.price)} en artículos válidos. Comprueba el total antes de pagar.</p>}
            {deal.priceCondition && <details className="offerConditions"><summary>Condiciones completas de esta oferta</summary><p>{deal.priceCondition}</p></details>}
            <div className="offerShare"><span>¿Conoces a alguien a quien le interese?</span><div><a href={whatsappShareUrl} target="_blank" rel="noreferrer">Compartir por WhatsApp</a><a href={telegramShareUrl} target="_blank" rel="noreferrer">Enviar por Telegram</a></div></div>
            <p className="offerMeta"><span aria-hidden="true" /><OfferFreshness date={deal.verifiedDate} fallback={deal.verifiedAt} /> · Precio sujeto a cambios.</p>
            {product && <Link className="offerProductLink" href={productHref(product)}>Comparar este producto y sus tiendas →</Link>}
            {specs && <section className={styles.specs}><h2>Características del {specs.model}</h2><ul>{specs.facts.map((spec:string)=><li key={spec}>{spec}</li>)}</ul><small>Fuente: <a href={specs.source}>ficha técnica de {specs.brand}</a>. Consultada el {specs.checked || '23 de noviembre de 2026'}.</small></section>}
            <a className="offerReport" href={reportUrl}>¿Ha cambiado el precio o el stock? Avísanos</a>
          </div>
        </div>

        <section className="offerContent" aria-labelledby="analysis-title">
          <div className="offerIntro"><h2 id="analysis-title">Claves para decidir</h2><p>{notes.advice}</p>{deal.coupon && <p>{isCollectableCoupon(deal.coupon) ? 'Recoge el cupón en la ficha de la tienda y comprueba el descuento en el resumen de compra.' : 'Introduce el código indicado y comprueba su aplicación. No vuelvas a restarlo al precio publicado.'}</p>}</div>
          <div className="prosCons">
            <section className="pros"><h3><span aria-hidden="true">✓</span> Datos de la publicación</h3><ul>{pros.map((item) => <li key={item}>{item}</li>)}</ul></section>
            <section className="cons"><h3><span aria-hidden="true">!</span> A tener en cuenta</h3><ul>{cons.map((item) => <li key={item}>{item}</li>)}</ul></section>
          </div>
        </section>

<section className="offerDecision" aria-labelledby="decision-title"><div><h2 id="decision-title">¿Merece la pena?</h2><span className="assessmentBadge">{assessment.label}</span><p>{assessment.explanation}</p></div><dl><div><dt>Precio actual o último registrado</dt><dd>{money.format(deal.price)}</dd></div><div><dt>Precio anterior publicado</dt><dd>{deal.oldPrice > deal.price ? money.format(deal.oldPrice) : "No disponible"}</dd></div><div><dt>Ahorro publicado</dt><dd>{savings > 0 ? `${money.format(savings)} · ${discount} %` : "No verificable"}</dd></div><div><dt>Cupón necesario</dt><dd>{deal.coupon ? `Sí · ${deal.coupon}` : "No indicado"}</dd></div><div><dt>Tienda</dt><dd>{deal.store}</dd></div><div><dt>Vendedor</dt><dd>No disponible</dd></div><div><dt>Gastos de envío</dt><dd>No disponibles · comprobar en tienda</dd></div><div><dt>Detección / última comprobación</dt><dd>{deal.verifiedAt}</dd></div></dl></section>

        <section className="priceHistoryEmpty" aria-labelledby="history-title"><h2 id="history-title">{observations.length > 1 ? 'Historial de precios publicados' : 'Sin histórico suficiente'}</h2><p>{observations.length > 1 ? `Estos son los precios que hemos publicado para este producto en ${observations.length} fechas distintas. No es el histórico completo de la tienda ni acredita su precio mínimo de los últimos 30 días. Los cupones y condiciones pueden variar entre publicaciones.` : 'Todavía no disponemos de precios en distintas fechas para comparar este producto. El precio anterior anunciado por la tienda no equivale a un histórico. No mostramos una gráfica ni mínimos estimados.'}</p>{observations.length > 1 && <><svg className="priceHistoryChart" viewBox="-8 -8 616 126" role="img" aria-label={`Precios publicados del ${observations[0].date} al ${observations.at(-1)?.date}`}><polyline points={chartPoints} fill="none" stroke="#135a47" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg><div><span>Último publicado<strong>{money.format(observations.at(-1)!.price)}</strong></span><span>Menor publicado<strong>{money.format(minimumObserved!)}</strong></span><span>Mayor publicado<strong>{money.format(maximumObserved!)}</strong></span><span>Fechas registradas<strong>{observations.length}</strong></span></div><table><thead><tr><th>Fecha de publicación</th><th>Precio publicado</th></tr></thead><tbody>{observations.map(point => <tr key={point.date}><td>{point.date}</td><td>{money.format(point.price)}</td></tr>)}</tbody></table></>}</section>

        <AdSlot slot={adsenseOfferSlot} placement="offer" />

        <section className="offerTelegramJoin" aria-labelledby="offer-telegram-title">
          <div className="offerTelegramIcon" aria-hidden="true">↗</div>
          <div><h2 id="offer-telegram-title">Recibe el próximo chollo antes de que se agote.</h2><p>Entra al canal de Chollos al Día para recibir ofertas seleccionadas, precios claros y cupones cuando estén disponibles. No necesitas dejar tu correo.</p></div>
          <a href="https://t.me/aldiachollos" target="_blank" rel="noreferrer">Unirme a @aldiachollos <span aria-hidden="true">→</span></a>
        </section>

        {relatedDeals.length > 0 && <section className="relatedDeals" aria-labelledby="related-title"><div className="sectionIntro"><div><h2 id="related-title">Otras ofertas que te pueden interesar.</h2></div><p>Selección activa de la misma tienda o categoría.</p></div><div className="dealGrid">{relatedDeals.map((related) => <article className="dealCard" key={related.id}><Link className="imageWrap dealPreviewLink" href={dealHref(related.id)} aria-label={`Ver oferta: ${related.title}`}><img src={related.imageUrl} alt={related.title} width={720} height={560} /><span className="storeBadge">{related.store}</span></Link><div className="dealBody"><p className="categoryLabel">{related.category}</p><h3><Link href={dealHref(related.id)}>{related.title}</Link></h3><div className="priceRow"><strong>{money.format(related.price)}</strong>{related.oldPrice > related.price && <span>Antes <s>{money.format(related.oldPrice)}</s></span>}</div><Link className="dealButton" href={dealHref(related.id)}>Ver oferta <span aria-hidden="true">→</span></Link></div></article>)}</div></section>}

        <section className="offerPurchase" aria-labelledby="purchase-title"><div><h2 id="purchase-title">{deal.active ? "Comprueba el precio final antes de pagar." : "Esta oferta terminó, pero hay alternativas actuales."}</h2><p>{deal.active ? "El enlace te lleva a la tienda. Allí podrás revisar disponibilidad, gastos de envío, variantes y condiciones de compra." : "Conservamos el último precio para que puedas comparar. Revisa las ofertas activas relacionadas antes de decidir."}</p></div>{deal.active ? <a className="primaryButton" href={deal.affiliateUrl} target="_blank" rel="nofollow sponsored noreferrer">Ver oferta en {deal.store} <span aria-hidden="true">→</span></a> : <Link className="primaryButton" href="/#ofertas">Ver ofertas actuales <span aria-hidden="true">→</span></Link>}</section>
      </article>
      <footer><div className="shell footnote"><span>© {new Date().getFullYear()} Chollos al Día</span><p><Link href="/contacto">Contacto</Link> · <a href="mailto:chollosaldia@gmail.com">chollosaldia@gmail.com</a></p><p>Algunos enlaces son de afiliación y pueden generar una comisión sin cambiar el precio para ti.</p></div></footer>
    </main>
  );
}
