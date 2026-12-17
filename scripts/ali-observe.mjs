import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { cataloguePrices } from './aliexpress-link-resolver.mjs';

export async function observe(offers, state, day, request) {
  const recent = offers.filter(o => o.store === 'AliExpress')
    .sort((a,b) => Number(b.date) - Number(a.date));
  const ids = [...new Set(recent.map(o => String(o.source_product_id))
    .filter(id => /^\d{10,16}$/.test(id)))].slice(0,30)
    .filter(id => !state[id]?.some(p => p.date === day));
  let saved = 0;
  for (let i=0; i<ids.length; i+=10) {
    const batch = ids.slice(i,i+10);
    const rows = await request(batch);
    for (const id of batch) {
      const matches = rows.filter(p => String(p?.product_id) === id);
      if (matches.length !== 1) continue;
      const p = matches[0];
      if (p.target_sale_price_currency !== 'EUR' ||
          !/^\d{1,7}(\.\d{1,2})?$/.test(String(p.target_sale_price))) continue;
      const price = Number(p.target_sale_price);
      if (price <= 0) continue;
      state[id] = [...(state[id] || []), {date:day,price}].slice(-31);
      saved++;
    }
  }
  return {requested:ids.length,saved};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL('../data/ali-catalogue.json', import.meta.url);
  const state = JSON.parse(fs.readFileSync(file,'utf8'));
  const offers = JSON.parse(fs.readFileSync(new URL('../data/offers.json',import.meta.url),'utf8'));
  const config = {appKey:process.env.ALIEXPRESS_APP_KEY, appSecret:process.env.ALIEXPRESS_APP_SECRET,
    trackingId:process.env.ALIEXPRESS_TRACKING_ID};
  if (!Object.values(config).every(Boolean)) throw new Error('Falta configuración de afiliación.');
  const day = new Date().toISOString().slice(0,10);
  try {
    const {requested,saved} = await observe(offers,state,day,ids => cataloguePrices(ids,config));
    console.log('Solicitadas: %d. Registradas: %d.',requested,saved);
    if (requested && !saved) throw new Error();
    if (saved) fs.writeFileSync(file, JSON.stringify(state,null,2)+'\n');
  } catch {
    console.error('Consulta sin resultados fiables. Se mantiene el histórico anterior.');
    process.exitCode = 1;
  }
}
