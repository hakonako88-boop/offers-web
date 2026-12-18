import {publishedDeals,dealHref} from '../lib/deals';
import {brick} from '../../scripts/chollosbrick.mjs';
import css from './brick.module.css';

const sets=publishedDeals.filter(d=>d.active && d.imageUrl && !(d.store==='AliExpress' && /\blego\b/i.test(d.title)) && brick(d.title,d.price));
export const metadata={
  title:'ChollosBrick | Ofertas de bloques de construcción',
  description:'Compara sets de construcción por precio, tienda y coste por 100 piezas. Consulta la variante y los cupones en cada ficha.',
  alternates:{canonical:'/chollosbrick/'},
  robots:{index:sets.length>0,follow:true}
};

export default function ChollosBrick(){
 return <main className={css.page}>
  <a href="/">← Chollos al Día</a>
  <header>
   <strong>CONSTRUYE MÁS · PAGA MENOS</strong>
   <h1>Chollos<span>Brick</span></h1>
   <p>Ofertas de bloques de construcción</p>
   <a href="https://t.me/ChollosBrick">Unirme a Telegram ↗</a>
  </header>
  <h2>¿Qué vas a montar?</h2>
  <p>Compara el coste por 100 piezas entre sets de tamaño similar. Comprueba la variante antes de comprar: los minibloques y las piezas estándar no siempre encajan entre sí.</p>
  {!sets.length && <p>Ahora no hay sets activos. Puedes recibir las próximas ofertas en Telegram.</p>}
  <section>{sets.map(d=>{
   const info=brick(d.title,d.price);
   return <a key={d.id} href={dealHref(d.id)}>
    <img src={d.imageUrl} alt="" loading="lazy"/>
    <small>{d.store}</small>
    <h3>{d.title}</h3>
    <b>{d.price.toFixed(2).replace('.',',')} €</b>
    {d.priceCondition && <span>{d.priceCondition}</span>}
    {d.coupon && <span>Cupón: {d.coupon}</span>}
    {info?.unit && <span>{info.pieces} piezas · {info.unit} / 100 piezas</span>}
    <strong>Ver ficha y condiciones →</strong>
   </a>
  })}</section>
  <p>Podemos recibir una comisión por compras desde nuestras fichas. El precio final lo indica la tienda.</p>
 </main>
}
