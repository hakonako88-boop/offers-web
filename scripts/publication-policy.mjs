const TIME_ZONE = 'Europe/Madrid';

export const STORE_DAILY_LIMITS = Object.freeze({
  Amazon: 10,
  AliExpress: 16,
  Miravia: 3,
  MediaMarkt: 6,
  PcComponentes: 6,
  'El Corte Inglés': 6,
  Xiaomi: 3,
});

function madridParts(now) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).reduce((all, part) => ({ ...all, [part.type]: part.value }), {});
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday,
    minuteOfDay: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function cumulativeLimit(minuteOfDay, weekend) {
  if (process.env.EXPANDED_DEAL_SCHEDULE === 'true') {
    let total = 0;
    for (const [start,end,count] of [[480,600,5],[600,780,7],[780,960,6],[960,1140,7],[1140,1320,10],[1320,1440,5]]) {
      if (minuteOfDay < start) break;
      if (minuteOfDay < end) return total + 1 + Math.floor((minuteOfDay-start)*count/(end-start));
      total += count;
    }
    return total;
  }
  const slots = weekend
    ? [[600, 2], [720, 5], [840, 8], [960, 11], [1080, 15], [1200, 18], [1320, 21]]
    : [[480, 1], [600, 4], [720, 7], [840, 11], [960, 14], [1080, 18], [1200, 22], [1320, 25]];
  let limit = 0;
  for (const [start, maximum] of slots) if (minuteOfDay >= start) limit = maximum;
  return limit;
}

const isBlackFridayCampaign = date => date >= '2026-11-19' && date <= '2026-11-30';
function blackFridayLimit(date, minuteOfDay) {
  if (!isBlackFridayCampaign(date)) return null;
  const slots = [[480, 3], [600, 7], [720, 12], [840, 17], [960, 23], [1080, 29], [1200, 35], [1320, 40]];
  let limit = 0;
  for (const [start, maximum] of slots) if (minuteOfDay >= start) limit = maximum;
  return limit;
}

function firstPublicationMinute(weekend) {
  if (process.env.EXPANDED_DEAL_SCHEDULE === 'true') return 480;
  return weekend ? 600 : 480;
}

export function canCheckAmazonExtra(policy) {
  return process.env.EXPANDED_DEAL_SCHEDULE === 'true' && policy.reason === 'time-slot-full'
    && policy.publishedToday === policy.globalLimit && policy.storeCount < policy.storeLimit;
}

export function amazonExtraSlot(policy, offer) {
  return canCheckAmazonExtra(policy) && offer.verifiedDeal === true
    && Number.isFinite(offer.priceAmount) && offer.priceAmount > 0 && Number.isFinite(offer.basisAmount)
    && offer.basisAmount - offer.priceAmount >= 20 && offer.priceAmount <= offer.basisAmount * 0.6
    && offer.discount >= 40 && offer.discount < 100
    && offer.discount === Math.round(100 * (offer.basisAmount - offer.priceAmount) / offer.basisAmount);
}

export function publicationWindow({ now = new Date() } = {}) {
  const local = madridParts(now);
  const weekend = ['Sat', 'Sun', 'sáb', 'dom'].includes(local.weekday);
  const globalLimit = blackFridayLimit(local.date, local.minuteOfDay) ?? cumulativeLimit(local.minuteOfDay, weekend);
  return {
    allowed: globalLimit > 0,
    reason: globalLimit > 0 ? 'publication-window-open' : 'quiet-hours',
    local,
    globalLimit,
  };
}

function normalizedStore(value = '') {
  const store = String(value).trim().toLowerCase();
  if (store.includes('amazon')) return 'Amazon';
  if (store.includes('aliexpress')) return 'AliExpress';
  if (store.includes('miravia')) return 'Miravia';
  if (store.includes('media') && store.includes('markt')) return 'MediaMarkt';
  if (store.includes('pccomponentes')) return 'PcComponentes';
  if (store.includes('corte ingl')) return 'El Corte Inglés';
  if (store.includes('xiaomi')) return 'Xiaomi';
  return String(value).trim() || 'Otra';
}

