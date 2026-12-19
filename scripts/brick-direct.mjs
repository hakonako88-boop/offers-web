import {cataloguePrices,aliexpressProductId,generateAliExpressAffiliateLink} from './aliexpress-link-resolver.mjs';
import {brickCaption} from './chollosbrick.mjs';
import {isSourceItemReady} from './source-retry-policy.mjs';

const short=/^https:\/\/s\.click\.aliexpress\.com\/e\/_[\w-]+$/;
async function lookup(row,config){
 let url=new URL(row.merchantUrl);
 for(let i=0;i<5;i++){
   if(url.protocol!=='https:'||!/(^|\.)aliexpress\.com$/.test(url.hostname)||url.port||url.username||url.password)return;
   const id=aliexpressProductId(url.href);
   if(id && /\/item\/\d+\.html$/.test(url.pathname)){
     const products=await cataloguePrices([id],config,fetch,true);
     const p=products.find(x=>String(x.product_id)===id);
     if(p&&!p.promotion_link)p.promotion_link=await generateAliExpressAffiliateLink('https://www.aliexpress.com/item/'+id+'.html',config);
     return p;
   }
   const r=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(6000)});
   await r.body?.cancel();
   if(r.status<300||r.status>=400||!r.headers.get('location'))return;
   url=new URL(r.headers.get('location'),url);
 }
}

export async function directBrick(queue,state,config,resolve=lookup){
 if(config.trackingId!=='chollosaldia88id')return null;
 const now=Date.now(), checks=state.brickChecks??={};
 const rows=queue.filter(r=>r.source==='telegram-brickclones'&&r.store==='AliExpress'&&isSourceItemReady(r)
   &&short.test(r.merchantUrl)&&Date.parse(r.publishedAt)<=now&&Date.parse(r.publishedAt)>now-86400000
   &&now-(checks[r.id]?.time||0)>=3600000);
 rows.sort((a,b)=>(checks[a.id]?.time||0)-(checks[b.id]?.time||0)||Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
 for(const id of Object.keys(checks))if(now-checks[id].time>86400000)delete checks[id];
 for(const row of rows.slice(0,2)){
   const check=checks[row.id]={time:now,status:'review'};
   const price=Number(row.text?.match(/Ahora:\s*(\d+(?:[.,]\d{1,2})?)\s*€/i)?.[1]?.replace(',','.'));
   if(!(price>=5)||/cup[oó]n|paypal|monedas|nuevos usuarios/i.test(row.text))continue;
   let p;
   try{p=await resolve(row,config)}catch{check.status='api-error';break}
   if(!p){check.status='no-detail';continue}
   const key='brick:'+p.product_id;
   if(state.sent?.[key]||state.uncertain?.[key]){check.status='duplicate';continue}
   if(!/^\d{10,20}$/.test(String(p.product_id))||p.target_sale_price_currency!=='EUR'||Number(p.target_sale_price)!==price||
     !short.test(p.promotion_link)||p.promotion_link===row.merchantUrl||!/^https:\/\/[\w.-]+\.alicdn\.com\//.test(p.product_main_image_url)||
     !p.product_title||/\blego\b/i.test(p.product_title))continue;
   const offer={source:row.source,source_url:row.sourceUrl,store:row.store,brickAffiliate:true,title:p.product_title,price:price.toFixed(2).replace('.',',')+' €'};
   const caption=brickCaption(offer,queue);
   if(!caption)continue;
   const words=caption.split('\n')[0].toLowerCase().match(/[\p{L}\d]{4,}/gu)||[];
   if(!words.some(word=>p.product_title.toLowerCase().includes(word))){check.status='name-review';continue}
   check.status='ready';
   return {key,check,params:{photo:p.product_main_image_url,caption,disable_notification:true,
     reply_markup:{inline_keyboard:[[{text:'🛒 Ver en AliExpress',url:p.promotion_link}]]}}};
 }
 return null;
}
