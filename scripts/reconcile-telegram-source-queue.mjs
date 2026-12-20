import fs from 'node:fs';
import path from 'node:path';
import {
  ALIEXPRESS_RETRY_POLICY,
  isSourceItemReady,
  nextSourceRetryAt,
  SOURCE_RETRY_MAX_AGE_MS,
  hasNewSourceDiagnostic,
} from './source-retry-policy.mjs';

const ROOT = process.cwd();
const QUEUE_FILE = path.join(ROOT, 'data', 'telegram-source-queue.json');
const REPORT_FILE = path.join(ROOT, 'data', 'telegram-source-queue-report.json');
const AMAZON_STATE_FILE = path.join(ROOT, 'data', 'amazon-discovery-state.json');
const ALIEXPRESS_COMMUNITY_STATE_FILE = path.join(ROOT, 'data', 'community-signal-state.json');
const ALIEXPRESS_DIAGNOSTICS_FILE = path.join(ROOT, 'data', 'aliexpress-source-diagnostics.json');
const MIRAVIA_COMMUNITY_STATE_FILE = path.join(ROOT, 'data', 'miravia-community-signal-state.json');
const PUBLICATION_FILES = [
  path.join(ROOT, 'data', 'aliexpress-publications.json'),
  path.join(ROOT, 'data', 'miravia-publications.json'),
  path.join(ROOT, 'data', 'amazon-publications.json'),
];
const DEFAULT_MAX_ATTEMPTS = 3;
const STORE_MAX_ATTEMPTS = {
  AliExpress: 6,
  Miravia: 4,
};
const MIRAVIA_RETRY_POLICY = 'exact-official-page-v1';
// The policy version persists through the source monitor. Bumping it reopens
// recent rejects exactly once when the resolver gains a safer retry strategy.

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

const queue = readJson(QUEUE_FILE, { version: 1, items: [] });
const publications = PUBLICATION_FILES.flatMap((file) => readJson(file, { published: [] }).published || []);
const publicationBySignal = new Map(publications
  .filter((entry) => entry.communitySignalId)
  .map((entry) => [entry.communitySignalId, entry]));
const amazonError = String(readJson(AMAZON_STATE_FILE, {}).lastError || '');
const amazonChecks = readJson(path.join(ROOT, 'data', 'amazon-community-signal-state.json'), {}).queueChecks || {};
const aliExpressCommunityState = readJson(ALIEXPRESS_COMMUNITY_STATE_FILE, { seen: [] });
const aliExpressDiagnostics = readJson(ALIEXPRESS_DIAGNOSTICS_FILE, { items: {} });
const miraviaCommunityState = readJson(MIRAVIA_COMMUNITY_STATE_FILE, {});
const latestAliExpressCheck = String(aliExpressCommunityState.lastCheckedAt || '');
const attemptedAliExpressIds = new Set((aliExpressCommunityState.seen || [])
  .filter((entry) => latestAliExpressCheck && entry.seenAt === latestAliExpressCheck)
  .map((entry) => entry.id));
const now = new Date().toISOString();

function hasTemporaryAliExpressApiLimit(item) {
  if (item.store !== 'AliExpress') return false;
  const diagnostic = aliExpressDiagnostics.items?.[item.id] || {};
  const details = [
    ...(Array.isArray(diagnostic.issues) ? diagnostic.issues : []),
    diagnostic.error,
    diagnostic.message,
  ].filter(Boolean).join(' ');
  return /(?:api access frequency exceeds|rate[ -]?limit|too many requests|throttl)/iu.test(details);
}

function hasTemporaryExtractionFailure(item) {
  const diagnostic = aliExpressDiagnostics.items?.[item.id] || {};
  const details = [
    ...(Array.isArray(diagnostic.issues) ? diagnostic.issues : []),
    diagnostic.error,
    diagnostic.message,
  ].filter(Boolean).join(' ');
  return /(?:timeout|timed out|temporar|network|fetch failed|socket|connection|econn|gateway|service unavailable|bad gateway|cloudflare|blocked|captcha)/iu.test(details);
}

function maxAttemptsFor(item) {
  return STORE_MAX_ATTEMPTS[item.store] || DEFAULT_MAX_ATTEMPTS;
}

