import type { Metadata } from "next";
import BrandLink from "../components/BrandLink";
import { getDealById, dealHref } from "../lib/deals";
import history from "../../data/instagram-publications.json";
import "./instagram.css";

export const metadata: Metadata = {
  title: "Ofertas de Instagram · @chollosaldia.esp",
  description: "Encuentra por la foto las ofertas de nuestro Instagram. Consulta el precio publicado, el cupón y el enlace a la tienda.",
  alternates: { canonical: "/instagram/" },
  robots: { index: false, follow: true },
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
      return [{ deal, at: p.publishedAt, title: p.title || deal.title }];
    }).slice(0, 40);
  return <main className="igHub">
    <header className="igHead"><BrandLink /><a href="/">Todas las ofertas →</a></header>
    <section className="igIntro">
      <a href="https://www.instagram.com/chollosaldia.esp/" rel="noreferrer">@chollosaldia.esp ↗</a>
      <h1>¿Lo viste en Instagram?</h1>
      <p>Toca la foto para ver la oferta y el botón de compra. Las más recientes aparecen primero.</p>
    </section>
    <p className="igNotice">Publicidad · Algunos enlaces generan comisión. Comprueba el precio final en la tienda.</p>
    {posts.length ? <ul className="igGrid">
      {posts.map(({ deal, at, title }, index) =>
        <li key={deal.id}>
          <a className="igProduct" href={dealHref(deal.id)}>
            <div className="igPhoto"><img src={deal.imageUrl} alt="" loading={index < 3 ? "eager" : "lazy"} /></div>
            <div className="igInfo">
              <div className="igMeta"><b>{deal.store}</b><time dateTime={at}>{madrid.format(new Date(at))}</time></div>
              <h2>{title}</h2>
              <div className="igLine">
                <strong>{deal.active ? euros.format(deal.price) : "Finalizada"}</strong>
                <span>{deal.active ? "Ver oferta" : "Ver ficha"} →</span>
              </div>
            </div>
          </a>
        </li>)}
    </ul> : <p>No hay ofertas de Instagram disponibles en este momento. <a href="/">Ver los chollos de hoy →</a></p>}
    <a className="igAll" href="/#ofertas">Explorar todos los chollos →</a>
  </main>;
}
