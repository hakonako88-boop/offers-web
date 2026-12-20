import {freshTeslaPrice,teslaCoupon} from './tesla-pricing.mjs';
import {lowRiskTeslaAccessory,teslaEditorialCategory} from './tesla-discovery.mjs';
export function weekly(data,html,now=Date.now()){
 const picks=new Map(),day=86400000;
 for(const row of [...data.items,...(data.discoveries||[])]){
   const id=row.productId,url=row.originalUrl||row.generatedAffiliateUrl;
   if(row.store!=='AliExpress'||!freshTeslaPrice(row,now)||!lowRiskTeslaAccessory(row.name)||!/^\d{10,20}$/.test(id)||
     !/^https:\/\/s\.click\.aliexpress\.com\/e\/_[\w-]+$/.test(url)||!html.includes(url)||!html.includes('id="tesla-'+id+'"'))continue;
   const points=(data.priceHistory?.[id]||[]).filter(p=>p.basis===row.priceBasis&&p.currency==='EUR'&&p.price>0&&Date.parse(p.checkedAt)>=now-7*day&&Date.parse(p.checkedAt)<Date.parse(row.checkedAt));
   const drop=points.length&&row.listedPrice<=Math.min(...points.map(p=>p.price))*.95;
   const coupon=teslaCoupon(row,now);
   const recent=coupon&&Date.parse(row.coupon.code_availabletime_start.replace(' ','T')+'Z')>now-7*day&&html.includes(coupon.code);
   if(!drop&&!recent)continue;
   const category=teslaEditorialCategory(row.name);
   if(picks.has(category))continue;
   const money=n=>n.toFixed(2).replace('.',',')+' €';
   picks.set(category,'🔹 <a href="https://chollosaldia.com/tesla/#tesla-'+id+'">'+category+'</a> · desde '+money(row.listedPrice)+
     (recent?'\n✂️ <code>'+coupon.code+'</code> · '+money(coupon.amount)+' de descuento en pedidos superiores a '+money(coupon.minimum):'\nPrecio anunciado inferior al de las consultas anteriores de esta semana.'));
   if(picks.size===3)break;
 }
 return picks.size?['🚗 <b>Accesorios Tesla | Novedades de la semana</b>',...picks.values(),'AliExpress · Precios de ficha, no de una variante concreta. Comprueba generación, envío y total en la cesta. #Publi'].join('\n\n'):null;
}
