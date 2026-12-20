import {weekly} from './tesla-week.mjs';
import {readFileSync} from 'node:fs';
import sharp from 'sharp';
const response=await fetch('https://chollosaldia.com/tesla/');
if(!response.ok)throw Error('Web no disponible');
const caption=weekly(JSON.parse(readFileSync('data/tesla-price-observations.json')),await response.text());
if(!caption){console.log('Sin novedades verificadas');process.exit(0)}
if(caption.length>1024)throw Error('Revisar texto');
const body=new FormData();
body.set('chat_id','@aldiachollos');
body.set('photo',new Blob([await sharp('public/images/tesla/model-y.webp').jpeg().toBuffer()],{type:'image/jpeg'}),'tesla.jpg');
body.set('caption',caption);
body.set('parse_mode','HTML');
if(process.env.PUBLISH==='true'){
 const r=await fetch('https://api.telegram.org/bot'+process.env.TELEGRAM_BOT_TOKEN+'/sendPhoto',{method:'POST',body}).then(r=>r.json()).catch(()=>null);
 if(!r?.ok)throw Error('Verificar Telegram');
 console.log(r.result.message_id);
}else console.log(caption);
