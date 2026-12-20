import {brickOnly} from './brick-route.mjs';
import {discoverSet} from './brick-discovery.mjs';
import {directBrick} from './brick-direct.mjs';
import {guide} from './channel-guide.mjs';
import {notice,isolated,sendSafely} from './rocky-distribution.mjs';
import {readRadar} from './private-radar.mjs';
import {publicationWindow} from './publication-policy.mjs';
import {deliverBrick} from './brick-delivery.mjs';
import {brick,brickCaption} from './chollosbrick.mjs';
import fs from 'node:fs';
import {offerReplyMarkup} from './offer-presentation.mjs';
const targets={hogar:-1005786846040,tech:-1005998079160};
if(process.env.CHOLLOSBRICK_ENABLED==='true')targets.brick=-1005984399695;
const file='data/topic-channel-state.json',state=JSON.parse(fs.readFileSync(file));
const queue=targets.brick && process.env.BRICK_NAMES!=='false'
 ? JSON.parse(fs.readFileSync('data/telegram-source-queue.json')).items : [];
const all=JSON.parse(fs.readFileSync('data/offers.json'));
const offers=all.filter(o=>o.message_id>state.start&&o.date>Date.now()/1000-86400&&o.date<=Date.now()/1000&&!o.expired&&o.source!=='removed'&&o.url&&o.price);
const save=()=>fs.writeFileSync(file,JSON.stringify(state,null,2)+'\n');
async function call(method,args){
 return sendSafely(()=>request(method,args));
}
async function request(method,args){
 const payload=args instanceof FormData?{body:args}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(args)};
 const r=await fetch('https://api.telegram.org/bot'+process.env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',signal:AbortSignal.timeout(25000),...payload});
 const x=await r.json();
 if(!x.ok)throw Object.assign(Error(method+': '+x.description),{retryAfter:x.error_code===429?x.parameters?.retry_after:null,rejected:x.ok===false&&x.error_code>=400&&x.error_code<500});
 return x.result;
}
const problems=new Set();
const once=process.env.AMAZON_ONCE==='true';
const repairing=once||process.env.REPAIR_VISUAL==='true';
const canSend=!repairing&&publicationWindow().allowed;
const editOnly=targets.brick && (repairing||process.env.PIN_DIRECTORY==='true')?{brick:targets.brick}:{};
const failed=await isolated(canSend?targets:editOnly,async(topic,chat_id)=>{
 const me=await call('getMe',{});let member;
 member=await call('getChatMember',{chat_id,user_id:me.id});
 if(!member.can_post_messages)throw Error('Sin permiso');
 if(topic==='brick' && (await call('getChat',{chat_id})).username?.toLowerCase()!=='chollosbrick')throw Error('Destino distinto');
 if(once){
   if(process.env.BRICK_VISUAL==='false'||state.amazonSample)return;
   const post=await discoverSet({...state,catalogSearch:null},all);
   if(post?.card.store!=='Amazon')throw Error('Sin candidato Amazon');
   const {visualPayload}=await import('./brick-visual.mjs');
   const payload=await visualPayload(post);
   (state.uncertain??={})[post.key]=true;
   state.amazonSample={key:post.key,status:'pending'};save();
   const result=await call('sendPhoto',payload);
   if(!result?.message_id)throw Error('Sin confirmación');
   state.sent[post.key]=result.message_id;
   delete state.uncertain[post.key];
   state.amazonSample={key:post.key,status:'sent',message:result.message_id};save();return;
 }
 if(repairing){
   if(process.env.BRICK_VISUAL==='false')throw Error('Diseño desactivado');
   const {repairVisual}=await import('./brick-repair.mjs');
   return repairVisual(state,call,save);
 }
 for(const o of [...offers].sort((a,b)=>a.message_id-b.message_id)){
 if(o.telegramChannel==='ChollosBrick'||(topic!=='brick'&&brickOnly(o)))continue;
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
 if(topic==='brick' && !caption && /\bmoc\b/i.test(t) && !/bloques de construcci[oó]n|building blocks?/i.test(t))continue;
 const reply_markup=offerReplyMarkup({...o,id:o.chollometroId||o.source_product_id||o.message_id},'',false);
 if(state.sent[key]){
   const repairs={'1005013806241303':13,'1005013742962839':14,'1005013722019284':15,'1005013822839082':16,'3256813582179570':17,'1005013769218713':18};
   if(caption && repairs[o.source_product_id]===state.sent[key] && state.cleanCaption?.[key]!==2){
     try{
       await call('editMessageCaption',{chat_id,message_id:state.sent[key],caption,reply_markup});
     }catch(error){
       if(!error.message.includes('message is not modified')){console.warn('No se pudo editar '+key);continue}
     }
     (state.cleanCaption??={})[key]=2;
     fs.writeFileSync(file,JSON.stringify(state,null,2)+'\n');
   }
   continue;
 }
 if(!canSend)continue;
 const params={chat_id,from_chat_id:'@aldiachollos',message_id:o.message_id,disable_notification:true,reply_markup,...(caption?{caption}:{})};
 if(state.uncertain?.[key])continue;
 let res;
   try{
     res=topic==='brick'?await deliverBrick(o,queue,call,params,process.env.BRICK_CARD_B==='true',state.sent[key]):await call('copyMessage',params);
     if(!res?.message_id)throw Error('Sin confirmación');
   }catch(error){
     if(!error.rejected)(state.uncertain??={})[key]=o.message_id;
     save();
     console.warn(topic+': revisar envío '+o.message_id);
     problems.add(topic);
     continue;
   }
 state.sent[key]=res.message_id;save();
 }
 if(topic==='brick'&&canSend&&(process.env.BRICK_DIRECT==='true'||process.env.BRICK_DISCOVERY==='true')){
   const config={appKey:process.env.ALIEXPRESS_APP_KEY,appSecret:process.env.ALIEXPRESS_APP_SECRET,trackingId:process.env.ALIEXPRESS_TRACKING_ID};
   let post=null;
   if(process.env.BRICK_DIRECT==='true'){
     if(!config.appKey||!config.appSecret||config.trackingId!=='chollosaldia88id')problems.add(topic);
     else post=await directBrick(queue,state,config);
   }
   if(!post&&process.env.BRICK_DISCOVERY==='true'){
     post=await discoverSet(state,all);
     if(state.catalogSearch?.status==='unavailable')problems.add('catálogo '+state.catalogSearch.store);
   }
   if(post){
     try{
       let payload={chat_id,...post.params};
       if(process.env.BRICK_VISUAL!=='false'){
         try{
           const {visualPayload}=await import('./brick-visual.mjs');
           payload=await visualPayload(post);
         }catch{
           post.check.status='image-review';save();problems.add('imagen Brick');return;
         }
       }
       const result=await call('sendPhoto',payload);
       if(!result?.message_id)throw Error('Sin confirmación');
       state.sent[post.key]=result.message_id;
       post.check.status='sent';
     }catch(error){
       if(!error.rejected)(state.uncertain??={})[post.key]=true;
       post.check.status=error.rejected?'rejected':'uncertain';
       problems.add(topic);
     }
   }
   save();
 }
});
if(!repairing&&process.env.PIN_DIRECTORY==='true')await guide(call,state,save);
for(const name of failed)problems.add(name);
if(problems.size)console.warn('Incidencias en: '+[...problems].join(', '));
const chat_id=process.env.TELEGRAM_ALLOWED_CHAT_ID?.trim();
if(!repairing&&process.env.ROCKY_SUPERVISOR!=='false' && /^[1-9]\d+$/.test(chat_id||'')){
 const monitor=state.monitor??={};
 const report=notice(all,monitor);
 const issues=[...problems].sort().join(', ');
 if(!issues && monitor.issues){delete monitor.issues;save()}
 if(report || (issues && monitor.issues!==issues)){
   const chat=await call('getChat',{chat_id});
   if(chat.type!=='private'||String(chat.id)!==chat_id)throw Error('Se requiere destino privado');
   const text=[
     report?.type==='daily' && readRadar(process.cwd()),
     report?.type==='alert' && '📡 Rocky: hace más de una hora que no se registra una oferta nueva en el canal principal. Puede deberse a los cupos o a falta de ofertas verificadas.',
     issues && '⚠️ Revisar reparto: '+issues,
     'Envíos sin confirmar: '+Object.keys(state.uncertain||{}).length
   ].filter(Boolean).join('\n\n');
   if(report)monitor[report.type]=report.key;
   monitor.issues=issues;
   save();
   await call('sendMessage',{chat_id,text,disable_notification:true});
 }
}
