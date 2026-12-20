import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {ALIEXPRESS_RETRY_POLICY} from '../scripts/source-retry-policy.mjs';
import {nextCommunitySignalState} from '../scripts/community-signals.mjs';
import {publicationAllowance} from '../scripts/publication-policy.mjs';
test('si Amazon corta el lote no se bloquean durante cuatro horas los avisos sin consultar',()=>{
 const signals=['checked','waiting'].map(id=>({id,queueItemId:id}));
 const state=nextCommunitySignalState({}, {signals,retrySignals:signals,amazonChecks:{checked:{status:'candidate'}}});
 assert.ok(state.retryAfter.checked);
 assert.equal(state.retryAfter.waiting,undefined);
});
process.env.QUEUE_RELIEF='true';
process.env.EXPANDED_DEAL_SCHEDULE='true';
const now=new Date('2026-12-20T18:00:00Z');
const rows=n=>Array.from({length:n},()=>({date:Date.parse('2026-12-20T11:00:00Z')/1000,store:'Amazon'}));
test('Amazon tiene cuatro huecos de tarde sin romper el límite ni la pausa',()=>{
 const can=offers=>publicationAllowance({store:'Amazon',offers,now}).allowed;
 assert.equal(can(rows(10)),true);
 assert.equal(can(rows(14)),false);
 assert.equal(can([...rows(10),{date:now.getTime()/1000,store:'Amazon'}]),false);
 assert.equal(can([...rows(10),{date:now.getTime()/1000,store:'AliExpress',telegramChannel:'ChollosBrick'}]),true);
});
test('una ficha de Miravia en espera y una filtrada de AliExpress no agotan intentos ni monopolizan la cola',t=>{
 const cwd=mkdtempSync(path.join(tmpdir(),'queue-relief-'));
 t.after(()=>rmSync(cwd,{recursive:true,force:true}));
 mkdirSync(path.join(cwd,'data'));
 const put=(name,data)=>writeFileSync(path.join(cwd,'data',name+'.json'),JSON.stringify(data));
 const stamp=new Date().toISOString();
 put('telegram-source-queue',{items:['Miravia','AliExpress'].map(store=>({store,id:store,publishedAt:stamp,status:'pending',attempts:3,retryPolicyVersion:store==='AliExpress'?ALIEXPRESS_RETRY_POLICY:'exact-official-page-v1'}))});
 put('miravia-community-signal-state',{lastCheckedAt:stamp,attemptedQueueItemIds:['Miravia'],queueResults:{Miravia:'candidate'}});
 put('community-signal-state',{lastCheckedAt:stamp,seen:[{id:'AliExpress',seenAt:stamp,disposition:'filtered'}]});
 execFileSync(process.execPath,[path.resolve('scripts/reconcile-telegram-source-queue.mjs')],{cwd});
 for(const r of JSON.parse(readFileSync(path.join(cwd,'data/telegram-source-queue.json'))).items){
   assert.equal(r.status,'pending');assert.equal(r.attempts,3);assert.ok(Date.parse(r.nextAttemptAt)>Date.now());
 }
 const fresh={id:'fresh',publishedAt:stamp,status:'rejected',store:'Miravia',attempts:4,retryPolicyVersion:'exact-official-page-v1'};
 const file=path.join(cwd,'data/telegram-source-queue.json');
 put('telegram-source-queue',{items:[fresh,{...fresh,id:'old',publishedAt:new Date(Date.now()-86400000*4).toISOString()}]});
 execFileSync(process.execPath,[path.resolve('scripts/reconcile-telegram-source-queue.mjs')],{cwd});
 const [retry,old]=JSON.parse(readFileSync(file)).items;
 assert.equal(retry.status,'pending');assert.equal(retry.attempts,3);assert.equal(old.status,'rejected');
});
