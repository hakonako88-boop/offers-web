export function brick(title, price) {
  const t = String(title).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  if (!/\b(bloques de construccion|building blocks|mould king|cobi|cada bricks|lego\s+(?:technic|city|creator|icons|friends|\d{5}))\b/.test(t)) return null;
  if (/\b(clones?|clon|replicas?|fake|imitacion|copia|compatible con lego|para lego|luces|iluminacion|vitrina|instrucciones|recambio|pegatinas|soporte para)\b/.test(t)) return null;
  const amount = String(price).trim();
  if (!/^\d+(?:[.,]\d{1,2})?\s*€?$/.test(amount)) return null;
  const euros = Number(amount.replace('€','').replace(',','.'));
  if (!Number.isFinite(euros) || euros <= 0) return null;
  const counts = [...t.matchAll(/(?:^|[ (])(\d{1,2}\.\d{3}|\d{2,5})\s*(?:piezas|pcs|pzs)\b/g)];
  const n = counts.length === 1 ? Number(counts[0][1].replace('.','')) : 0;
  return {pieces:n || null, unit:n ? (euros*100/n).toFixed(2).replace('.',',')+' €' : null};
}
