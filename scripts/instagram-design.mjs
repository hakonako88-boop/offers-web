// Referencia visible, no un cupón. Se calcula también en la web para los posts anteriores.
export function photoRef(id) {
  let n = 2166136261;
  for (const c of String(id)) n = Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0;
  return "CD" + n.toString(36).toUpperCase().padStart(6,"0").slice(-6);
}

export const tidy = value => String(value ?? "").replace(/\s+/gu," ").trim();
export function coverTitle(value) {
  const clean = tidy(value).replace(/^(?:descuento|ofert[oó]n|chollo|oferta flash|oferta|preciazo)\s*[:!·-]\s*/iu,"")
    .replace(/&#(?:8243|34);/gu,'″').replace(/&amp;/gu,'&').split(/\s+[|·]\s+/u)[0];
  const head = clean.match(/^.{12,38}?(?=,|\s[-–]\s)/u)?.[0] || clean.split(/\s+(?:Smartphone|procesador|pantalla|versión global)\s+/iu)[0] || clean;
  const parts = head.split(" ");
  let result = "";
  for (const word of parts) {
    if ((result+" "+word).trim().length>49) break;
    result=(result+" "+word).trim();
  }
  result=result.replace(/\s+(?:y|con|de|el|para|sin|a|por|en|de la|al|la|un|una|del)$/iu,"");
  return (result || clean.slice(0,49)).replace(/[\s,:·\-–|.]+$/u,"");
}

export function shownPrice(value) {
  const amount=tidy(value);
  return /^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?\s*€$/u.test(amount) && /[1-9]/u.test(amount)
    ? amount.replace(/\s*€$/u," €") : "";
}

export function offerTopic(o) {
  const t=tidy(o.title);
  if(/\b(?:robot aspirador|aspirador|aspiradora|friegasuelos|limpieza)\b/iu.test(t)) return ["Limpieza","¿Cabe debajo de tus muebles? Comprueba la altura del aparato antes de elegir.","#Limpieza"];
  if(/\b(?:m[oó]vil|smartphone|iphone|redmi|poco [xf]\d|galaxy [as]\d|moto g\d)/iu.test(t)) return ["Móviles","¿Qué versión necesitas? Compara el almacenamiento y la memoria del modelo elegido.","#Moviles"];
  if(/\b(?:cafetera|freidora|inducci[oó]n|batidora|cocina|air fryer)\b/iu.test(t)) return ["Cocina","Antes de comprar, mide el hueco disponible en la cocina y revisa la capacidad.","#Cocina"];
  if(/\b(?:tv|televisor|oled|qled|proyector|monitor)\b/iu.test(t)) return ["Pantallas","Comprueba el tamaño y las conexiones que necesitas antes de elegir.","#Tecnologia"];
  if(/\b(?:auriculares|cascos|altavo[zc]|inzone)\b/iu.test(t)) return ["Sonido","Comprueba que la conexión sea compatible con tu dispositivo.","#Audio"];
  if(/\b(?:port[aá]til|tablet|pad \d|ordenador|ssd)\b/iu.test(t)) return ["Tecnología","Compara el modelo exacto y el almacenamiento antes de pagar.","#Tecnologia"];
  if(/\b(?:perfume|crema|maquillaje|labios|champ[uú])\b/iu.test(t)) return ["Belleza","Compara el tamaño del envase y el precio por unidad antes de comprar.","#Belleza"];
  return [tidy(o.category || 'Compras').slice(0,20),"Comprueba el precio final con envío antes de pagar.","#Compras"];
}

export function saving(o) {
  const before=shownPrice(o.previousPrice || o.previous_price || String(o.text || '').match(/Antes:\s*(\d[\d.,]*\s*€)/iu)?.[1]);
  const number=s=>Number(s.replace(/\./gu,"").replace(",",".").replace(" €",""));
  const old=number(before), current=number(shownPrice(o.price));
  if(!old || !current || current>=old || o.priceCondition) return null;
  const percent=Math.floor((old-current)*100/old + 1e-8);
  return {before,percent:percent>=18 && percent<100 ? percent : 0};
}
