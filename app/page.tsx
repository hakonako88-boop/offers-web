import type { Metadata } from "next";
import catalogueHistory from "../data/price-history.json";
import { DealExplorer, type Deal, type DealSummary } from "./components/DealExplorer";
import { dealDiscount, dealHref, publishedDeals } from "./lib/deals";
import { isProductSelection, publishedPosts } from "./lib/posts";
import {periodTopOffers} from '../scripts/period-top-offers.mjs';
import PeriodTopOffers from './components/PeriodTopOffers';
import SeasonalBanners from './components/SeasonalBanners';
import TodayGtaFeature from './components/TodayGtaFeature';

const title = "Chollos de hoy: ofertas, descuentos y cupones";
const description = "Compara chollos de Amazon, AliExpress y Miravia en España. Encuentra ofertas por menos de 20 €, cupones y guías para comprar más barato.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/" },
  openGraph: {
    title: `${title} | Chollos al Día`,
    description,
    url: "/",
    images: [{ url: "/og-chollosaldia-v3.png", width: 1200, height: 630, alt: "Chollos al Día: los chollos que sí merecen tu atención" }],
  },
  twitter: { card: "summary_large_image", title: `${title} | Chollos al Día`, description, images: ["/og-chollosaldia-v3.png"] },
};

const websiteSchema = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": "https://chollosaldia.com/#website",
      name: "Chollos al Día",
      url: "https://chollosaldia.com/",
      inLanguage: "es-ES",
      description,
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: "https://chollosaldia.com/buscar/?q={search_term_string}",
        },
        "query-input": "required name=search_term_string",
      },
      publisher: { "@id": "https://chollosaldia.com/#organization" },
    },
    {
      "@type": "Organization",
      "@id": "https://chollosaldia.com/#organization",
      name: "Chollos al Día",
      url: "https://chollosaldia.com/",
      logo: {
        "@type": "ImageObject",
        url: "https://chollosaldia.com/favicon-512.png",
        width: 512,
        height: 512,
      },
      sameAs: ["https://t.me/aldiachollos", "https://www.tiktok.com/@chollosaldia.com", "https://www.pinterest.com/chollosaldia/"],
      email: "chollosaldia@gmail.com",
      contactPoint: [{ "@type": "ContactPoint", email: "chollosaldia@gmail.com", contactType: "customer support", availableLanguage: "Spanish" }],
    },
  ],
};

const collectionSchema = {
  "@context": "https://schema.org",
  "@type": "CollectionPage",
  "@id": "https://chollosaldia.com/#ofertas",
  name: "Chollos de hoy y ofertas del día",
  description,
  inLanguage: "es-ES",
  isPartOf: { "@id": "https://chollosaldia.com/#website" },
  mainEntity: {
    "@type": "ItemList",
    numberOfItems: publishedDeals.length,
    itemListElement: publishedDeals.slice(0, 20).map((deal, index) => ({
      "@type": "ListItem",
      position: index + 1,
      url: `https://chollosaldia.com/oferta/${encodeURIComponent(deal.id)}/`,
      name: deal.title,
    })),
  },
};

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "¿Dónde encontrar ofertas y chollos de hoy?",
      acceptedAnswer: { "@type": "Answer", text: "En Chollos al Día reunimos ofertas activas con producto identificable, precio visible y enlace directo. Puedes filtrar por tienda, categoría, descuento o cupón y recibir alertas gratuitas en Telegram." },
    },
    {
      "@type": "Question",
      name: "¿Cómo seleccionáis las ofertas?",
      acceptedAnswer: { "@type": "Answer", text: "Priorizamos descuentos visibles, precios comparados, productos con actividad y enlaces de compra que se puedan comprobar." },
    },
    {
      "@type": "Question",
      name: "¿El precio final puede cambiar?",
      acceptedAnswer: { "@type": "Answer", text: "Sí. Las tiendas pueden modificar el precio, el stock o las condiciones sin previo aviso. Mostramos el dato disponible cuando se publica la oferta." },
    },
    {
      "@type": "Question",
      name: "¿Comprar desde estos enlaces cuesta más?",
      acceptedAnswer: { "@type": "Answer", text: "No. Algunos enlaces son de afiliación y pueden generar una comisión para Chollos al Día, sin aumentar el precio para ti." },
    },
  ],
};

