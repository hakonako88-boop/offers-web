import {renderBrickCard} from './brick-card.mjs';
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function describe(name,n){
 if(/castillo/i.test(name)&&n===4514)return '🏰 Torres con banderas, murallas y una entrada custodiada por caballeros. Con más de 4.500 piezas, este castillo da para varias tardes de montaje.';
 if(/castillo/i.test(name))return 'Un proyecto de temática medieval para montar por etapas. Comprueba el ancho del castillo terminado si lo quieres exponer en una estantería.';
 if(/mech|robot/i.test(name))return 'Para quienes disfrutan montando robots: organiza por separado las piezas del torso, los brazos y las piernas antes de empezar.';
 if(/nave espacial/i.test(name))return 'Una idea para darle un toque de ciencia ficción a tu escritorio. Antes de hacerle hueco, comprueba las medidas de la nave montada.';
 if(/telescopio/i.test(name))return 'Un proyecto para aficionados a la astronomía que prefieren montar su propia maqueta para exponerla.';
 if(/coche|technic|vehículo/i.test(name))return 'Si coleccionas vehículos, compara la escala y el largo del modelo con los que ya tienes en la estantería.';
 if(n>=2000)return 'Un montaje para hacer por etapas. Si vas a compartirlo, comprueba si el manual permite repartir el trabajo en secciones.';
 if(n)return '¿Estás comparando varios sets? Mira el coste por 100 piezas junto al tamaño del modelo terminado.';
 return 'Antes de comprar, comprueba que la variante elegida incluye el set completo.';
}
export function story(c){
 const n=c.pieces,amount=Number(c.price.replace(/\s|€|\./g,'').replace(',','.'));
 const unit=n&&Number.isFinite(amount)?(amount*100/n).toFixed(2).replace('.',','):null;
 return ['🧱 <b>'+escape(c.name)+'</b>',describe(c.name,n),
   n&&'🧩 <b>'+n.toLocaleString('de-DE')+' piezas</b>'+(unit?' · '+unit+' € por cada 100':''),
   '💶 <b>'+escape(c.price)+'</b>'+(c.saving?'  ·  '+escape(c.saving):''),
   c.note&&escape(c.note),c.store+' · @ChollosBrick #Publi'].filter(Boolean).join('\n\n');
}
export async function brickForm(card,buffer,markup,messageId){
 const bytes=await renderBrickCard({price:card.price,title:card.name},[],card,buffer);
 if(!bytes)throw Error('No se pudo componer el diseño B');
 const form=new FormData();
 form.set('chat_id','-1005984399695');
 form.set('photo',new Blob([bytes],{type:'image/jpeg'}),'brick.jpg');
 form.set('reply_markup',JSON.stringify(markup));
 const caption=story(card);
 if(messageId){
   form.set('message_id',String(messageId));
   form.set('media',JSON.stringify({type:'photo',media:'attach://photo',caption,parse_mode:'HTML'}));
 }else{
   form.set('caption',caption);form.set('parse_mode','HTML');form.set('disable_notification','true');
 }
 return form;
}
export async function visualPayload(post,messageId){
 const url=new URL(post.params.photo);
 if(url.protocol!=='https:'||!/\.(alicdn\.com|aliexpress-media\.com|media-amazon\.com)$/.test(url.hostname))throw Error('Foto no verificada');
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!r.ok||!r.headers.get('content-type')?.startsWith('image/'))throw Error('Imagen no disponible');
 return brickForm(post.card,Buffer.from(await r.arrayBuffer()),post.params.reply_markup,messageId);
}
