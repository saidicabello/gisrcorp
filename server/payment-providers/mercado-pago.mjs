import { problem } from '../errors.mjs';

// Transport contract verified against Mercado Pago's official Node SDK.
// This isolated sandbox adapter has no HTTP route or runtime activation path.
export function mercadoPagoSandbox({ preference, payment, collectorId, sandboxOrigin }) {
  if (!Number.isSafeInteger(collectorId) || collectorId < 1 || new URL(sandboxOrigin).protocol !== 'https:' ||
    new URL(sandboxOrigin).origin !== sandboxOrigin) throw new TypeError('Configura el comercio y origen HTTPS del sandbox verificado.');

  async function open(order) {
    if (order.currency!=='PEN' || !Number.isSafeInteger(order.amountMinor) || order.amountMinor<1 ||
      order.amountMinor>100_000_000 || typeof order.id!=='string' || !/^[a-f0-9-]{36}$/.test(order.id)) {
      throw problem(400,'provider_order','El proveedor requiere una orden válida en PEN.');
    }
    const value=await preference.create({body:{
      external_reference:order.id,
      items:[{id:order.packageId,title:'Créditos GISRCORP',quantity:1,currency_id:order.currency,unit_price:order.amountMinor/100}],
    }});
    let url;
    try { url=new URL(value.sandbox_init_point); } catch {
      throw problem(502,'provider_checkout','Falta una URL de sandbox válida.');
    }
    if (url.origin!==sandboxOrigin || url.username || url.password || typeof value.id!=='string' || !value.id ||
      value.external_reference!==order.id || value.collector_id!==collectorId) {
      throw problem(502,'provider_checkout','La sesión de sandbox no coincide con el comercio y la orden.');
    }
    return {externalId:value.id,redirectUrl:url.href};
  }

  async function inspect(order,transactionId) {
    if (!Number.isSafeInteger(transactionId) || transactionId<1) throw problem(400,'provider_transaction','Identificador de pago inválido.');
    const value=await payment.get({id:transactionId});
    // Validate the provider's decimal representation without floating-point comparison.
    const amount=typeof value.transaction_amount==='number' &&
      /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value.transaction_amount));
    const cents=amount ? BigInt(amount[1])*100n+BigInt((amount[2]??'').padEnd(2,'0')) : null;
    if (!Number.isSafeInteger(order.amountMinor) || value.id!==transactionId || value.collector_id!==collectorId ||
      value.external_reference!==order.id || value.live_mode!==false || value.currency_id!==order.currency ||
      cents!==BigInt(order.amountMinor)) {
      throw problem(409,'provider_payment_mismatch','La transacción verificada no coincide con la orden de sandbox.');
    }
    return {transactionId:String(value.id),providerStatus:value.status,
      status:value.status==='approved'&&value.captured===true?'confirmed':'requires_review'};
  }

  return {open,inspect};
}