export default function Home() {
  // Keep the landing page fast: every active offer remains available through
  // its own indexable URL, sitemap, store and category pages.
  // The browser receives the complete active inventory so counts and filters
  // describe the same set. DealExplorer renders only 12 cards initially and
  // progressively reveals more on request, keeping the first visit focused.
  const budget = publishedDeals.filter(d=>d.active && d.price>0 && d.price<20).slice(0,4);
  const homepageDeals = publishedDeals.map((deal) => {
    // Product-level histories on marketplaces with selectable variants are
    // not evidence of a previous price for the selected variant.
    const asin = deal.store === "Amazon" && deal.affiliateUrl.match(/\/dp\/([A-Z0-9]{10})(?:[/?#]|$)/i)?.[1]?.toUpperCase();
    const day = deal.verifiedDate?.slice(0, 10);
    const rows = asin ? (catalogueHistory as Record<string, {date:string;price:number}[]>)[`amazon:amazon-${asin}`] : undefined;
    const previous = day ? rows?.filter(row => row.date < day && Date.parse(day)-Date.parse(row.date)<=30*86400000).sort((a,b)=>b.date.localeCompare(a.date))[0] : undefined;
    const observed = previous && !deal.priceCondition && !deal.coupon && previous.price === deal.oldPrice;
    return { ...deal, oldPrice: observed ? deal.oldPrice : deal.price, store: deal.store as Deal["store"] };
  });
  const discountedDeals = publishedDeals.filter((deal) => deal.oldPrice > deal.price);
  const summary: DealSummary = {
    total: publishedDeals.length,
    averageDiscount: discountedDeals.length ? Math.round(discountedDeals.reduce((total, deal) => total + dealDiscount(deal), 0) / discountedDeals.length) : 0,
    stores: {
      Amazon: publishedDeals.filter((deal) => deal.store === "Amazon").length,
      AliExpress: publishedDeals.filter((deal) => deal.store === "AliExpress").length,
      Miravia: publishedDeals.filter((deal) => deal.store === "Miravia").length,
      Xiaomi: publishedDeals.filter((deal) => deal.store === "Xiaomi").length,
      PcComponentes: publishedDeals.filter((deal) => deal.store === "PcComponentes").length,
      ElCorteIngles: publishedDeals.filter((deal) => deal.store === "El Corte Inglés").length,
      MediaMarkt: publishedDeals.filter((deal) => deal.store === "MediaMarkt").length,
    },
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }} />
      <TodayGtaFeature />
      <DealExplorer featuredIds={periodTopOffers(publishedDeals, 1).map((deal: {id:string}) => deal.id)} initialDeals={homepageDeals} posts={publishedPosts.filter(isProductSelection).slice(0, 6)} aliexpressCampaignPost={publishedPosts.find((post) => post.id === "aliexpress-11-11-2026-cupones-ofertas")} summary={summary} campaignBanners={<SeasonalBanners renderedAt={Date.now()}/>} featuredSelection={<PeriodTopOffers deals={publishedDeals} renderedAt={Date.now()}/>} />
      <nav aria-label="Guías y ofertas de Chollos al Día" style={{ maxWidth: "76rem", margin: "2rem auto", padding: "0 1rem" }}>
        <h2>Guías de compra y ofertas por tienda</h2>
        <ul style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem 1.5rem", listStyle: "none", padding: 0 }}>
          <li><a href="/telegram/">Recibir alertas gratis por Telegram</a></li>
          <li><a href="/ofertas/miravia/">Cupones y ofertas de Miravia</a></li>
          <li><a href="/ofertas/pccomponentes/">Informática en PcComponentes</a></li>
          <li><a href="/gta-vi-mas-barato-ps5/">Dónde comprar GTA VI para PS5</a></li>
          <li><a href="/tesla/">Accesorios Tesla Model 3 y Model Y</a></li>
          <li><a href="/ofertas/amazon/">Ofertas de Amazon</a></li>
          <li><a href="/ofertas/aliexpress/">Ofertas de AliExpress</a></li>
          <li><a href="/blog/">Comparativas y guías de compra</a></li>
        </ul>
        {budget.length>0 && <section id="menos-de-20"><h2>Chollos por menos de 20 €</h2>
          <p>Precio anunciado antes de posibles gastos. Un envío gratis no siempre significa que el pedido salga más barato: compara el total sin añadir artículos innecesarios.</p>
          <ul>{budget.map(d=><li key={d.id}><a href={dealHref(d.id)}>{d.title} · {d.price.toFixed(2).replace('.',',')} € en {d.store}</a></li>)}</ul>
        </section>}
      </nav>
    </>
  );
}
