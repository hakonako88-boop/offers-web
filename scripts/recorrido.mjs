import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {auditRecentPublications} from './publication-sync-audit.mjs';
export function report(queue,offers,now){
 const stores=Object.create(null);
 const bucket=key=>stores[key]??={received:0,pending:0,published:0,duplicate:0,rejected:0,ignored:0,other:0,catalogue:0,coupons:0};
 const recent=time=>time<=now&&time>now-86400000;
 for(const item of queue){
   if(!recent(Date.parse(item.publishedAt)))continue;
   const row=bucket(item.store);
   row.received++;
   row[['pending','published','duplicate','rejected','ignored'].includes(item.status)?item.status:'other']++;
 }
 for(const item of offers){
   if(!recent(item.date*1000)||item.expired||item.source==='removed'||!item.message_id)continue;
   const row=bucket(item.store);
   row.catalogue++;
   if(String(item.coupon||'').trim())row.coupons++;
 }
 return stores;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const read=name=>JSON.parse(readFileSync('data/'+name+'.json','utf8'));
 const offers=read('offers').filter(o=>!o.expired&&o.source!=='removed');
 const rows=report(read('telegram-source-queue').items,offers,Date.now());
 console.log('## Recorrido de ofertas · últimas 24 horas\n\nAvisos por fecha de origen. Catálogo por fecha de publicación, incluidas otras fuentes. No son el mismo conjunto.\n');
 console.log('|Tienda|Avisos|Pendientes|Publicados|Duplicados|Rechazados|Ignorados|Otros|Catálogo|Con cupón|\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
 for(const [store,row] of Object.entries(rows))console.log('|'+store.replace(/[^\p{L}0-9 ]/gu,'')+'|'+Object.values(row).join('|')+'|');
 const result=await auditRecentPublications({offers});
 console.log('\n### Últimas cinco fichas · comprobación pública\n');
 for(const r of result.items)console.log('- [Mensaje '+r.messageId+']('+r.telegramUrl+'): '+r.telegram.label+' · '+r.web.label);
}
