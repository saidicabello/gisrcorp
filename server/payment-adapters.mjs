import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { problem } from './errors.mjs';

export const paymentCandidates = [
  { id:'mercado-pago', name:'Mercado Pago' }, { id:'culqi', name:'Culqi' },
  { id:'izipay', name:'Izipay' }, { id:'niubiz', name:'Niubiz' },
];

const simulations = [
  { id:'demo', name:'Pasarela demo', methods:['demo-card','demo-wallet'] },
  { id:'demo-alternative', name:'Pasarela alterna demo', methods:['demo-transfer'] },
];

export const paymentMethods = {
  'demo-card':'Tarjeta simulada', 'demo-wallet':'Billetera simulada', 'demo-transfer':'Transferencia simulada',
};

export function paymentIdentifier(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
}

export function paymentAdapters({ secret, clock }) {
  const signed = rawBody => createHmac('sha256', secret).update(rawBody).digest();
  const epoch = () => Math.floor(clock() / 1000);

  function verify(rawBody, signature) {
    if ((!Buffer.isBuffer(rawBody) && typeof rawBody !== 'string') || Buffer.byteLength(rawBody) > 4096) {
      throw problem(400, 'invalid_payment_event', 'El cuerpo del evento de pago es inválido.');
    }
    if (typeof signature !== 'string' || !/^(sha256=)?[a-f0-9]{64}$/.test(signature) ||
      !timingSafeEqual(Buffer.from(signature.replace(/^sha256=/,''), 'hex'), signed(rawBody))) {
      throw problem(401, 'invalid_payment_signature', 'La firma del evento de pago es inválida.');
    }
    let event;
    try { event = JSON.parse(rawBody); } catch {
      throw problem(400, 'invalid_payment_event', 'El evento de pago no contiene JSON válido.');
    }
    if (!event || !paymentIdentifier(event.id) || !paymentIdentifier(event.orderId) || !paymentIdentifier(event.transactionId)
      || !Number.isSafeInteger(event.timestamp) || !Number.isSafeInteger(event.amountMinor)
      || event.amountMinor < 1 || event.amountMinor > 100_000_000 || !['approved','rejected'].includes(event.status)) {
      throw problem(400, 'invalid_payment_event', 'El evento de pago no tiene los campos requeridos.');
    }
    const adapter = event.adapter ?? 'demo';
    if (!simulations.some(item => item.id === adapter) || event.merchantId !== (adapter === 'demo' ? 'gisrcorp-demo' : 'gisrcorp-demo-alternative')
      || event.currency !== 'PEN') {
      throw problem(409, 'payment_event_mismatch', 'El comercio, proveedor o moneda del evento no coincide.');
    }
    const bodyHash = createHash('sha256').update(rawBody).digest('hex');
    const stale = event.timestamp < epoch() - 300 || event.timestamp > epoch() + 30;
    return { event:{...event,adapter}, bodyHash, stale };
  }

  function confirm({ id, orderId, adapter, externalId, amountMinor, currency, status }) {
    const payload = JSON.stringify({ id, orderId, adapter, transactionId:externalId, amountMinor, currency, status,
      merchantId:adapter === 'demo' ? 'gisrcorp-demo' : 'gisrcorp-demo-alternative', timestamp:epoch() });
    return verify(payload,signed(payload).toString('hex'));
  }

  const options = () => simulations.flatMap(provider => provider.methods.map(id => ({
    id, provider:provider.id, label:paymentMethods[id], simulated:true,
  })));
  return { verify, confirm, options };
}

export function paymentProviderStatus(enabled) {
  return [
    ...simulations.map(item => ({...item,mode:'demo',connected:enabled, currencies:['PEN'],
      refunds:'simulated',credentials:'local',commercial:'not_applicable'})),
    ...paymentCandidates.map(item => ({...item,mode:'disabled',connected:false,methods:[],currencies:[],
      refunds:'unverified',credentials:'unconfigured',commercial:'pending'})),
  ];
}
