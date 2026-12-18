import {setTimeout as wait} from 'node:timers/promises';
import {publicationWindow} from './publication-policy.mjs';

export function notice(offers,state,now=new Date()){
  const {allowed,local}=publicationWindow({now});
  if(!allowed)return null;
  if(local.minuteOfDay>=23*60+30){
    const key='daily:'+local.date;
    return state.daily===key?null:{type:'daily',key};
  }
  const last=offers.filter(o=>Number.isSafeInteger(o.message_id)&&o.message_id>0&&
    o.source!=='removed'&&o.date>0&&o.date*1000<=+now)
    .reduce((a,b)=>a&&a.date>b.date?a:b,null);
  if(!last||!publicationWindow({now:new Date(+now-3600000)}).allowed||+now-last.date*1000<3600000)return null;
  const key='idle:'+last.message_id;
  return state.alert===key?null:{type:'alert',key};
}

export async function isolated(targets,handle){
  const failed=[];
  for(const [name,id] of Object.entries(targets)){
    try{await handle(name,id)}
    catch{failed.push(name)}
  }
  return failed;
}

export async function sendSafely(send,sleep=wait){
  try{return await send()}
  catch(error){
    if(!Number.isInteger(error.retryAfter)||error.retryAfter<1||error.retryAfter>15)throw error;
    await sleep(error.retryAfter*1000);
    return send();
  }
}
