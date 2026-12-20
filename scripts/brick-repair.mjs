import {cataloguePrices,generateAliExpressAffiliateLink} from './aliexpress-link-resolver.mjs';
import {visualPayload} from './brick-visual.mjs';
const rows=[
 ['1005013833930582',20,'Nave espacial de escritorio',830,2979],
 ['1005013769158736',21,'Robot Mech Squad Leader',2503,4799],
 ['1005013711167714',22,'Castillo de los Caballeros del León',4514,10469]
];
async function lookup(id){
 const config={appKey:process.env.ALIEXPRESS_APP_KEY,appSecret:process.env.ALIEXPRESS_APP_SECRET,trackingId:process.env.ALIEXPRESS_TRACKING_ID};
 if(config.trackingId!=='chollosaldia88id'||!config.appKey||!config.appSecret)throw Error('Configuración');
 const p=(await cataloguePrices([id],config,fetch,true)).find(x=>String(x.product_id)===id);
 if(!p)return {};
 const url=p.promotion_link||await generateAliExpressAffiliateLink('https://www.aliexpress.com/item/'+id+'.html',config);
 return {url:String(url).replace(/^(?:http:)?\/\//,'https://'),photo:String(p.product_main_image_url).replace(/^(?:http:)?\/\//,'https://'),
 cents:p.target_sale_price_currency==='EUR'?Math.round(Number(p.target_sale_price)*100):null};
}
export async function repairVisual(state,call,save,get=lookup,render=visualPayload){
 const log=state.visualRepairs??={};
 for(const [id,message,name,pieces,expected] of rows){
   if(state.sent['brick:'+id]!==message||log[id]==='edited')continue;
   log[id]='catalogue';
   try{
     const {url,photo,cents}=await get(id);
     if(cents!==expected){log[id]='price-review';continue}
     if(!/^https:\/\/s\.click\.aliexpress\.com\/e\/_[\w-]+$/.test(url)){log[id]='affiliate-review';continue}
     log[id]='image';
     const payload=await render({card:{name,pieces,store:'AliExpress',price:(cents/100).toFixed(2).replace('.',',')+' €'},
       params:{photo,reply_markup:{inline_keyboard:[[{text:'🛒 Ver en AliExpress',url}]]}}},message);
     log[id]='telegram';
     const result=await call('editMessageMedia',payload);
     if(result?.message_id===message)log[id]='edited';
   }catch{}finally{save()}
 }
 if(rows.some(([id])=>log[id]!=='edited'))throw Error('Revisar visualRepairs');
}
