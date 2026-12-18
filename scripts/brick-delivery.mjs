export async function deliverBrick(offer,items,send,params,enabled,alreadySent){
  if(alreadySent)return null;
  let photo;
  if(enabled && params.caption && params.chat_id===-1005984399695){
    try{
      const {renderBrickCard}=await import('./brick-card.mjs');
      photo=await renderBrickCard(offer,items);
    }catch{console.warn('ChollosBrick: imagen no disponible; se conserva la publicación original')}
  }
  if(!photo)return send('copyMessage',params);
  const form=new FormData();
  form.set('chat_id',String(params.chat_id));
  form.set('caption',params.caption);
  form.set('disable_notification','true');
  form.set('reply_markup',JSON.stringify(params.reply_markup));
  form.set('photo',new Blob([photo],{type:'image/jpeg'}),'chollosbrick.jpg');
  // Never fall back to a second send after dispatch.
  return send('sendPhoto',form);
}
