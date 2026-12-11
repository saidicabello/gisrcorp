import { problem } from './errors.mjs';
import { parseVideoRequest } from './job-policy.mjs';

export const commercialVersion = 'demo-commercial-1';
export const nominalMinor = Object.freeze({ standard: 100, priority: 150 });
const creditRates = Object.freeze({ 5: 2, 10: 5, 15: 9, 20: 14, 25: 20, 30: 27 });
const dimensions = Object.freeze({
  '16:9': [1280, 720], '9:16': [720, 1280], '3:4': [720, 960], '4:3': [960, 720], '1:1': [720, 720],
});
const planRows = [
  ['free', 0, 0, 0, 30, 1, 0, false], ['plus', 2990, 2, 0, 45, 2, 300, false],
  ['pro', 7990, 4, 2, 60, 4, 500, true], ['creator', 16990, 8, 4, 90, 8, 700, true],
  ['studio', 32990, 16, 8, 120, 15, 1000, true],
];
export const membershipDays = 30;
export const plans = Object.freeze(planRows.map(([id, amountMinor, standard, priority, retentionDays, pendingLimit, discountBps, preferredSupport]) => Object.freeze({
  id, amountMinor, standard, priority, retentionDays, pendingLimit, discountBps, preferredSupport,
  days: membershipDays, simulated: true, approvedForSale: false, version: commercialVersion,
})));
const packageRows = {
  standard: [[5, 5], [10, 10], [25, 25], [50, 52], [100, 110], [250, 280], [500, 575]],
  priority: [[15, 10], [30, 20], [75, 52], [150, 110], [375, 280], [750, 575]],
};
export const demoPackages = Object.freeze([
  ...Object.entries(packageRows).flatMap(([creditType, rows]) => rows.map(([soles, credits]) => Object.freeze({
    id: `${creditType}-${soles}`, creditType, credits, amountMinor: soles * 100,
  }))),
  ...plans.filter(plan => plan.amountMinor).map(plan => Object.freeze({
    id: `membership-${plan.id}`, plan, credits: (plan.standard + plan.priority) * plan.days, amountMinor: plan.amountMinor,
  })),
]);

export function createDemoCommercialPolicy() {
  function quote(input = {}) {
    const { aspect = '16:9', seconds = 5, creditType = 'standard', sourceJobId } = input ?? {};
    if (input === null || typeof input !== 'object' || Array.isArray(input)
        || typeof aspect !== 'string' || !Object.hasOwn(dimensions, aspect) || !Number.isInteger(seconds) || !Object.hasOwn(creditRates, seconds)
        || typeof creditType !== 'string' || !Object.hasOwn(nominalMinor, creditType)
        || (sourceJobId !== undefined && (typeof sourceJobId !== 'string' || !/^[a-f0-9-]{36}$/.test(sourceJobId)))) {
      throw problem(400, 'INVALID_VIDEO_SETTINGS', 'Elige una proporción, duración y tipo de crédito disponibles.');
    }
    const [width, height] = dimensions[aspect];
    const credits = creditRates[seconds] + (sourceJobId ? 1 : 0);
    return {
      aspect, seconds, width, height, fps: 24, quality: 'HD', creditType, credits, currency: 'PEN',
      amountMinor: credits * nominalMinor[creditType], priceVersion: commercialVersion,
      ...(sourceJobId ? { sourceJobId } : {}),
    };
  }
  return {
    quote,
    parse(input) {
      for (const field of ['allowFuture', 'allowPurchased']) {
        if (Object.hasOwn(input ?? {}, field) && typeof input[field] !== 'boolean') {
          throw problem(400, 'INVALID_VIDEO_SETTINGS', 'Confirma los orígenes de créditos permitidos.');
        }
      }
      const { allowFuture = false, allowPurchased = false, futureDay, expectedAllocation } = input ?? {};
      if (futureDay !== undefined && (!allowFuture || !Number.isInteger(futureDay) || futureDay < 1 || futureDay > membershipDays)) {
        throw problem(400, 'INVALID_VIDEO_SETTINGS', 'Selecciona un día futuro válido.');
      }
      if (expectedAllocation !== undefined && (typeof expectedAllocation !== 'string' || !/^[a-f0-9]{64}$/.test(expectedAllocation))) {
        throw problem(400,'INVALID_VIDEO_SETTINGS','Vuelve a consultar el origen de los créditos.');
      }
      return { ...parseVideoRequest(input, quote, ['creditType', 'allowFuture', 'allowPurchased', 'futureDay', 'sourceJobId', 'expectedAllocation']),
        allowFuture, allowPurchased, futureDay, expectedAllocation };
    },
    config: () => ({
      version: commercialVersion, providerMode: 'mock', simulated: true, approvedForSale: false, currency: 'PEN', quality: 'HD', fps: 24,
      aspects: Object.keys(dimensions), dimensions, durations: Object.keys(creditRates).map(Number),
      creditTypes: nominalMinor, creditRates, plans, extensionMaximumSeconds: 60,
    }),
  };
}
