import BrandLink from "../components/BrandLink";
import type { Metadata } from "next";
import Link from "next/link";
import "../legal.css";

export const metadata: Metadata = {
  title: "Contacto y colaboraciones con marcas y tiendas",
  description: "Envía un chollo o propón una colaboración con Chollos al Día. Qué necesitamos para revisar cupones, productos y sorteos en España.",
  alternates: { canonical: "/contacto/" },
};

export default function ContactPage() {
  return (
    <main className="legalPage">
      <header className="legalHead shell">
        <BrandLink />
      </header>
      <article className="legalBody shell">
        <p className="eyebrow"><span aria-hidden="true" />CONTACTO</p>
        <h1>Contacto y colaboraciones</h1>
        <p>La vía más rápida para seguir las alertas y contactar con Chollos al Día es nuestro canal de Telegram.</p>
        <div className="notice"><strong>Ofertas y avisos:</strong> entra en el canal para recibir las publicaciones nuevas y comprobar sus condiciones antes de comprar.</div>
        <p><a className="primaryButton" href="https://t.me/aldiachollos" target="_blank" rel="noreferrer">Abrir canal de Telegram <span aria-hidden="true">↗</span></a></p>
        <p>También puedes seguir a <a href="https://www.instagram.com/chollosaldia.esp/"><strong>@chollosaldia.esp en Instagram ↗</strong></a> o <a href="/instagram/">buscar una oferta por su foto</a>.</p>
        <h2>Escríbenos por correo</h2>
        <p>Si quieres enviarnos una oferta, proponer una colaboración o hacernos una consulta, puedes escribirnos directamente.</p>
        <p><a className="primaryButton" href="mailto:chollosaldia@gmail.com?subject=Contacto%20desde%20Chollos%20al%20D%C3%ADa">chollosaldia@gmail.com <span aria-hidden="true">→</span></a></p>
        <h2 id="marcas">¿Representas a una marca o tienda?</h2>
        <p>Podemos valorar un cupón exclusivo, una guía de compra o un sorteo para nuestra comunidad en España. Consulta ejemplos en el <Link href="/blog/">blog de chollos</Link> y en las <Link href="/instagram/">ofertas de Instagram</Link>.</p>
        <div className="notice"><strong>Qué incluir en tu propuesta</strong>
          <ul><li>Producto, modelo exacto y enlace a la ficha oficial.</li>
          <li>Precio con envío a España, fechas, unidades y condiciones del cupón.</li>
          <li>Si propones un sorteo, indica qué incluye el premio, quién lo envía y a qué territorios.</li></ul>
        </div>
        <p>Revisamos cada propuesta antes de publicarla. Identificamos la publicidad y los enlaces de afiliación. Recibir una muestra no garantiza una reseña favorable.</p>
        <h2>Antes de compartir una oferta</h2>
        <p>Incluye el enlace directo del producto, el precio final y, si existe, el cupón o el precio anterior. Así podremos comprobarla y evitar publicaciones repetidas o incompletas.</p>
        <p><Link href="/">← Volver a las ofertas activas</Link></p>
      </article>
    </main>
  );
}
