import type { Metadata } from "next";
import BrandLink from "../components/BrandLink";
import { getDealById, dealHref } from "../lib/deals";
import history from "../../data/instagram-publications.json";
import "./instagram.css";
import { photoRef } from "../../scripts/instagram-design.mjs";
import PhotoFinder from "./PhotoFinder";
import CouponCopy from "../components/CouponCopy";
import { couponOptions } from "../../scripts/coupon-options.mjs";

export const metadata: Metadata = {
  title: "Ofertas de Instagram de Chollos al Día · @chollosaldia.esp",
  description: "Localiza por la foto los productos de @chollosaldia.esp. Consulta el precio, los cupones y la tienda de cada oferta de Instagram de Chollos al Día.",
  alternates: { canonical: "/instagram/" },
  robots: { index: history.published.length > 0, follow: true },
  openGraph: {
    title: "Chollos al Día en Instagram | Ofertas por foto",
    description: "Encuentra el producto del carrusel, revisa su precio y consulta cómo aplicar el cupón.",
    url: "/instagram/", type: "website", locale: "es_ES", siteName: "Chollos al Día",
    images: ["/og-chollosaldia-v3.png"],
  },
};

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const madrid = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});

export default function InstagramPage() {
  const seen = new Set<string>();
  const posts = [...history.published]
    .filter(p => p.offerId && p.publishedAt && Number.isFinite(Date.parse(p.publishedAt)))
    .sort((a,b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .flatMap(p => {
      const deal = getDealById(p.offerId);
      if (!deal || seen.has(deal.id) || !deal.imageUrl || !(deal.price > 0) || !deal.affiliateUrl) return [];
      seen.add(deal.id);
      const code = deal.active && deal.coupon && (!deal.couponExpiresAt || Date.parse(deal.couponExpiresAt) > Date.now())
        && couponOptions(deal.coupon).codes.length ? deal.coupon : "";
      const slide = "slide" in p && typeof p.slide === "number" ? p.slide : 0;
      return [{ deal, code, slide, at: p.publishedAt, title: p.title || deal.title }];
    }).slice(0, 40);
  return <main className="igHub">
    <header className="igHead"><BrandLink /><a href="/">Todas las ofertas →</a></header>
    <section className="igIntro">
      <h1>Ofertas de Instagram</h1>
      <p>Busca la referencia que empieza por CD o escribe el modelo. Si vienes de un carrusel, comprueba el número de foto y toca el producto para abrir su ficha.</p>
      <a className="igFollow" href="https://www.instagram.com/chollosaldia.esp/" target="_blank" rel="noopener noreferrer">Seguir a @chollosaldia.esp en Instagram ↗</a>
    </section>
    <p className="igNotice">Publicidad · Algunos enlaces generan comisión. Comprueba el precio final en la tienda.</p>
    {posts.length ? <PhotoFinder entries={posts.map(({deal,title,code})=>({
      store: deal.store, active: deal.active, hasCode: Boolean(code),
      words: [photoRef(deal.id),title,deal.title,deal.category,deal.store,code].join(" ")
    }))}>
      {posts.map(({ deal, at, title, code, slide }, index) =>
        <li key={deal.id}>
          <a className="igProduct" href={dealHref(deal.id)}>
            <div className="igPhoto"><img src={deal.imageUrl} alt="" loading={index < 3 ? "eager" : "lazy"} /></div>
            <div className="igInfo">
              <div className="igMeta"><b>{deal.store}</b><time dateTime={at}>{madrid.format(new Date(at))}</time></div>
              <small className="igSlide">{slide > 0 ? "Foto "+slide+" · " : ""}Ref. {photoRef(deal.id)}</small>
              <h2>{title}</h2>
              <div className="igLine">
                <strong>{deal.active ? euros.format(deal.price) : "Finalizada"}</strong>
                <span>{deal.active ? "Ver oferta" : "Ver ficha"} →</span>
              </div>
            </div>
          </a>
          {code && <div className="igCode"><CouponCopy code={code} compact /></div>}
        </li>)}
    </PhotoFinder> : <p>No hay ofertas de Instagram disponibles en este momento. <a href="/">Ver los chollos de hoy →</a></p>}
    <a className="igAll" href="/#ofertas">Explorar todos los chollos →</a>
  </main>;
}
