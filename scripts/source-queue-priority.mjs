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
