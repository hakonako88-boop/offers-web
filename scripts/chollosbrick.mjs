export function brickModel(o, items) {
  if(o.source!=='telegram-brickclones'||o.store!=='AliExpress'||o.brickAffiliate!==true||
     !/^https:\/\/t\.me\/BrickClones\/\d+$/i.test(o.source_url)) return null;
  const rows=items.filter(i=>i.source===o.source && i.sourceUrl===o.source_url);
  if(rows.length!==1)return null;
  const match=String(rows[0].text).match(/^[\s\u200d📍🎁️]*([\p{L}\d][\p{L}\p{M}\d ,:()'’&–-]{2,100}?)\s*[-–]\s*(\d{4,7})\s*🎈?\s*#AliExpress\b/iu);
  const info=brick(o.title,o.price);
  if(!match||!info||/\b(lego|oficial|original|réplica|replica|clon|https?)\b/i.test(match[1]))return null;
  if(mocCar(o.title)){
    if(!info.pieces || !/regreso al futuro/i.test(o.title) || !/regreso al futuro/i.test(match[1]))return null;
    return {name:'Regreso al Futuro: Coche del tiempo',ref:'MOC',...info};
  }
  return {name:match[1].trim(),ref:match[2],...info};
}

export function brickCaption(o, items) {
  const info=brickModel(o,items);
  if(!info)return null;
  return [
    '🧱 '+info.name+' · '+info.ref,
    'Bloques de construcción · Modelo de referencia',
    info.pieces && '🧩 '+info.pieces+' piezas según la ficha · '+info.unit+' / 100 piezas',
    '💶 '+o.price+(o.previousPrice?'   ·   Antes: '+o.previousPrice:''),
    o.coupon && '🎟 Cupón: '+o.coupon,
    o.priceCondition,
    'AliExpress · @ChollosBrick #Publi'
  ].filter(Boolean).join('\n\n');
}

function mocCar(title){
  return /^modelo t[eé]cnico moc de coche\b/i.test(title)&&/\b\d{3,5} piezas\b/i.test(title);
}

export function brick(title, price) {
  const t = String(title).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  if (!mocCar(title)&&!/\b(sets? de construccion|bloques de construccion|building blocks|building block model|mould king|cobi|cada bricks|lego[®™]?\s+(?:technic|city|creator|icons|friends|star wars|\d{5}))\b/.test(t)) return null;
  if (/\b(clones?|clon|replicas?|fake|imitacion|copia|compatible con lego|para lego|luces|iluminacion|vitrina|instrucciones|recambio|pegatinas|soporte para)\b/.test(t)) return null;
  const amount = String(price).trim();
  if (!/^\d+(?:[.,]\d{1,2})?\s*€?$/.test(amount)) return null;
  const euros = Number(amount.replace('€','').replace(',','.'));
  if (!Number.isFinite(euros) || euros <= 0) return null;
  const counts = [...t.matchAll(/(?:^|[ (])(\d{1,2}\.\d{3}|\d{2,5})\s*(?:piezas|pcs|pzs)\b/g)];
  const n = counts.length === 1 ? Number(counts[0][1].replace('.','')) : 0;
  return {pieces:n || null, unit:n ? (euros*100/n).toFixed(2).replace('.',',')+' €' : null};
}
