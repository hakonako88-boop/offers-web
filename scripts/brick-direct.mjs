import {cataloguePrices,aliexpressProductId,generateAliExpressAffiliateLink} from './aliexpress-link-resolver.mjs';
import {brick,brickCaption} from './chollosbrick.mjs';
import {isSourceItemReady} from './source-retry-policy.mjs';

const short=/^https:\/\/s\.click\.aliexpress\.com\/e\/_[\w-]+$/;
const officialLink=value=>String(value||'').trim().replace(/^(?:http:)?\/\//i,'https://');
const validLink=(value,row)=>short.test(officialLink(value))&&officialLink(value)!==row.merchantUrl;
async function lookup(row,config){
 let url=new URL(row.merchantUrl);
 for(let i=0;i<5;i++){
   if(url.protocol!=='https:'||!/(^|\.)aliexpress\.com$/.test(url.hostname)||url.port||url.username||url.password)return;
   const id=aliexpressProductId(url.href);
   if(id && /\/item\/\d+\.html$/.test(url.pathname)){
     const products=await cataloguePrices([id],config,fetch,true);
     const p=products.find(x=>String(x.product_id)===id);
     if(p&&!validLink(p.promotion_link,row))p.promotion_link=await generateAliExpressAffiliateLink('https://www.aliexpress.com/item/'+id+'.html',config);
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
 const needsRetry=c=>c&&((!c.catalogV3&&(c.status==='name-review'||c.reasons?.includes('model')))||
   (c.status==='review'&&!c.mediaV2&&(!c.reasons||c.reasons.every(x=>['photo','affiliate'].includes(x)))));
 const rows=queue.filter(r=>r.source==='telegram-brickclones'&&r.store==='AliExpress'&&isSourceItemReady(r)
   &&short.test(r.merchantUrl)&&Date.parse(r.publishedAt)<=now&&Date.parse(r.publishedAt)>now-86400000
   &&(needsRetry(checks[r.id])||now-(checks[r.id]?.time||0)>=3600000));
 rows.sort((a,b)=>(checks[a.id]?.time||0)-(checks[b.id]?.time||0)||Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
 for(const id of Object.keys(checks))if(now-checks[id].time>86400000)delete checks[id];
 for(const row of rows.slice(0,2)){
   const check=checks[row.id]={time:now,status:'review',reasons:[],mediaV2:true,catalogV3:true};
   const price=Number(row.text?.match(/Ahora:\s*(\d+(?:[.,]\d{1,2})?)\s*€/i)?.[1]?.replace(',','.'));
   if(!(price>=5))check.reasons.push('source-price');
   if(/cup[oó]n|paypal|monedas|nuevos usuarios/i.test(row.text))check.reasons.push('conditional');
   if(check.reasons.length)continue;
   check.sourceCents=Math.round(price*100);
   let p;
   try{p=await resolve(row,config)}catch{check.status='api-error';break}
   if(!p){check.status='no-detail';continue}
   const key='brick:'+p.product_id;
   if(state.sent?.[key]||state.uncertain?.[key]){check.status='duplicate';continue}
   const url=officialLink(p.promotion_link);
   const photo=officialLink(p.product_main_image_url);
   if(!/^\d{10,20}$/.test(String(p.product_id)))check.reasons.push('identity');
   if(p.target_sale_price_currency!=='EUR')check.reasons.push('currency');
   else if(!/^\d+(?:\.\d{1,2})?$/.test(String(p.target_sale_price))||Number(p.target_sale_price)<=0)check.reasons.push('api-price');
   else{
     check.apiCents=Math.round(Number(p.target_sale_price)*100);
     if(check.apiCents!==check.sourceCents)check.reasons.push('price-mismatch');
   }
   if(!validLink(url,row))check.reasons.push('affiliate');
   if(!/^https:\/\/[\w.-]+\.(?:alicdn|aliexpress-media)\.com\//i.test(photo))check.reasons.push('photo');
   if(!p.product_title||/\blego\b/i.test(p.product_title))check.reasons.push('title');
   if(check.reasons.length)continue;
   const offer={source:row.source,source_url:row.sourceUrl,store:row.store,brickAffiliate:true,title:p.product_title,price:price.toFixed(2).replace('.',',')+' €'};
   check.catalogTitle=String(p.product_title).split(/https?:|@/i)[0].replace(/[^\p{L}\p{N} .,:()/-]/gu,' ').trim().slice(0,170)||'—';
   let caption=brickCaption(offer,queue);
   const info=brick(offer.title,offer.price);
   const normalize=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
     .replace(/project hail mary|proyecto salvacion/g,'hailmary')
     .replace(/mecha team leader|lider del equipo meca/g,'mechateam');
   const title=normalize(offer.title);
   const source=normalize(row.text.split(/#|🎈/u)[0]);
   // Describe only the actual catalogue set, never the source's licence or reference.
   const ship=source.includes('hailmary')&&title.includes('vehiculo espacial')&&title.includes('ladrillos de nave espacial');
   const robot=source.includes('mechateam')&&title.includes('robot mech squad leader')&&title.includes('bloques de construccion');
   const details=ship?brick('Bloques de construcción '+offer.title,offer.price):info;
   const catalogOnly=(ship||robot)&&details?.pieces&&
     (title.match(/\d+\s*(?:piezas|pcs|pzs)\b/g)||[]).length===1&&!/\b(?:manual|pdf|solo luces|caja vacia|sin piezas)\b/.test(title);
   if(catalogOnly){
     caption=['🧱 '+(ship?'Nave espacial de escritorio':'Robot Mech Squad Leader'),
       '🧩 '+details.pieces+' piezas · '+details.unit+' / 100 piezas',
       '💶 '+offer.price,'AliExpress · @ChollosBrick #Publi'].join('\n\n');
   }
   const terms=source.match(/\p{L}{4,}/gu)||[];
   const matched=terms.some(w=>!['bloques','construccion','modelo','piezas','juego','para','building','blocks'].includes(w)&&title.split(/[^\p{L}\d]+/u).includes(w));
   const reference=source.match(/[-–]\s*(\d{4,7})\s*$/)?.[1];
   const exactReference=reference&&title.split(/\D+/).includes(reference);
   if(/\bsets? de construccion\b/.test(title)&&!exactReference)caption=null;
   if(!caption&&info&&exactReference&&matched&&/\boficial\b/.test(source)&&
      !/\b(oficial|original|replica|clon|imitacion)\b/.test(title)&&offer.title.length<=150&&!/https?:|@|[<>]/i.test(offer.title)){
     caption=['🧱 '+offer.title,'💶 '+offer.price,'AliExpress · @ChollosBrick #Publi'].join('\n\n');
   }
   if(!caption&&info?.pieces&&matched&&offer.title.length<=160&&!/https?:|@|[<>]/i.test(offer.title)){
     caption=['🧱 '+offer.title,'💶 '+offer.price+' · '+info.unit+' / 100 piezas','AliExpress · @ChollosBrick #Publi'].join('\n\n');
   }
   if(!caption){check.reasons.push('model');continue}
   if(!catalogOnly&&!matched){check.status='name-review';continue}
   check.status='ready';
   const name=caption.split('\n')[0].replace(/^🧱\s*/u,'').split(' · ')[0];
   return {key,check,card:{name,pieces:details?.pieces,price:offer.price,store:'AliExpress'},params:{photo,caption,disable_notification:true,
     reply_markup:{inline_keyboard:[[{text:'🛒 Ver en AliExpress',url}]]}}};
 }
 return null;
}
