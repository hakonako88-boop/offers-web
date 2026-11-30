import fs from 'node:fs';
import {offerReplyMarkup} from './offer-presentation.mjs';
const f='data/topic-channel-state.json',state=JSON.parse(fs.readFileSync(f)),offers=JSON.parse(fs.readFileSync('data/offers.json'));
if(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date())!=='2026-11-30')throw Error('Campaña finalizada');
async function api(method,body){const form=body instanceof FormData;const r=await fetch('https://api.telegram.org/bot'+process.env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:form?{}:{'content-type':'application/json'},body:form?body:JSON.stringify(body)});const j=await r.json();if(!j.ok)throw Error(method+': '+j.description);return j.result}
const save=()=>fs.writeFileSync(f,JSON.stringify(state,null,2)+'\n');
const links=[];
for(const [topic,id,ids] of [['hogar',-1005786846040,[8823,8824,8825]],['tech',-1005998079160,[8820,8822,8830]]]){
 for(const mid of ids){
 const o=offers.find(o=>o.message_id===mid);if(!o?.price||!o.url||o.expired||o.source==='removed')continue;
 const key=topic+':'+(o.source_product_id||o.chollometroId||o.url);if(state.sent[key])continue;
 const m=await api('copyMessage',{chat_id:id,from_chat_id:'@aldiachollos',message_id:mid,disable_notification:true,reply_markup:offerReplyMarkup({...o,id:o.chollometroId||o.source_product_id||mid},'',false)});state.sent[key]=m.message_id;save();console.log(topic,mid,'->',m.message_id);
 }
 if(!Object.keys(state.sent).some(k=>k.startsWith(topic+':')))throw Error('Canal vacío: '+topic);
}
if(state.launchAnnouncement)process.exit(0);
for(const id of [-1005786846040,-1005998079160]){
 const c=await api('getChat',{chat_id:id});const link=c.username?'https://t.me/'+c.username:c.invite_link||(await api('createChatInviteLink',{chat_id:id,name:'Lanzamiento Chollos al Día'})).invite_link;if(!link?.startsWith('https://t.me/'))throw Error('Sin enlace válido'); links.push(link);
}
const form=new FormData();form.set('chat_id','@aldiachollos');form.set('photo',new Blob([fs.readFileSync('public/images/canales-tematicos-lanzamiento.jpg')],{type:'image/jpeg'}),'canales.jpg');form.set('parse_mode','HTML');
form.set('caption','<b>¿Vienes por las cafeteras o por los móviles?</b> 👀\n\nEstrenamos dos canales para que elijas qué ofertas quieres recibir. Ya tienes una primera selección en cada uno:\n\n🏠 <b>Hogar y Cocina</b>\nElectrodomésticos, cocina y limpieza. Hoy arrancamos con una cafetera KRUPS, una freidora Russell Hobbs y un frigorífico Haier.\n\n📱 <b>Móviles y Tecnología</b>\nMóviles, audio, relojes y electrónica. Para empezar: auriculares Bluetooth, Echo Dot y realme Watch 5.\n\n¿Prefieres verlo todo? Quédate aquí: <b>@aldiachollos sigue publicando todas las ofertas.</b> Los canales temáticos son opcionales. 👇');
form.set('reply_markup',JSON.stringify({inline_keyboard:[[{text:'🏠 Entrar en Hogar y Cocina',url:links[0]}],[{text:'📱 Entrar en Móviles y Tecnología',url:links[1]}]]}));
const m=await api('sendPhoto',form);state.launchAnnouncement=m.message_id;save();console.log('Anuncio:',m.message_id);
