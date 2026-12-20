import {normalizeAmazonItem} from './amazon-offers.mjs';
import {normalizeAliExpressProduct} from './aliexpress-offers.mjs';
import {searchBrickProducts,generateAliExpressAffiliateLink} from './aliexpress-link-resolver.mjs';
import {brick} from './chollosbrick.mjs';

const terms=['LEGO Technic','Mould King building blocks','LEGO City','Cada bricks bloques de construcción','LEGO Creator','building blocks architecture','LEGO Star Wars','Mould King coches'];
async function catalogue(store,keywords){
 const env=process.env;
 if(store==='Amazon'){
   const config={credentialId:env.AMAZON_CREATOR_CREDENTIAL_ID,credentialSecret:env.AMAZON_CREATOR_SECRET,version:env.AMAZON_CREATOR_VERSION,partnerTag:env.AMAZON_PARTNER_TAG};
   if(!config.credentialId||!config.credentialSecret||config.partnerTag!=='chollos00a-21')throw Error('config');
   const {getAmazonAccessToken,searchAmazon}=await import('./amazon-catalog.mjs');
   const items=await searchAmazon(await getAmazonAccessToken(config),config,{keywords});
   return items.map(item=>{
     const listings=(item.offersV2?.listings||[]).filter(l=>l.availability?.type==='IN_STOCK'&&l.price?.money?.currency==='EUR'&&l.price?.savingBasis?.money?.currency==='EUR');
     return normalizeAmazonItem({...item,offersV2:{listings}},'Construcción');
   }).filter(Boolean);
 }
 const config={appKey:env.ALIEXPRESS_APP_KEY,appSecret:env.ALIEXPRESS_APP_SECRET,trackingId:env.ALIEXPRESS_TRACKING_ID};
 if(!config.appKey||!config.appSecret||config.trackingId!=='chollosaldia88id')throw Error('config');
 const items=await searchBrickProducts(keywords,config);
 const results=[];
 for(const p of items){
   if(p.target_sale_price_currency!=='EUR'||p.target_original_price_currency!=='EUR'||!/^\d{10,20}$/.test(String(p.product_id)))continue;
   const o=normalizeAliExpressProduct(p,'Construcción');
   if(!o||!brick(p.product_title,o.price)||/\blego\b/i.test(p.product_title))continue;
   o.url=String(o.url).replace(/^http:/,'https:');
   if(!/^https:\/\/s\.click\.aliexpress\.com\/e\/_[\w-]+$/.test(o.url)){
     if(results.length)continue;
     o.url=await generateAliExpressAffiliateLink('https://www.aliexpress.com/item/'+o.id+'.html',config);
     if(!o.url)break;
   }
   results.push(o);
 }
 return results;
}

export async function discoverSet(state,offers,search=catalogue,now=Date.now()){
 const prev=state.catalogSearch;
 if(prev&&now-prev.time<3600000)return null;
 const index=((prev?.index??-1)+1)%terms.length;
 const store=index%2?'AliExpress':'Amazon';
 const check=state.catalogSearch={index,time:now,store,status:'empty'};
 let items;
 try{items=await search(store,terms[index])}catch{check.status='unavailable';return null}
 check.results=items.length;
 const choices=[];
 for(const o of items){
   const amazon=store==='Amazon';
   const id=amazon?'amazon-'+o.asin:String(o.id);
   const key='brick:'+id;
   if(state.sent?.[key]||state.uncertain?.[key]||offers.some(x=>String(x.source_product_id)===id))continue;
   const price=amazon?o.priceAmount:o.price;
   const before=amazon?o.basisAmount:o.previousPrice;
   const discount=Math.round(100*(before-price)/before);
   if(!Number.isFinite(price)||!Number.isFinite(before)||!Number.isFinite(discount)||price<5||before<=price||discount<20||discount>=100||!o.image||!URL.canParse(o.url))continue;
   const link=new URL(o.url);
   if(amazon){
     if(!/^LEGO\b/i.test(o.title)||!/\b\d{4,7}\b/.test(o.title)||!/^https:\/\/[\w.-]+\.media-amazon\.com\//i.test(o.image)||
       !/^[A-Z0-9]{10}$/.test(o.asin)||link.protocol!=='https:'||!['amazon.es','www.amazon.es'].includes(link.hostname)||
       !link.pathname.split('/').includes(o.asin)||link.searchParams.get('tag')!=='chollos00a-21'||!Number.isFinite(o.discount)||Math.abs(discount-o.discount)>1)continue;
   }else if(!/^\d{10,20}$/.test(id)||/\blego\b/i.test(o.title)||!/^https:\/\/s\.click\.aliexpress\.com\/e\/_[\w-]+$/.test(o.url)||
       !/^https:\/\/[\w.-]+\.(alicdn|aliexpress-media)\.com\//i.test(o.image))continue;
   const info=brick(o.title,price);
   if(!info||(!amazon&&!info.pieces)||/https?:|@|manual de montaje|solo caja|sin bloques/i.test(o.title))continue;
   const euro=n=>n.toFixed(2).replace('.',',')+' €';
   const caption=['🧱 '+o.title,info.unit&&'🧩 '+info.unit+' / 100 piezas',
     '💶 '+euro(price)+' · −'+discount+' % sobre '+euro(before)+' de referencia',
     o.isPrime&&'Consulta las condiciones Prime.',
     store+' · @ChollosBrick #Publi',
     amazon&&'Precio Amazon comprobado el '+new Date(now).toLocaleString('es-ES',{timeZone:'Europe/Madrid'})+'. Puede cambiar; se aplica el mostrado en Amazon al comprar.'].filter(Boolean).join('\n\n');
   const short=o.title.split(/[,|]| - /)[0].trim();
   const ref=o.title.match(/\b\d{4,7}\b/)?.[0];
   const name=amazon&&short.length>=20?short+(ref&&!short.includes(ref)?' · '+ref:''):o.title;
   const card={name,pieces:info.pieces,price:euro(price),store,saving:'−'+discount+' % sobre '+euro(before)+' de referencia',
     note:amazon?[o.isPrime?'Consulta las condiciones Prime.':'',caption.split('\n\n').at(-1)].filter(Boolean).join('\n'):''};
   if(caption.length<=1024)choices.push({key,check,card,discount,params:{photo:o.image,caption,disable_notification:true,reply_markup:{inline_keyboard:[[{text:'🛒 Ver en '+store,url:o.url}]]}}});
 }
 return choices.sort((a,b)=>b.discount-a.discount)[0]||null;
}
