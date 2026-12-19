export async function guide(api,state,save){
 const chat_id='@aldiachollos';
 if(state.directory?.pinned)return;
 if(!state.directory){
  const links=[];
  for(const id of [-1005786846040,-1005998079160,-1005984399695]){
   const chat=await api('getChat',{chat_id:id});
   const url=chat.username?'https://t.me/'+chat.username:chat.invite_link;
   if(chat.id!==id||chat.type!=='channel'||!url?.startsWith('https://t.me/'))throw Error('Revisar canal '+id);
   links.push(url);
  }
  const text=[
   '📌 <b>Chollos al Día · Elige qué quieres recibir</b>',
   '🔥 <b>@aldiachollos</b>\nAquí seguimos reuniendo las ofertas de todas las categorías. Si prefieres recibir solo las de tu tema favorito, elige abajo.',
   '🏠 <b>Hogar y Cocina</b>\nDesde cafeteras y freidoras hasta robots aspiradores y productos de limpieza.',
   '📱 <b>Móviles y Tecnología</b>\nMóviles, auriculares, relojes y electrónica.',
   '🧱 <b>ChollosBrick</b>\nBloques de construcción para coleccionar, montar o regalar. Cuando conocemos las piezas, calculamos cuánto cuestan 100 para comparar sets.',
   '💡 <b>Un truco:</b> silencia el canal general y activa las notificaciones solo en el que más te interese.'
  ].join('\n\n');
  const labels=['🏠 Hogar y Cocina','📱 Móviles y Tecnología','🧱 ChollosBrick','🌐 Ver ofertas en la web'];
  links.push('https://chollosaldia.com/');
  const m=await api('sendMessage',{chat_id,text,parse_mode:'HTML',disable_notification:true,reply_markup:{inline_keyboard:labels.map((text,i)=>[{text,url:links[i]}])}});
  state.directory={id:m.message_id};save();
 }
 await api('pinChatMessage',{chat_id,message_id:state.directory.id,disable_notification:true});
 state.directory.pinned=true;save();
}