// The former Miravia reader could not expand tidd.ly and rejected otherwise
// valid posts. Reopen recent affected items exactly once after installing the
// official-page resolver; every offer still has to pass the normal validation.
const retryCutoff = Date.now() - SOURCE_RETRY_MAX_AGE_MS;
const reopenedIds = new Set();
for (const item of queue.items || []) {
  const publishedAt = Date.parse(item.publishedAt || '');
  if (item.store === 'Amazon' && item.status === 'rejected' &&
      item.reason?.startsWith('No se pudo verificar el producto exacto,') &&
      !item.amazonEvidenceRetry && publishedAt >= retryCutoff) {
    item.status = 'pending';
    item.attempts = 0;
    item.amazonEvidenceRetry = true;
    item.reason = 'Reabierta para comprobar el producto en Amazon';
    delete item.nextAttemptAt;
  }
  if (item.store === 'Amazon'
    && item.status === 'needs_review'
    && /Sin ahorro suficiente/u.test(item.reason || '')
    && item.editorialPolicyVersion !== 'source-evidence-v2'
    && Number.isFinite(publishedAt) && publishedAt >= retryCutoff
    && Number(item.sourceWeight || 0) >= 30) {
    item.status = 'pending';
    item.editorialPolicyVersion = 'source-evidence-v2';
    item.reason = 'Recomprobar conservando la evidencia del canal de origen';
    item.updatedAt = now;
    delete item.nextAttemptAt;
    reopenedIds.add(item.id);
  }
  // A price from a Telegram message older than two days is no longer a safe
  // candidate for a deals site. Leaving it pending made the bot look stalled
  // even though it correctly refused to publish an obsolete price.
  if (item.store === 'AliExpress'
    && item.status === 'pending'
    && Number.isFinite(publishedAt)
    && publishedAt < retryCutoff) {
    item.status = 'ignored';
    item.reason = 'Oferta de AliExpress caducada: se conserva como historial, pero no se publicará con un precio antiguo';
    item.updatedAt = now;
    delete item.nextAttemptAt;
    continue;
  }
  if (process.env.QUEUE_RELIEF==='true' && item.store==='Miravia' && item.status==='rejected'
    && item.retryPolicyVersion===MIRAVIA_RETRY_POLICY && !item.miraviaSelectionRetry
    && publishedAt>=retryCutoff && publishedAt<=Date.now() && item.attempts===STORE_MAX_ATTEMPTS.Miravia) {
    item.miraviaSelectionRetry=true;
    item.status='pending';
    item.attempts--;
    item.updatedAt=now;
    item.reason='Miravia: última comprobación tras separar espera y fallo de ficha';
    item.lastCountedDiagnosticAt=miraviaCommunityState.lastCheckedAt || now;
    delete item.nextAttemptAt;
    reopenedIds.add(item.id);
  }
  if (item.store === 'Miravia'
    && item.status === 'rejected'
    && item.retryPolicyVersion !== MIRAVIA_RETRY_POLICY
    && (!Number.isFinite(publishedAt) || publishedAt >= retryCutoff)) {
    item.status = 'pending';
    item.attempts = 0;
    item.reason = 'Reabierta para verificar la ficha oficial de Miravia y generar el enlace Awin propio';
    item.retryPolicyVersion = MIRAVIA_RETRY_POLICY;
    item.updatedAt = now;
    delete item.nextAttemptAt;
    reopenedIds.add(item.id);
  }
  if (item.store === 'AliExpress'
    && (item.status === 'rejected' || item.status === 'pending')
    && item.retryPolicyVersion !== ALIEXPRESS_RETRY_POLICY
    && (!Number.isFinite(publishedAt) || publishedAt >= retryCutoff)) {
    const wasRejected = item.status === 'rejected';
    item.status = 'pending';
    item.attempts = 0;
    item.reason = 'Reabierta para convertir el enlace, recuperar la foto del producto y generar el enlace propio de AliExpress';
    item.retryPolicyVersion = ALIEXPRESS_RETRY_POLICY;
    item.updatedAt = now;
    delete item.nextAttemptAt;
    if (wasRejected) reopenedIds.add(item.id);
  }
}

