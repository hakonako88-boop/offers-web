// Only rank existing candidates. Publication history is not a market-wide low.
export function rankAli(items, history, requested, now = Date.now(), catalogue = {}, lastTitle = null) {
  const today = new Date(now).toISOString().slice(0, 10);
  const start = new Date(now - 30 * 86400000).toISOString().slice(0, 10);
  function priority(item) {
    if (requested.includes(item.communitySignalId)) return 200;
    const samples = catalogue?.[item.id];
    if (Array.isArray(samples) && item.cataloguePrice > 0) {
      const prices = new Map(samples.filter(p => p?.date >= start && p.date < today &&
        Number.isFinite(p.price) && p.price > 0).map(p => [p.date,p.price]));
      if (prices.size >= 2) {
        const low = Math.min(...prices.values());
        const drop = (low - item.cataloguePrice) * 100 / low;
        return drop >= 5 ? Math.floor(drop) + (item.couponApplied && item.coupon ? 0.5 : 0) : 0;
      }
    }
    const points = history?.['aliexpress:' + item.id];
    if (!Array.isArray(points) || !(item.price > 0)) return 0;
    const days = new Map();
    for (const p of points) {
      if (p?.source === 'publication' && p.date >= start && p.date < today &&
          Number.isFinite(p.price) && p.price > 0) days.set(p.date, p.price);
    }
    if (days.size < 2) return 0;
    const low = Math.min(...days.values());
    const saving = (low - item.price) * 100 / low;
    if (saving < 5) return 0;
    return Math.floor(saving) + (item.couponApplied && item.coupon ? 0.5 : 0);
  }
  const scores = new Map(items.map(item => [item, priority(item)]));
  const sorted = [...items].sort((a,b) => scores.get(b) - scores.get(a));
  if (lastTitle === null) return sorted;
  const kit = title => /\b(?:building blocks?|bloques de construcci[oó]n|lego|brick clones)\b/i.test(title || '');
  const output = [];
  let previousKit = kit(lastTitle);
  while (sorted.length) {
    const alternate = previousKit && scores.get(sorted[0]) !== 200
      ? sorted.findIndex(item => item.title && !kit(item.title)) : 0;
    const [item] = sorted.splice(Math.max(0,alternate),1);
    output.push(item);
    previousKit = kit(item.title);
  }
  return output;
}
