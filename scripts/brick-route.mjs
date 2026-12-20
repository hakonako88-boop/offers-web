export function brickOnly(o){
 return o.telegramChannel==='ChollosBrick'||[o.source,o.communitySource].includes('telegram-brickclones')||
   /\bsets? de construcci[oó]n\b/i.test([o.title,o.name,o.postBody].join(' '))||
   [o.source_url,o.sourceUrl,o.communitySourceUrl].some(url=>/^https:\/\/t\.me\/(?:s\/)?brickclones\//i.test(url||''))||
   /\b(?:lego(?:\d+)?|duplo|mould king|cada bricks|cobi|building blocks?|building bricks?|bloques (?:de |para )?(?:construcci[oó]n|construir|montaje)|modelo t[eé]cnico moc|brickclones)\b/i.test([o.title,o.name,o.postBody].join(' '));
}
export function routeBrick(o,normal,enabled=process.env.BRICK_ROUTING!=='false'){
 if(!brickOnly(o))return normal;
 if(!enabled)throw Error('Reparto de bloques desactivado');
 return -1005984399695;
}
