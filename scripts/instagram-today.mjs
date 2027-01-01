import { publicOfferId, instagramImageUrl } from './instagram-publication.mjs';

const madrid = d => new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Madrid'}).format(d);
export async function publishAlbums({batch, offers, state, recent, config, graph, verifyPublicImage, verifyPublicDetail, save, report, now = new Date()}) {
  if (batch.date !== madrid(now) || batch.groups.length > 4) throw Error('Selección fuera de fecha o tamaño');
  const seen = new Set(state.published.map(p => p.offerId));
  const endpoint = config.userId + '/media';
  async function create(parameters) {
    const {id} = await graph(endpoint, {method:'POST',parameters});
    if (!id) throw Error('Meta no ha confirmado la preparación');
    return id;
  }
  async function ready(id) {
    for(let i=0;i<10;i++){
      const {status_code} = await graph(encodeURIComponent(id)+'?fields=status_code');
      if(status_code==='FINISHED') return;
      if(status_code!=='IN_PROGRESS') break;
      await new Promise(resolve=>setTimeout(resolve,3000));
    }
    throw Error('Meta no ha procesado el carrusel');
  }
  for(const {label,items} of batch.groups){
    const header = label + ' · ' + batch.date.split('-').reverse().join('/');
    if(recent.some(x=>x.caption?.includes(header))) continue;
    if(items.length>10) throw Error('Demasiadas fotos');
    const slides = [];
    for(const item of items){
      if(seen.has(item.id)||recent.some(x=>x.caption?.includes('/oferta/'+item.id+'/'))) continue;
      const o=offers.find(x=>publicOfferId(x)===item.id);
      if(!o || o.price!==item.price || o.store!==item.store || (o.coupon||'')!==(item.coupon||'')
        || o.expired || o.hidden || o.removed || /expired|deleted|rejected|inactive|sold_out/i.test(o.status)
        || /cerveza|alhambra|mahou/iu.test(o.title) || madrid(new Date(o.date*1000))!==batch.date) continue;
      const image=instagramImageUrl(o, config.siteUrl);
      if(!image || !await verifyPublicDetail(config.siteUrl+'/oferta/'+item.id+'/',item.id) || !await verifyPublicImage(image)) continue;
      seen.add(item.id);
      slides.push({...item,image});
    }
    if(slides.length<2){report('Grupo incompleto: '+label);continue;}
    const caption = [header,'Publicidad · Enlaces de afiliado','Desliza para ver las fotos en este orden:',
      slides.map((x,i)=>(i+1)+'. '+x.name+' · '+x.price+' en '+x.store+(x.coupon?' · Cupón: '+x.coupon:'')).join('\n\n'),
      '🛒 Abre chollosaldia.com/instagram y toca la foto para ir a la tienda.',
      'Precios de la web al publicar. Comprueba el total y los cupones en la cesta antes de pagar.'].join('\n\n');
    if(caption.length>2200) throw Error('Texto demasiado largo');
    const children=[];
    for(const slide of slides) children.push(await create({image_url:slide.image,is_carousel_item:'true'}));
    for(const child of children) await ready(child);
    const parent=await create({media_type:'CAROUSEL',children:children.join(','),caption});
    await ready(parent);
    const media=await graph(endpoint+'_publish',{method:'POST',parameters:{creation_id:parent}});
    if(!media.id) throw Error('Falta confirmación de publicación');
    const publishedAt=new Date().toISOString();
    state.published.push(...slides.map((x,i)=>({offerId:x.id,title:x.name,store:x.store,mediaId:media.id,containerId:parent,slide:i+1,publishedAt})));
    save({published:state.published.slice(-500),lastRunAt:publishedAt,lastResult:'published'});
    report(label+': '+slides.length+' fotos confirmadas.');
  }
}
