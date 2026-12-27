"use client";
import {useEffect,useState} from "react";
import CouponCopy from "./CouponCopy";
import { selectFeaturedCoupons } from "../../scripts/featured-coupons.mjs";
type Candidate = {id:string;title:string;coupon?:string;couponDiscount?:number;couponMinimumSpend?:number;couponExpiresAt?:string;verifiedDate?:string};
const euros=new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR"});
export default function AliCouponShelf({deals}:{deals:Candidate[]}) {
  const [now,setNow]=useState(0);
  useEffect(()=>{setNow(Date.now());const timer=setInterval(()=>setNow(Date.now()),30000);return ()=>clearInterval(timer)},[]);
  const eligible=deals.filter(d=>d.couponExpiresAt && /(?:Z|[+-]\d\d:\d\d)$/i.test(d.couponExpiresAt) && Date.parse(d.couponExpiresAt)>now && (d.couponDiscount??0)>0 && (d.couponMinimumSpend??-1)>=0);
  const coupons=now?selectFeaturedCoupons(eligible.map(d=>({...d,store:"AliExpress"})),now,2):[];
  if(!coupons.length)return null;
  return <section className="homeCoupons" aria-label="Cupones y descuentos de AliExpress"><h2>Cupones y descuentos de AliExpress</h2><div className="homeCouponGrid">{coupons.map(d=><article key={d.id}><h3>{euros.format(d.couponDiscount)} de descuento</h3><a href={'/oferta/'+encodeURIComponent(d.id)+'/'}>{d.title}</a><p>Compra mínima: {euros.format(d.couponMinimumSpend)}</p><CouponCopy code={d.displayCoupon} compact/><p>Hasta el {new Date(d.couponExpiresAt).toLocaleString("es-ES",{timeZone:"Europe/Madrid"})} (hora peninsular). Confirma que se aplica en la cesta.</p></article>)}</div></section>;
}
