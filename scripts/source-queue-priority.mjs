export function brickSlots(rows,limit,requested,enabled,state={}){
  if(!enabled)return rows;
  const manual=rows.filter(x=>requested.includes(x.queueItemId)||requested.includes(x.id));
  const first=new Set(manual);
  const candidates=new Set((state.seen||[]).filter(s=>s.disposition==='candidate').map(s=>s.id));
  const bricks=rows.filter(row=>row.source==='telegram-brickclones'&&!first.has(row));
  if(bricks.length && limit-manual.length>=2 && Math.ceil(limit/3)>=2){
    first.add(bricks[0]);
    const waiting=bricks.find(row=>candidates.has(row.id));
    if(waiting)first.add(waiting);
  }
  for(const row of rows){
    if(first.size>=Math.min(limit,manual.length+Math.ceil(limit/3)))break;
    if(row.source==='telegram-brickclones')first.add(row);
  }
  return [...first,...rows.filter(row=>!first.has(row))];
}

// Rank the next lookup only. Source text never verifies a price or a coupon.
function lookupScore(row) {
  const useful = /aspirador|freidora|cafetera|smartphone|iphone|galaxy|televisor|oled|auriculares|detergente|aceite de oliva|coca.cola|ecoflow|nevera|frigorífico/iu.test(row.title || '');
  return Number(useful)*3 + Number(row.price > 0) + Number(Boolean(row.coupon)) + Number(Boolean(row.priority));
}

export function rotateQueue(signals, state = {}, requested = [], enabled = true) {
  if (!enabled) return signals;
  const manual = new Set(requested);
  const checked = new Map((state.seen || []).map(x => [x.id,timestamp(x.seenAt)]));
  const eligible = x => x.queueItemId && !manual.has(x.queueItemId) && !manual.has(x.id);
  const fresh = [], retries = [];
  for (const x of signals.filter(eligible)) {
    (checked.has(x.id) || x.attempts > 0 || state.queueChecks?.[x.id] ? retries : fresh).push(x);
  }
  retries.sort((a,b) => (checked.get(a.id) || 0) - (checked.get(b.id) || 0));
  const ranked = [...fresh].sort((a,b) => lookupScore(b) - lookupScore(a));
  const taken = new Set();
  let slot = 0, regular = 0, best = 0, retry = 0;
  return signals.map(x => {
    if (!eligible(x)) return x;
    const turn = slot++ % 4;
    if ((turn === 3 || taken.size === fresh.length) && retry < retries.length) return retries[retry++];
    while (taken.has(fresh[regular])) regular++;
    while (taken.has(ranked[best])) best++;
    const next = turn === 2 ? ranked[best] : fresh[regular];
    taken.add(next);
    return next;
  });
}

function timestamp(value) {
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? parsed : 0;
}

export function prioritizeAliExpressSignals(signals = [], requestedIds = [], balance = false) {
  const requested = new Set(requestedIds);
  const sorted = [...signals].sort((left, right) => {
    const explicitPriority = Number(requested.has(right.queueItemId || right.id)) - Number(requested.has(left.queueItemId || left.id));
    if (explicitPriority) return explicitPriority;
    const leftQueued = Number(Boolean(left.queueItemId && left.sourceStore === 'AliExpress'));
    const rightQueued = Number(Boolean(right.queueItemId && right.sourceStore === 'AliExpress'));
    if (leftQueued !== rightQueued) return rightQueued - leftQueued;
    // A steady stream of new source posts must not starve older pending links.
    if (leftQueued) return timestamp(left.publishedAt) - timestamp(right.publishedAt);
    const leftNolo = Number(left.source === 'nolodejesescapar');
    const rightNolo = Number(right.source === 'nolodejesescapar');
    return rightNolo - leftNolo || timestamp(right.publishedAt) - timestamp(left.publishedAt);
  });
  if (!balance) return sorted;
  const eligible = item => item.queueItemId && item.sourceStore === 'AliExpress'
    && !requested.has(item.queueItemId) && timestamp(item.publishedAt) > 0;
  const queued = sorted.filter(eligible);
  let first = 0, last = queued.length - 1;
  let newest = false;
  return sorted.map(item => {
    if (!eligible(item)) return item;
    const next = newest ? queued[last--] : queued[first++];
    newest = !newest;
    return next;
  });
}
