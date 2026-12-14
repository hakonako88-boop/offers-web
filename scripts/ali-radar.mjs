// Only rank existing candidates. Publication history is not a market-wide low.
export function rankAli(items, history, requested, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  const start = new Date(now - 30 * 86400000).toISOString().slice(0, 10);
  function priority(item) {
    if (requested.includes(item.communitySignalId)) return 200;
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
  return [...items].sort((a,b) => scores.get(b) - scores.get(a));
}