for (const item of queue.items || []) {
  if (item.status !== 'pending') continue;
  if (reopenedIds.has(item.id)) continue;
  const publication = publicationBySignal.get(item.id);
  if (publication) {
    item.status = 'published';
    item.reason = 'Oferta verificada y publicada con la afiliación de ChollosAlDía';
    item.telegramMessageId = publication.telegramMessageId || publication.message_id || null;
    item.resultUrl = publication.url || '';
    item.updatedAt = now;
    delete item.nextAttemptAt;
    continue;
  }

  if (!isSourceItemReady(item, new Date(now))) continue;

  if (item.store === 'Miravia') {
    const attemptedIds = miraviaCommunityState.attemptedQueueItemIds || [];
    const diagnostic = { checkedAt: miraviaCommunityState.lastCheckedAt };
    if (!attemptedIds.includes(item.id) || !hasNewSourceDiagnostic(item, diagnostic)) {
      item.reason = 'Pendiente de turno para consultar el producto exacto en Miravia; no se consume un intento';
      continue;
    }
    item.lastCountedDiagnosticAt = diagnostic.checkedAt;
    if(process.env.QUEUE_RELIEF==='true'){
      const result=miraviaCommunityState.queueResults?.[item.id];
      if(result==='candidate'||result==='duplicate'){
        item.updatedAt=now;
        if(result==='duplicate'){
          item.status='duplicate';
          item.reason='Miravia: referencia ya publicada';
          delete item.nextAttemptAt;
        }else{
          item.reason='Miravia: producto localizado, pendiente de selección y revisión del precio';
          item.nextAttemptAt=nextSourceRetryAt(1,new Date(now));
        }
        continue;
      }
    }
  }

  if (item.store === 'Amazon' && /eligibility requirements/iu.test(amazonError)) {
    // The catalogue API may still be unavailable, but public source messages
    // with an ASIN, a factual price and a product title can be prepared as a
    // private review draft. The owner confirms it before any publication.
    item.reason = 'Pendiente de vista previa automática con ASIN, imagen oficial y tag propio';
    item.updatedAt = now;
    item.nextAttemptAt = nextSourceRetryAt(Math.max(2, Number(item.attempts || 0) + 1), new Date(now));
    continue;
  }

  if (item.store === 'AliExpress' && !attemptedAliExpressIds.has(item.id)) {
    if(item.lastLookupAt || item.lastCountedDiagnosticAt) continue;
    // A source run deliberately verifies only a bounded batch. Do not consume
    // a retry for queued items that were merely waiting behind that batch.
    item.reason = 'Pendiente de turno para verificar el producto exacto en AliExpress';
    item.updatedAt = now;
    continue;
  }

  if (item.store === 'Amazon') {
    const check = amazonChecks[item.id];
    if (check?.status === 'duplicate' && hasNewSourceDiagnostic(item, check)) {
      item.status = 'duplicate';
      item.reason = 'Amazon devolvió un producto ya publicado';
      item.updatedAt = now;
      delete item.nextAttemptAt;
      continue;
    }
    if (!check || !hasNewSourceDiagnostic(item, check) || check.status !== 'unmatched') {
      if (!check) item.reason = 'Pendiente de una consulta de Amazon para este producto';
      else if (check.status === 'candidate') item.reason = 'Producto localizado; pendiente de selección para publicar';
      continue;
    }
    item.lastCountedDiagnosticAt = check.checkedAt;
  }

  if (item.store === 'AliExpress') {
    if(item.lastLookupAt===latestAliExpressCheck)continue;
    item.lastLookupAt=latestAliExpressCheck;
    item.checkCount=Number(item.checkCount||0)+1;
    const lookup=aliExpressCommunityState.seen.find(row=>row.id===item.id);
    if(process.env.QUEUE_RELIEF==='true' && lookup?.disposition==='filtered'){
      item.reason='AliExpress: ficha localizada sin superar selección o control de duplicados; volver a comprobar';
      item.updatedAt=now;
      item.nextAttemptAt=nextSourceRetryAt(3,new Date(now));
      continue;
    }
    if(lookup?.disposition==='candidate'){
      item.reason='Producto localizado; pendiente de selección y nueva comprobación del precio';
      item.updatedAt=now;
      continue;
    }
    const diagnostic = aliExpressDiagnostics.items?.[item.id] || {};
    if (!hasNewSourceDiagnostic(item, diagnostic)) {
      item.reason = 'Esperando una nueva comprobación de AliExpress; el fallo anterior no cuenta como otro intento';
      continue;
    }
    item.lastCountedDiagnosticAt = diagnostic.checkedAt;
  }

  if (hasTemporaryAliExpressApiLimit(item)) {
    // The endpoint itself asks for a one-second pause. That is an operational
    // condition, not evidence that the product is invalid, so never burn one
    // of the three quality-verification attempts for it.
    item.reason = 'AliExpress limitó temporalmente la consulta; se conservará para reintentarla automáticamente';
    item.updatedAt = now;
    item.nextAttemptAt = nextSourceRetryAt(Math.max(2, Number(item.attempts || 0) + 1), new Date(now));
    continue;
  }

  if (item.store === 'AliExpress' && hasTemporaryExtractionFailure(item)) {
    // A network failure, CAPTCHA or temporary shop block says nothing about
    // the quality of the offer. Keep it in the queue without exhausting the
    // validation budget; the following scheduled run will try again.
    item.reason = 'AliExpress bloqueó temporalmente la ficha; se reintentará sin descartar la oferta';
    item.updatedAt = now;
    item.nextAttemptAt = nextSourceRetryAt(Math.max(2, Number(item.attempts || 0) + 1), new Date(now));
    continue;
  }

  const aliExpressDiagnostic = aliExpressDiagnostics.items?.[item.id] || {};
  if (item.store === 'AliExpress' && aliExpressDiagnostic.duplicate === true) {
    item.status = 'duplicate';
    item.reason = 'El mismo producto ya se publicó durante los últimos 14 días; se evita repetirlo';
    item.updatedAt = now;
    delete item.nextAttemptAt;
    continue;
  }

  item.attempts = Number(item.attempts || 0) + 1;
  item.updatedAt = now;
  const maxAttempts = maxAttemptsFor(item);
  if (item.attempts >= maxAttempts) {
    item.status = 'rejected';
    delete item.nextAttemptAt;
    const diagnostic = aliExpressDiagnostics.items?.[item.id];
    const missing = Array.isArray(diagnostic?.missing) ? diagnostic.missing.filter(Boolean).join(', ') : '';
    const issue = Array.isArray(diagnostic?.issues) ? String(diagnostic.issues[0] || '') : '';
    item.reason = item.store === 'AliExpress' && (missing || issue)
      ? `AliExpress no permitió completar ${missing || 'la conversión afiliada'}${issue ? `: ${issue}` : ''}`.slice(0, 300)
      : `No se pudo verificar el producto exacto, el precio, la imagen y el enlace afiliado después de ${maxAttempts} intentos`;
  } else {
    item.reason = `Pendiente de reintento (${item.attempts}/${maxAttempts})`;
    item.nextAttemptAt = nextSourceRetryAt(item.attempts, new Date(now));
  }
  if (item.store === 'Amazon' && amazonChecks[item.id]?.reason) {
    item.reason = amazonChecks[item.id].reason + ` (${item.attempts}/${maxAttempts})`;
  }
}

const summary = (queue.items || []).reduce((counts, item) => {
  counts[item.status] = (counts[item.status] || 0) + 1;
  return counts;
}, {});
const report = {
  updatedAt: now,
  summary,
  recent: [...(queue.items || [])].reverse().slice(0, 100).map((item) => ({
    id: item.id,
    source: item.source,
    messageId: item.messageId,
    store: item.store,
    status: item.status,
    attempts: item.attempts,
    reason: item.reason,
    sourceUrl: item.sourceUrl,
    resultUrl: item.resultUrl || '',
    lastCheckedAt: item.lastCountedDiagnosticAt || '',
    nextAttemptAt: item.nextAttemptAt || '',
  })),
};

writeJson(QUEUE_FILE, queue);
writeJson(REPORT_FILE, report);
console.log(`Telegram source queue: ${JSON.stringify(summary)}.`);
