import { randomUUID } from 'node:crypto';
import { problem } from './errors.mjs';

const bps = 10_000n;
const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
const ceil = (a, b) => (a + b - 1n) / b;
const validAmount = (value, max = 100_000_000) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const moneyFields = ['gpuUsdMinorPerHour', 'storageMinorPerJob', 'transferMinorPerJob', 'processingMinorPerJob',
  'overheadMinorPerJob', 'priorityMinorPerJob', 'supportMinorPerSale', 'benefitsMinorPerDay', 'fixedFeeMinor'];
const rateFields = ['utilizationBps', 'failureBps', 'feeBps', 'taxBps', 'chargebackBps', 'contingencyBps', 'marginBps'];

export function evaluateOffer(offer, costs, video, { discountBps = 0 } = {}) {
  const missing = { approved: false, reasons: ['Faltan costos y mediciones para todas las opciones habilitadas.'] };
  if (!costs) return missing;
  const expected = video.aspects.flatMap(aspect => video.durations.flatMap(seconds => ['generation', 'extension'].map(kind => `${aspect}:${seconds}:${kind}`)));
  const provided = new Map(costs.scenarios.map(row => [`${row.aspect}:${row.seconds}:${row.kind}`, row]));
  if (expected.some(key => !provided.has(key))) return missing;
  const gpuHour = ceil(BigInt(costs.gpuUsdMinorPerHour) * BigInt(costs.fxMicros), 1_000_000n);
  const worst = { standard: 0n, priority: 0n, secondsPerCredit: 0 };
  for (const key of expected) {
    const scenario = provided.get(key);
    const credits = BigInt(video.creditRates[scenario.seconds] + Number(scenario.kind === 'extension'));
    const seconds = BigInt(scenario.runSeconds + scenario.preparationSeconds);
    const billedSeconds = ceil(seconds * (bps + BigInt(costs.failureBps)), BigInt(costs.utilizationBps));
    const gpu = ceil(gpuHour * billedSeconds, 3600n);
    const cost = gpu + BigInt(costs.storageMinorPerJob + costs.transferMinorPerJob + costs.processingMinorPerJob + costs.overheadMinorPerJob);
    const standard = ceil(cost, credits);
    const priority = ceil(cost + BigInt(costs.priorityMinorPerJob), credits);
    if (standard > worst.standard) worst.standard = standard;
    if (priority > worst.priority) worst.priority = priority;
    worst.secondsPerCredit = Math.max(worst.secondsPerCredit, Number(ceil(billedSeconds, credits)));
  }
  const dayCount = offer.plan?.days ?? 0;
  const standardCredits = offer.plan ? offer.plan.standard * dayCount : offer.creditType === 'standard' ? offer.credits : 0;
  const priorityCredits = offer.plan ? offer.plan.priority * dayCount : offer.creditType === 'priority' ? offer.credits : 0;
  const obligations = worst.standard * BigInt(standardCredits) + worst.priority * BigInt(priorityCredits);
  const baseCosts = obligations + BigInt(costs.supportMinorPerSale + costs.benefitsMinorPerDay * dayCount);
  const totalCost = ceil(baseCosts * (bps + BigInt(costs.contingencyBps)), bps);
  const rate = BigInt(costs.feeBps + costs.chargebackBps);
  const net = price => price * bps / (bps + BigInt(costs.taxBps)) - ceil(price * rate, bps) - BigInt(costs.fixedFeeMinor);
  const needed = ceil(totalCost * bps, bps - BigInt(costs.marginBps));
  const price = BigInt(offer.amountMinor);
  const netIncome = net(price * (bps - BigInt(discountBps)) / bps);
  const minPrice = (() => {
    // Rounding each component conservatively can produce small local decreases. Use a monotone lower bound.
    const tax = bps + BigInt(costs.taxBps);
    const multiplier = bps * bps - rate * tax;
    return multiplier > 0n ? ceil((needed + BigInt(costs.fixedFeeMinor) + 2n) * tax * bps, multiplier) : null;
  })();
  if ([totalCost, needed, minPrice ?? 0n].some(value=>value>maxSafe) || netIncome-totalCost < -maxSafe) {
    return { approved:false, reasons:['El escenario supera el rango monetario admitido.'] };
  }
  const reasons = [];
  if (costs.basis !== 'measured') reasons.push('Las mediciones son estimadas.');
  if (netIncome <= 0n || netIncome < needed || minPrice === null) reasons.push('El ingreso neto queda por debajo del margen mínimo.');
  return {
    approved: reasons.length === 0, reasons, basis: costs.basis, source: costs.source,
    revenueNetMinor: Number(netIncome), conservativeCostMinor: Number(totalCost), resultMinor: Number(netIncome - totalCost),
    marginBps: netIncome > 0n ? Number((netIncome - totalCost) * bps / netIncome) : null,
    minimumPriceMinor: minPrice === null ? null : Number(minPrice),
    maximumDiscountBps: minPrice !== null && price > minPrice ? Number((price - minPrice) * bps / price) : 0,
    worstSecondsPerCredit: worst.secondsPerCredit,
  };
}

