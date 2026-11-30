import fs from 'node:fs';
import sharp from 'sharp';
import {selectDailyOffers} from './publish-daily-summary.mjs';
const host='https://chollosaldia.com';
const base='https://raw.githubusercontent.com/hakonako88-boop/offers-web/main/';
const offers=selectDailyOffers(await (await fetch(base+'data/offers.json')).json(),'2026-11-30');
const names={'amazon-B0B722CTNL':'Philips Sonicare DiamondClean 9000','1005012939999013':'realme Watch 5 GPS','amazon-B0FJM2CGKJ':'Philips Serie 7000 · 19 en 1'};
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const images=[]; let rows='';
for(const [i,o] of offers.entries()){
 const y=250+i*245, name=names[o.source_product_id];
 if(!name) throw Error('Revisar nombre de la nueva selección');
 const res=await fetch(o.image.startsWith('/')?base+'public'+o.image:new URL(o.image,host)); if(!res.ok)throw Error('Foto no disponible: '+o.source_product_id+' '+res.status);
 images.push({input:await sharp(Buffer.from(await res.arrayBuffer())).resize(185,185,{fit:'contain',background:'white'}).png().toBuffer(),left:64,top:y+17});
 rows+=`<rect x="38" y="${y}" width="1004" height="219" rx="24" fill="white"/><text x="280" y="${y+44}" font-size="23" fill="#32635b">${esc(o.store)}  /  0${i+1}</text><text x="280" y="${y+91}" font-weight="bold" font-size="35">${esc(name)}</text><text x="280" y="${y+171}" font-size="63" font-weight="bold" fill="#b93b0a">${esc(o.price)}</text>${o.coupon?`<text x="620" y="${y+163}" font-size="24">Cupón: ${esc(o.coupon)}</text>`:''}`;
}
if(offers.length!==3)throw Error('Se necesitan tres ofertas');
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1040"><rect width="1080" height="1040" fill="#083c38"/><g font-family="Arial,sans-serif" fill="#103832"><text x="45" y="52" font-size="28" fill="#ffab69" font-weight="bold">CHOLLOS AL DÍA   /   30 NOV</text><text x="38" y="151" font-size="100" fill="white" font-weight="bold">CYBER MONDAY</text><text x="45" y="211" font-size="38" fill="#ffcba6">Las mejores ofertas del momento</text>${rows}</g></svg>`;
const file='public/images/cyber-monday-2026-seleccion.jpg';
await sharp(Buffer.from(svg)).composite(images).jpeg({quality:92}).toFile(file);
if(process.argv.includes('--publish')){
 const state=JSON.parse(fs.readFileSync('data/daily-summary-state.json'));
 if(state.lastMessageId!==8831)throw Error('El mensaje no coincide');
 const caption='<b>CYBER MONDAY</b> ⚡\nLas mejores ofertas del momento\n\n'+offers.map(o=>`<b>${esc(names[o.source_product_id])}</b> · ${esc(o.price)}${o.coupon?'\n🎟 Cupón: <code>'+esc(o.coupon)+'</code>':''}\n<a href="${esc(o.url)}">Ver en ${esc(o.store)}</a>`).join('\n\n')+'\n\n@aldiachollos · #Publi';
 const f=new FormData();f.set('chat_id',process.env.TELEGRAM_CHANNEL_ID);f.set('message_id','8831');f.set('media',JSON.stringify({type:'photo',media:'attach://cover',caption,parse_mode:'HTML'}));f.set('cover',new Blob([fs.readFileSync(file)],{type:'image/jpeg'}),'cyber.jpg');
 const r=await fetch('https://api.telegram.org/bot'+process.env.TELEGRAM_BOT_TOKEN+'/editMessageMedia',{method:'POST',body:f});const result=await r.json();if(!result.ok&&!result.description?.includes('not modified'))throw Error(result.description);
 const posts=JSON.parse(fs.readFileSync('data/posts.json'));const post=posts.find(p=>p.id==='resumen-diario-2026-11-30');if(!post)throw Error('Falta el especial web');
 post.image='/images/cyber-monday-2026-seleccion.jpg';post.title='Cyber Monday: las mejores ofertas del momento';fs.writeFileSync('data/posts.json',JSON.stringify(posts,null,2)+'\n');
}