export function publicationAllowance({ store, offers = [], now = new Date(), bypass = false, source = '' }) {
  if (bypass) return { allowed: true, remaining: 3, reason: 'manual-bypass' };
  const { local, globalLimit } = publicationWindow({ now });
  if (!globalLimit) return { allowed: false, remaining: 0, reason: 'quiet-hours', local };
  const isNoloSource = source === 'nolodejesescapar';
  const weekend = ['Sat', 'Sun', 'sáb', 'dom'].includes(local.weekday);

  const relief = process.env.QUEUE_RELIEF === 'true';
  const today = offers.filter((offer) => {
    if (relief && offer.telegramChannel === 'ChollosBrick') return false;
    const stamp = Number(offer.date) > 10_000_000_000 ? Number(offer.date) : Number(offer.date) * 1000;
    return Number.isFinite(stamp) && madridParts(new Date(stamp)).date === local.date;
  });
  // Manual verification runs may be explicitly published overnight. They are
  // real posts and still count towards the retailer's daily cap, but they must
  // not consume the first daytime marketing slot. Otherwise a midnight test
  // can silently block the 08:00/10:00 automatic publication window.
  const scheduledToday = today.filter((offer) => {
    const stamp = Number(offer.date) > 10_000_000_000 ? Number(offer.date) : Number(offer.date) * 1000;
    const offerLocal = madridParts(new Date(stamp));
    return offerLocal.minuteOfDay >= firstPublicationMinute(weekend);
  });
  // Never send several automatic offers within seconds. Telegram users mute
  // or leave channels that arrive in bursts, and every post then receives a
  // smaller share of views. A manual review run may explicitly bypass this.
  const cadenceOffers = isNoloSource
    ? scheduledToday.filter((offer) => offer.communitySource === 'nolodejesescapar' || offer.source === 'nolodejesescapar')
    : scheduledToday;
  const latestScheduledAt = cadenceOffers.reduce((latest, offer) => {
    const raw = Number(offer.date);
    const stamp = raw > 10_000_000_000 ? raw : raw * 1000;
    return Number.isFinite(stamp) ? Math.max(latest, stamp) : latest;
  }, 0);
  const minimumGapMs = 8 * 60 * 1000;
  if (latestScheduledAt && now.getTime() - latestScheduledAt < minimumGapMs) {
    return {
      allowed: false,
      remaining: 0,
      reason: isNoloSource ? 'nolo-cadence' : 'global-cadence',
      local,
      retryAfterMs: minimumGapMs - (now.getTime() - latestScheduledAt),
    };
  }
  const storeName = normalizedStore(store);
  // One-day Madrid exception: keep pacing and quality checks, not daily quotas.
  if (local.date === '2026-11-30' && !isNoloSource) {
    return { allowed: true, remaining: 1, reason: 'slot-available', local, storeLimit: null, globalLimit: null };
  }
  const sourceToday = today.filter((offer) => offer.communitySource === 'nolodejesescapar'
    || offer.source === 'nolodejesescapar');
  if (isNoloSource) {
    const noloStoreCount = sourceToday.filter((offer) => normalizedStore(offer.store) === storeName).length;
    return {
      allowed: true,
      remaining: 1,
      reason: 'nolo-slot-available',
      local,
      sourceCount: sourceToday.length,
      storeCount: noloStoreCount,
      sourceLimit: null,
      storeLimit: null,
    };
  }
  // NoLo has its own uncapped source allowance. Its publications must not
  // exhaust the quota reserved for other discovery sources from that store.
  const ordinaryToday = today.filter((offer) => offer.communitySource !== 'nolodejesescapar'
    && offer.source !== 'nolodejesescapar');
  const storeCount = ordinaryToday.filter((offer) => normalizedStore(offer.store) === storeName).length;
  const eventDays = isBlackFridayCampaign(local.date);
  const afternoon = relief && process.env.EXPANDED_DEAL_SCHEDULE === 'true' && local.minuteOfDay >= 17*60;
  const limitFor = name => (STORE_DAILY_LIMITS[name] || 1) +
    ((eventDays && name in STORE_DAILY_LIMITS) || (afternoon && name === 'Amazon') ? 4 : 0);
  const storeLimit = limitFor(storeName);
  // A direct/manual ingestion path can occasionally add many posts from one
  // retailer before the scheduled discovery jobs run. Count at most each
  // retailer's editorial quota towards the shared slot. This keeps a burst of
  // Amazon inbox messages from starving MediaMarkt, AliExpress or Miravia for
  // the rest of the day, while the retailer-specific cap below still prevents
  // an automatic source from flooding the channel.
  const scheduledByStore = new Map();
  for (const offer of scheduledToday) {
    if (offer.communitySource === 'nolodejesescapar' || offer.source === 'nolodejesescapar') continue;
    const scheduledStore = normalizedStore(offer.store);
    scheduledByStore.set(scheduledStore, (scheduledByStore.get(scheduledStore) || 0) + 1);
  }
  const editorialPublishedToday = [...scheduledByStore.entries()].reduce((total, [scheduledStore, count]) => {
    const editorialCap = limitFor(scheduledStore);
    return total + Math.min(count, editorialCap);
  }, 0);
  // A bounded shared reserve lets underrepresented retailers get a turn even
  // when the normal cumulative slots were taken by one or two busy sources.
  // This never bypasses retailer caps, the eight-minute gap or quiet hours.
  const reservedStoreSlots = globalLimit >= 14 ? 2 : globalLimit >= 4 ? 1 : 0;
  const reservedCapacity = 6;
  const reservedSlot = storeName in STORE_DAILY_LIMITS
    && storeCount < reservedStoreSlots
    && storeCount < storeLimit
    && editorialPublishedToday >= globalLimit
    && editorialPublishedToday < globalLimit + reservedCapacity;
  const remaining = Math.max(0, Math.min(1, reservedSlot ? 1 : globalLimit - editorialPublishedToday, storeLimit - storeCount));
  return {
    allowed: remaining > 0,
    remaining,
    reason: remaining > 0 ? (reservedSlot ? 'reserved-store-slot' : 'slot-available') : (storeCount >= storeLimit ? 'store-daily-limit' : 'time-slot-full'),
    local,
    globalLimit,
    publishedToday: editorialPublishedToday,
    rawPublishedToday: scheduledToday.length,
    storeCount,
    storeLimit,
    reservedStoreSlots,
    reservedCapacity,
    reservedUsed: Math.max(0,editorialPublishedToday-globalLimit),
  };
}

export function publicationReasonLabel(policy = {}) {
  const reasons={
    'slot-available':'Turno disponible',
    'reserved-store-slot':'Turno reservado para diversificar tiendas',
    'store-daily-limit':'Límite diario de esta tienda',
    'time-slot-full':'Cuota de esta franja completa',
    'quiet-hours':'Horario de descanso',
    'global-cadence':'Pausa entre publicaciones',
    'nolo-cadence':'Pausa entre ofertas de NoLoDejesEscapar',
    'nolo-slot-available':'Turno NoLoDejesEscapar disponible',
    'manual-bypass':'Publicación manual autorizada',
  };
  const label=reasons[policy.reason] || 'Estado no comprobado';
  return policy.retryAfterMs>0 ? `${label} · ${Math.ceil(policy.retryAfterMs/60000)} min` : label;
}

export function scheduleBypassEnabled() {
  return String(process.env.BYPASS_PUBLICATION_SCHEDULE || '').toLowerCase() === 'true';
}