function validateCosts(input) {
  const { basis, source, scenarios, fxMicros, gpuCount, availableSecondsPerGpu } = input;
  if (!['estimated','measured'].includes(basis) || typeof source !== 'string' || source.trim().length < 3 || source.length > 240
      || !validAmount(fxMicros, 100_000_000) || !fxMicros || ![1,2].includes(gpuCount)
      || !validAmount(availableSecondsPerGpu, 86_400 * 30) || !availableSecondsPerGpu
      || moneyFields.some(field => !validAmount(input[field])) || !input.gpuUsdMinorPerHour
      || rateFields.some(field => !validAmount(input[field], 10_000)) || input.marginBps >= 10_000 || !input.utilizationBps
      || !Array.isArray(scenarios) || scenarios.length > 60 || scenarios.some(row => !row || typeof row.aspect !== 'string'
        || ![5,10,15,20,25,30].includes(row.seconds) || !['generation','extension'].includes(row.kind)
        || !validAmount(row.runSeconds, 86_400) || !row.runSeconds || !validAmount(row.preparationSeconds, 86_400))
      || new Set(scenarios.map(row=>`${row.aspect}:${row.seconds}:${row.kind}`)).size !== scenarios.length) {
    throw problem(400,'INVALID_COSTS','Revisa importes, porcentajes, mediciones, origen y capacidad del escenario.');
  }
  return { basis, source: source.trim(), fxMicros, gpuCount, availableSecondsPerGpu,
    ...Object.fromEntries([...moneyFields,...rateFields].map(field => [field,input[field]])),
    scenarios: scenarios.map(({aspect,seconds,kind,runSeconds,preparationSeconds})=>({aspect,seconds,kind,runSeconds,preparationSeconds})),
  };
}

export function createEconomics(db, { jobs, payments, now = Date.now }) {
  // SQLite prepares eagerly. On an installation using only the previous unit-test services this factory is not needed.
  const latest = db.prepare('SELECT id,created_at,inputs FROM commercial_cost_versions ORDER BY created_at DESC,sequence DESC LIMIT 1');
  const insert = db.prepare('INSERT INTO commercial_cost_versions(id,created_at,sequence,actor_id,inputs) VALUES (?,?,?,?,?)');
  async function save(actor, input) {
    const entry = validateCosts(input);
    const id = randomUUID();
    const { sequence } = await db.prepare('SELECT COALESCE(MAX(sequence),0)+1 AS sequence FROM commercial_cost_versions').get();
    await insert.run(id, now(), sequence, actor, JSON.stringify(entry));
    return { id };
  }
  async function report() {
    const video = jobs.config();
    if (!video.simulated) return { active: false };
    const row = await latest.get();
    const costs = row ? JSON.parse(row.inputs) : null;
    const products = await payments.packages({includeInactive:true});
    const tariffs = Object.entries(video.creditTypes).flatMap(([creditType, rate])=>video.durations.flatMap(seconds=>
      [0,1].map(extra=>({ id: `${extra?'extensión':'video'}-${creditType}-${seconds}s`, creditType,
        credits: video.creditRates[seconds]+extra, amountMinor: (video.creditRates[seconds]+extra)*rate }))));
    const assessments = [...products,...tariffs].map(product => ({ id: product.id, amountMinor: product.amountMinor,
      ...evaluateOffer(product, costs, video), saleEnabled: false,
    }));
    const timestamp=now();
    const [byType,memberships]=await Promise.all([
      db.prepare(`SELECT credit_type AS type,coalesce(sum(CASE WHEN source='purchase' THEN original-reversed ELSE 0 END),0) AS sold,
        coalesce(sum(consumed),0) AS consumed,coalesce(sum(reserved),0) AS reserved,
        coalesce(sum(CASE WHEN expires_at<=?1 THEN available ELSE 0 END),0) AS expired,
        coalesce(sum(reserved+CASE WHEN expires_at IS NULL OR expires_at>?1 THEN available ELSE 0 END),0) AS outstanding
        FROM commercial_credit_lots GROUP BY credit_type ORDER BY credit_type`).all(timestamp),
      db.prepare(`SELECT COUNT(*) AS total,COUNT(*) FILTER(WHERE ended_at IS NULL AND ends_at>?1) AS active,
        COUNT(*) FILTER(WHERE ended_at IS NOT NULL AND ended_at<ends_at) AS early_renewals FROM commercial_memberships`).get(timestamp),
    ]);
    const obligations=byType.reduce((sum,row)=>sum+row.outstanding,0);
    const unit = assessments.find(item=>item.worstSecondsPerCredit)?.worstSecondsPerCredit ?? null;
    const projectedSeconds = unit === null ? null : unit * obligations;
    const committedSeconds = Number.isSafeInteger(projectedSeconds) ? projectedSeconds : null;
    const supply = costs ? costs.availableSecondsPerGpu * costs.gpuCount : null;
    return { active: true, version: row?.id ?? null, evaluatedAt: row ? new Date(row.created_at).toISOString() : null,
      costs, assessments, byType, memberships, capacity: { obligations, committedSeconds, supply, remainingSeconds: committedSeconds === null ? null : supply - committedSeconds },
    };
  }
  return { save, report };
}
