import {deliverBrick} from './brick-delivery.mjs';
import {brick,brickCaption} from './chollosbrick.mjs';
import fs from 'node:fs';
import {offerReplyMarkup} from './offer-presentation.mjs';
const targets={hogar:-1005786846040,tech:-1005998079160};
if(process.env.CHOLLOSBRICK_ENABLED==='true')targets.brick=-1005984399695;
const file='data/topic-channel-state.json',state=JSON.parse(fs.readFileSync(file));
const queue=targets.brick && process.env.BRICK_NAMES!=='false'
 ? JSON.parse(fs.readFileSync('data/telegram-source-queue.json')).items : [];
const offers=JSON.parse(fs.readFileSync('data/offers.json')).filter(o=>o.message_id>state.start&&o.date>Date.now()/1000-86400&&!o.expired&&o.source!=='removed'&&o.url&&o.price);
async function call(method,args){
 const payload=args instanceof FormData?{body:args}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(args)};
 const r=await fetch('https://api.telegram.org/bot'+process.env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',...payload});
 const x=await r.json();
 if(!x.ok)throw Error(method+': '+x.description);
 return x.result;
}
for(const [topic,chat_id] of Object.entries(targets)){
 const me=await call('getMe',{});let member;
 try{member=await call('getChatMember',{chat_id,user_id:me.id})}catch{console.warn(topic+': pendiente de acceso');continue}
 if(!member.can_post_messages){console.warn(topic+': falta permiso para publicar');continue}
 if(topic==='brick' && (await call('getChat',{chat_id})).username?.toLowerCase()!=='chollosbrick')continue;
 for(const o of [...offers].sort((a,b)=>a.message_id-b.message_id)){
 const t=o.title?.toLowerCase()||'';
 const category=/\b(cafetera|freidora|lavavajillas|frigorífico|aspirador[a]?|detergente|lavadora|sartén|horno|batidora)\b/u.test(t)?'hogar':/\b(smartphone|smartwatch|portátil|tablet|televisor|auriculares|pixel|redmi|iphone|galaxy|router)\b/u.test(t)?'tech':'';
 if(topic==='brick'){
   if(!brick(t,o.price)||!o.image||!o.source_product_id||!Number.isSafeInteger(o.message_id))continue;
   const url=URL.canParse(o.url)?new URL(o.url):null;
   if(url?.protocol!=='https:')continue;
   const ali=o.store==='AliExpress'&&url.hostname==='s.click.aliexpress.com'&&/^\/e\/_[\w-]+$/.test(url.pathname)&&!/\blego\b/.test(t);
   const amazon=o.store==='Amazon'&&['amazon.es','www.amazon.es'].includes(url.hostname)&&url.searchParams.get('tag')==='chollos00a-21';
   if(!(ali && o.brickAffiliate===true)&&!amazon)continue;
 }else if(category!==topic)continue;
 const key=topic+':'+(o.source_product_id||o.chollometroId||o.url);
 const caption=topic==='brick'?brickCaption(o,queue):null;
 const reply_markup=offerReplyMarkup({...o,id:o.chollometroId||o.source_product_id||o.message_id},'',false);
 if(state.sent[key]){
   const repairs={'1005013806241303':13,'1005013742962839':14,'1005013722019284':15};
   if(caption && repairs[o.source_product_id]===state.sent[key] && !state.named?.[key]){
     try{
       await call('editMessageCaption',{chat_id,message_id:state.sent[key],caption,reply_markup});
     }catch(error){
       if(!error.message.includes('message is not modified')){console.warn('No se pudo editar '+key);continue}
     }
     (state.named??={})[key]=true;
     fs.writeFileSync(file,JSON.stringify(state,null,2)+'\n');
   }
   continue;
 }
 const params={chat_id,from_chat_id:'@aldiachollos',message_id:o.message_id,disable_notification:true,reply_markup,...(caption?{caption}:{})};
 if(state.uncertain?.[key])continue;
 let res;
 if(topic==='brick'){
   try{
     res=await deliverBrick(o,queue,call,params,process.env.BRICK_CARD_B==='true',state.sent[key]);
     if(!res?.message_id)throw Error('Sin confirmación');
   }catch{
     (state.uncertain??={})[key]=o.message_id;
     fs.writeFileSync(file,JSON.stringify(state,null,2)+'\n');
     console.warn('ChollosBrick: revisar envío antes de repetir '+o.message_id);
     continue;
   }
 }else res=await call('copyMessage',params);
 state.sent[key]=res.message_id;fs.writeFileSync(file,JSON.stringify(state,null,2)+'\n');
 }
}
