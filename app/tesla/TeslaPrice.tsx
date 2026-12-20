'use client';
import { useEffect, useState } from 'react';
import { freshTeslaPrice, teslaCoupon, estimatedTotal } from '../../scripts/tesla-pricing.mjs';
import CouponCopy from '../components/CouponCopy';
type Observation = { listedPrice: number | null; currency: string; checkedAt: string; coupon: unknown };
const money = (value: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(value);
export default function TeslaPrice({ observation, renderedAt }: { observation?: Observation; renderedAt: number }) {
  const [now, setNow] = useState(renderedAt);
  useEffect(() => { const tick = () => setNow(Date.now()); tick(); const timer = setInterval(tick, 60000); return () => clearInterval(timer); }, []);
  const fresh = freshTeslaPrice(observation, now);
  const coupon = teslaCoupon(observation, now);
  const estimate = estimatedTotal(observation?.listedPrice, coupon);
  return <div className="teslaPriceBlock" data-nosnippet>
    {fresh && observation ? <><p className="teslaLivePrice"><span>Desde</span><strong>{money(observation.listedPrice!)}</strong></p><small>Precio de producto consultado en la API. Varía según variante; envío e impuestos pendientes de confirmar.</small><time dateTime={observation.checkedAt}>Consultado {new Date(observation.checkedAt).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} (Madrid)</time></> : <p className="teslaPriceUnavailable">Consulta el importe actual en la tienda. No mostramos una cifra sin una comprobación reciente.</p>}
    {coupon && <div className="teslaCoupon">
      <strong>Descuento de {money(coupon.amount)} en pedidos superiores a {money(coupon.minimum)}</strong>
      <CouponCopy code={coupon.code} compact />
      {estimate !== null && <p className="teslaEstimate">Si la cesta acepta el cupón: <b>{money(estimate)}</b> estimados antes de gastos.</p>}
      <small>Comprueba variante y total al pagar. Hasta el {String(coupon.end).slice(0,10).split('-').reverse().join('/')}, según horario y cupos de la tienda.</small>
    </div>}
  </div>;
}
