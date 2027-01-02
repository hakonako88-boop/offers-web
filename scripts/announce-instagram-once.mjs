import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const channel='@aldiachollos';
const profile='https://www.instagram.com/chollosaldia.esp/';
const hub='https://chollosaldia.com/instagram/';
export const message={
  chat_id:channel, parse_mode:'HTML',disable_notification:true,
  link_preview_options:{is_disabled:true},
  text:['📸 <b>¡Chollos al Día ya está en Instagram!</b>',
    '¿Qué prefieres: una cafetera nueva o unos auriculares? Ahora puedes deslizar las fotos, comparar precios y guardar la oferta que te interesa.',
    '🔎 <b>¿Dónde está el enlace de compra?</b>\nPulsa «Ver ofertas en la web» y toca la foto del producto. Si hay cupón, revisa las condiciones y el precio final en la tienda.',
    'Aquí seguimos con las alertas de siempre. En Instagram tienes los chollos agrupados por temas. ¿Nos sigues? 👇',
    '<a href="'+profile+'">@chollosaldia.esp</a> · <a href="'+hub+'">Ofertas por foto</a>',
    'Publicidad · La web incluye enlaces de afiliado.'].join('\n\n'),
  reply_markup:{inline_keyboard:[[{text:'📷 Seguir en Instagram',url:profile}],[{text:'🛍 Ver ofertas en la web',url:hub}]]}
};
if(process.argv.includes('--send-once')){
  const token=process.env.TELEGRAM_BOT_TOKEN;
  if(!token) throw Error('No hay conexión con el bot');
  const web=await fetch(hub,{signal:AbortSignal.timeout(14000)});
  const html=(await web.text()).split('</main>')[0];
  const products=JSON.parse(readFileSync('data/instagram-publications.json')).published;
  assert.ok(web.ok && html.includes(profile) && products.some(p=>html.includes('/oferta/'+p.offerId+'/')));
  const feed=await fetch('https://t.me/s/'+channel.slice(1),{signal:AbortSignal.timeout(14000)});
  const page=await feed.text();
  assert.ok(feed.ok && page.includes('data-post="'+channel.slice(1)+'/') && !page.includes(profile.replace('https://www.','')));
  const response=await fetch('https://api.telegram.org/bot'+token+'/sendMessage',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(message),
    signal:AbortSignal.timeout(20000),redirect:'error'
  }).catch(()=>null);
  const out=await response?.json().catch(()=>null);
  if(!out?.ok || out.result.chat.username!==channel.slice(1) || !out.result.message_id)throw Error('Sin confirmación del canal. Revisar antes de repetir.');
  console.log('Anuncio confirmado: https://t.me/aldiachollos/'+out.result.message_id);
}
