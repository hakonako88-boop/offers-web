import fs from 'node:fs';
import {offerReplyMarkup} from './offer-presentation.mjs';
const targets={hogar:-1005786846040,tech:-1005998079160};
const file='data/topic-channel-state.json',state=JSON.parse(fs.readFileSync(file));
const offers=JSON.parse(fs.readFileSync('data/offers.json')).filter(o=>o.message_id>state.start&&o.date>Date.now()/1000-86400&&!o.expired&&o.source!=='removed'&&o.url&&o.price);
async function call(method,args){const r=await fetch('https://api.telegram.org/bot'+process.env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});const x=await r.json();if(!x.ok)throw Error(method+': '+x.description);return x.result}
for(const [topic,chat_id] of Object.entries(targets)){
 const me=await call('getMe',{});let member;
 try{member=await call('getChatMember',{chat_id,user_id:me.id})}catch{console.warn(topic+': pendiente de acceso');continue}
 if(!member.can_post_messages){console.warn(topic+': falta permiso para publicar');continue}
 for(const o of [...offers].sort((a,b)=>a.message_id-b.message_id)){
 const t=o.title?.toLowerCase()||'';
 const category=/\b(cafetera|freidora|lavavajillas|frigorífico|aspirador[a]?|detergente|lavadora|sartén|horno|batidora)\b/u.test(t)?'hogar':/\b(smartphone|smartwatch|portátil|tablet|televisor|auriculares|pixel|redmi|iphone|galaxy|router)\b/u.test(t)?'tech':'';
 if(category!==topic)continue;
 const key=topic+':'+(o.source_product_id||o.chollometroId||o.url);if(state.sent[key])continue;
 const res=await call('copyMessage',{chat_id,from_chat_id:'@aldiachollos',message_id:o.message_id,disable_notification:true,reply_markup:offerReplyMarkup({...o,id:o.chollometroId||o.source_product_id||o.message_id},'',false)});
 state.sent[key]=res.message_id;fs.writeFileSync(file,JSON.stringify(state,null,2)+'\n');
 }
}
