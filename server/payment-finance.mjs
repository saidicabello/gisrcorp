import { randomUUID } from 'node:crypto';
import { limaDay, minor, periodBucket, searchPattern } from './control-ledger.mjs';
import { problem } from './errors.mjs';
import { paymentMethods, paymentProviderStatus } from './payment-adapters.mjs';

const uid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const states = ['created','pending','requires_authentication','authorized','captured','confirmed','rejected','cancelled','expired',
  'refund_pending','partially_refunded','refunded','in_dispute','chargeback','requires_review'];
export const paymentExportFields = ['id','client','package_id','package_version','state','adapter','method','currency','amount_minor','credits',
  'transaction_id','created_at','estimated_fee','actual_fee','expected_net','settlement_ref','settled_on','bank_minor','difference','bank_difference','refunded','chargeback'];
const bounded = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
const text = (value, n) => typeof value === 'string' && value.trim().length > 2 && value.trim().length <= n;
const date = day => /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10) === day;

export function createPaymentFinance(db,{ledger,jobs,demo,clock=Date.now,refundDays,onRefund=()=>{}}) {
  const now = () => new Date(clock()).toISOString();
  const enabled = () => {
    if (!demo) throw problem(403,'demo_payments_disabled','Las operaciones de pagos están limitadas al simulador.');
  };
  const trx = db.prepare(`SELECT o.*,t.id AS transaction_id,t.recorded_at,
    COALESCE(s.adapter,'demo') AS adapter,COALESCE(s.method,'demo-card') AS method
    FROM payment_orders o LEFT JOIN payment_transactions t ON t.order_id=o.id AND t.status='approved'
    LEFT JOIN payment_checkout_sessions s ON s.order_id=o.id WHERE o.id=?`);
  const item = db.prepare('SELECT * FROM payment_adjustments WHERE id=?');
  const orderBalance = db.prepare(`SELECT COALESCE(SUM(amount_minor),0) AS amount,COALESCE(SUM(credits_removed),0) AS removed
    FROM payment_adjustments WHERE order_id=? AND state='approved' AND kind IN ('refund','chargeback')`);
  const debitActivity = db.prepare(`SELECT id FROM credit_ledger
    WHERE user_id=?1 AND id>(SELECT id FROM credit_ledger WHERE user_id=?1 AND reference=?2)
      AND kind IN ('reserve','capture') LIMIT 1`);
  const purchase = db.prepare('SELECT id FROM credit_ledger WHERE user_id=? AND reference=? AND kind=\'purchase\'');
  const evidence = db.prepare('SELECT entry_id FROM control_documents WHERE entry_id=?');
  const wallet = db.prepare('SELECT available,reserved FROM wallets WHERE user_id=?');
  const settlement = db.prepare('SELECT * FROM payment_settlements WHERE order_id=? OR settlement_ref=?');
  const providers = paymentProviderStatus(demo);
  const knownMethod = (adapter,method) => providers.some(p=>p.mode==='demo'&&p.id===adapter&&p.methods.includes(method));
  const ensureOrder = async id => {
    const order = await trx.get(id);
    if (!order) throw problem(404,'payment_order_not_found','No se encontró la orden de pago.');
    return order;
  };

  async function createAdjustment(actor,orderId,data,key,admin=false) {
    enabled();
    const order = await ensureOrder(orderId);
    if (!admin && actor !== order.user_id) throw problem(404,'payment_order_not_found','No se encontró la orden de pago.');
    const {amountMinor,reason,evidenceId} = data;
    const kind = admin ? data.kind : 'refund';
    if (!uid.test(key ?? '') || !text(reason,240) || !['refund','dispute','chargeback'].includes(kind) ||
      (!admin && evidenceId) || (evidenceId && (!uid.test(evidenceId) || !await evidence.get(evidenceId)))) {
      throw problem(400,'payment_adjustment','Indica un motivo, una clave UUID y datos válidos.');
    }
    minor(amountMinor);
    const previous = await item.get(key);
    if (previous) {
      if (previous.requested_by !== actor || previous.order_id !== orderId || previous.kind !== kind ||
          previous.amount_minor !== amountMinor || previous.reason !== reason.trim() || previous.evidence_id !== (evidenceId || null)) {
        throw problem(409,'payment_adjustment_conflict','La clave ya identifica otra solicitud.');
      }
      return previous;
    }
    const total = await orderBalance.get(orderId);
    if (!order.transaction_id || amountMinor > order.amount_minor-total.amount ||
      (kind==='refund' && (clock()-Date.parse(order.recorded_at)>refundDays*86400000))) {
      throw problem(409,'payment_adjustment','La orden, su saldo o su plazo no permiten esta solicitud.');
    }
    if (await db.prepare(`SELECT id FROM payment_adjustments WHERE order_id=? AND kind=? AND state IN ('requested','requires_review')`).get(orderId,kind)) {
      throw problem(409,'payment_adjustment_open','Ya existe una solicitud del mismo tipo pendiente de revisión.');
    }
    await db.prepare(`INSERT INTO payment_adjustments(id,order_id,kind,state,amount_minor,requested_by,evidence_id,reason,created_at)
      VALUES (?,?,?,'requested',?,?,?,?,?)`).run(key,orderId,kind,amountMinor,actor,evidenceId||null,reason.trim(),now());
    return item.get(key);
  }

  async function review(actor,id,{decision,reason,evidenceId}) {
    enabled();
    if (!['approve','reject'].includes(decision) || !text(reason,240) ||
        (evidenceId && (!uid.test(evidenceId) || !await evidence.get(evidenceId)))) {
      throw problem(400,'payment_adjustment','Indica una decisión, un motivo y un justificante válido cuando corresponda.');
    }
    const adjustment = await item.get(id);
    if (!adjustment) throw problem(404,'payment_adjustment','No se encontró la solicitud.');
    const {order_id:orderId,kind,amount_minor:amount} = adjustment;
    const requestedEvidence = evidenceId || adjustment.evidence_id;
    if (['approved','rejected'].includes(adjustment.state)) {
      if (adjustment.state === (decision==='approve'?'approved':'rejected') &&
        adjustment.reviewed_by===actor && adjustment.decision===reason.trim() && adjustment.evidence_id===requestedEvidence) return adjustment;
      throw problem(409,'payment_adjustment','La solicitud ya se resolvió.');
    }
    const complete = async (state, removed=0, journalId=null) => {
      await db.prepare(`UPDATE payment_adjustments SET state=?,credits_removed=?,reviewed_by=?,decision=?,
        decided_at=?,journal_id=?,evidence_id=? WHERE id=?`).run(state,removed,actor,reason.trim(),now(),journalId,requestedEvidence,id);
      return item.get(id);
    };
    if (decision==='reject') return complete('rejected');
    if (kind==='dispute') throw problem(409,'payment_adjustment','Resuelve la disputa o registra un contracargo separado.');
    const order = await ensureOrder(orderId);
    const total = await orderBalance.get(orderId);
    if (!order.transaction_id || total.amount+amount>order.amount_minor) throw problem(409,'payment_adjustment','El importe excede el saldo.');
    const target = (BigInt(total.amount+amount)*BigInt(order.credits)+BigInt(order.amount_minor)-1n)/BigInt(order.amount_minor);
    const remove = Number(target)-total.removed;
    const grantRef = `payment:${orderId}`;
    const funds = await wallet.get(order.user_id);
    const refundable = jobs.commercial
      ? await jobs.commercial.refundable(order.user_id,orderId,remove)
      : funds && !funds.reserved && funds.available>=remove && await purchase.get(order.user_id,grantRef)
        && !await debitActivity.get(order.user_id,grantRef);
    if (!refundable) return complete('requires_review');
    const row = await ledger.manual(actor,{kind:kind==='refund'?'money_refund':'chargeback',source:'demo',
      currency:order.currency,date:limaDay(new Date(now())),amountMinor:amount,reference:order.transaction_id,
      method:paymentMethods[order.method],supplier:order.adapter,description:reason.trim()},'payments:'+id,{demo:true});
    if (remove) await jobs.reversePurchaseInTransaction(order.user_id,remove,id,orderId);
    const done=await complete('approved',remove,row.id);
    await onRefund(done);
    return done;
  }

  async function addFeeRule(actor,data) {
    enabled();
    const {provider,method,currency,effectiveOn,rateBps,fixedMinor,taxBps,additionalMinor} = data;
    if (!knownMethod(provider,method) || currency!=='PEN' || !date(effectiveOn) ||
      !bounded(rateBps,10000) || !bounded(taxBps,10000) || !bounded(fixedMinor,100000000) || !bounded(additionalMinor,100000000)) {
      throw problem(400,'payment_fee','Indica un método simulado, fecha e importes enteros válidos.');
    }
    const id = randomUUID();
    const result = await db.prepare(`INSERT INTO payment_fee_rules
      (id,adapter,method,currency,effective_on,rate_bps,fixed_minor,tax_bps,additional_minor,actor_id)
      VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(adapter,method,currency,effective_on) DO NOTHING`)
      .run(id,provider,method,currency,effectiveOn,rateBps,fixedMinor,taxBps,additionalMinor,actor);
    if (!result.changes) throw problem(409,'payment_fee','Ya existe una versión para esa fecha.');
    return {id};
  }

  async function settle(actor,orderId,data) {
    enabled();
    const order = await ensureOrder(orderId);
    const {date:day,reference,feeMinor,bankMinor} = data;
    if (!order.transaction_id || !date(day) || day<limaDay(new Date(order.recorded_at)) || day>limaDay(new Date(now())) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{2,100}$/.test(reference ?? '') || !bounded(feeMinor,order.amount_minor) ||
      !bounded(bankMinor,100_000_000)) {
      throw problem(400,'payment_settlement','Indica una recarga confirmada, referencia, fecha e importes válidos.');
    }
    const prior = await settlement.get(orderId,reference);
    if (prior) {
      if (prior.order_id===orderId && prior.settlement_ref===reference && prior.settled_on===day &&
          prior.fee_minor===feeMinor && prior.bank_minor===bankMinor) return {id:orderId};
      throw problem(409,'payment_settlement','Ya existe una liquidación o se reutilizó la referencia.');
    }
    const base = {currency:order.currency,date:day,source:'demo',method:paymentMethods[order.method],supplier:order.adapter};
    const fee = feeMinor ? await ledger.manual(actor,{...base,kind:'fee',amountMinor:feeMinor,reference:order.transaction_id,
      description:'Comisión efectivamente cobrada en simulación'},'sim-fee:'+orderId,{demo:true}) : null;
    const bank = bankMinor ? await ledger.manual(actor,{...base,kind:'settlement',amountMinor:bankMinor,reference,
      description:'Abono bancario simulado'},'sim-bank:'+orderId,{demo:true}) : null;
    await db.prepare('INSERT INTO payment_settlements VALUES (?,?,?,?,?,?,?,?)')
      .run(orderId,reference,day,feeMinor,bankMinor,fee?.id??null,bank?.id??null,actor);
    return {id:orderId};
  }

  function scope(f,params) {
    const provider=params.get('provider')||'', method=params.get('method')||'', client=params.get('client')||'';
    if ((provider&&!providers.some(p=>p.id===provider)) || (method&&!Object.hasOwn(paymentMethods,method)) ||
        (client&&!uid.test(client)) || (f.status&&!states.includes(f.status))) {
      throw problem(400,'payment_filters','Revisa proveedor, método, cliente o estado.');
    }
    const period = periodBucket(db.dialect,'o.created_at',f.group);
    const common = `WITH adjustments AS (
      SELECT a.order_id,
        SUM(CASE WHEN a.state='approved' AND a.kind='refund' THEN a.amount_minor ELSE 0 END) AS refunded,
        SUM(CASE WHEN a.state='approved' AND a.kind='chargeback' THEN a.amount_minor ELSE 0 END) AS chargeback,
        MAX(CASE WHEN a.kind='dispute' AND a.state='requested' THEN 1 ELSE 0 END) AS disputed,
        MAX(CASE WHEN a.state='requires_review' THEN 1 ELSE 0 END) AS reviewing,
        MAX(CASE WHEN a.kind='refund' AND a.state='requested' THEN 1 ELSE 0 END) AS refund_pending
      FROM payment_adjustments a JOIN payment_orders o ON o.id=a.order_id
      WHERE o.currency=?1 AND o.created_at>=?2 AND o.created_at<?3 GROUP BY a.order_id
    ), records AS (
      SELECT o.id,o.user_id AS client,o.package_id,o.package_version,o.credits,o.currency,o.amount_minor,o.created_at,
        o.status AS base_status,${period} AS period,COALESCE(s.adapter,'demo') AS adapter,COALESCE(s.method,'demo-card') AS method,
        CASE WHEN COALESCE(a.reviewing,0)>0 THEN 'requires_review' WHEN COALESCE(a.disputed,0)>0 THEN 'in_dispute'
          WHEN COALESCE(a.chargeback,0)>0 THEN 'chargeback' WHEN COALESCE(a.refund_pending,0)>0 THEN 'refund_pending'
          WHEN a.refunded=o.amount_minor THEN 'refunded' WHEN a.refunded>0 THEN 'partially_refunded'
          WHEN o.status='approved' THEN 'confirmed' WHEN o.status='rejected' THEN 'rejected'
          WHEN s.expires_at<=?4 AND s.state IN ('created','pending','authorized','requires_authentication') THEN 'expired'
          ELSE COALESCE(s.state,'pending') END AS state,
        s.reason,t.id AS transaction_id,v.id AS voucher_id,q.estimated_minor AS estimated_fee,
        st.fee_minor AS actual_fee,st.bank_minor,st.settlement_ref,st.settled_on,
        o.amount_minor-COALESCE(st.fee_minor,q.estimated_minor,0)-COALESCE(a.refunded,0)-COALESCE(a.chargeback,0) AS expected_net,
        COALESCE(a.refunded,0) AS refunded,COALESCE(a.chargeback,0) AS chargeback,
        br.amount_minor - st.bank_minor AS bank_difference
      FROM payment_orders o LEFT JOIN payment_checkout_sessions s ON s.order_id=o.id
      LEFT JOIN payment_transactions t ON t.order_id=o.id LEFT JOIN payment_vouchers v ON v.order_id=o.id
      LEFT JOIN payment_fee_quotes q ON q.order_id=o.id LEFT JOIN payment_settlements st ON st.order_id=o.id
      LEFT JOIN control_bank_rows br ON br.reference=st.settlement_ref AND br.currency=o.currency
      LEFT JOIN adjustments a ON a.order_id=o.id
      WHERE o.currency=?1 AND o.created_at>=?2 AND o.created_at<?3
    ), filtered AS (
      SELECT *, bank_minor-expected_net AS difference FROM records
      WHERE (?5='' OR adapter=?5) AND (?6='' OR method=?6) AND (?7='' OR client=?7) AND (?8='' OR state=?8)
        AND (?9='' OR lower(id) LIKE ?10 ESCAPE '!' OR lower(client) LIKE ?10 ESCAPE '!'
          OR lower(COALESCE(transaction_id,'')) LIKE ?10 ESCAPE '!' OR lower(COALESCE(settlement_ref,'')) LIKE ?10 ESCAPE '!')
    )`;
    return {common,bind:[f.currency,f.start,f.end,now(),provider,method,client,f.status,f.search,searchPattern(f.search)]};
  }

  async function report(f,params,page) {
    const {common,bind} = scope(f,params);
    const limit = page ? 31 : 10001;
    const rows = await db.prepare(`${common} SELECT * FROM filtered ORDER BY created_at DESC,id DESC LIMIT ?11 OFFSET ?12`)
      .all(...bind,limit,page?(page-1)*30:0);
    if (!page) return rows;
    const totals = await db.prepare(`${common} SELECT COUNT(*) AS orders,
      COUNT(*) FILTER (WHERE base_status='approved') AS approved,COUNT(*) FILTER (WHERE base_status='rejected') AS rejected,
      COUNT(*) FILTER (WHERE state IN ('created','pending','requires_authentication','authorized','captured')) AS pending,
      COUNT(*) FILTER (WHERE difference<>0 OR bank_difference<>0) AS differences,
      COALESCE(SUM(amount_minor) FILTER (WHERE base_status='approved'),0) AS volume,
      COALESCE(SUM(expected_net) FILTER (WHERE base_status='approved' AND bank_minor IS NULL),0) AS awaiting,
      COALESCE(SUM(estimated_fee) FILTER (WHERE base_status='approved'),0) AS "estimatedFees",COALESCE(SUM(actual_fee),0) AS "actualFees",
      COALESCE(SUM(bank_minor),0) AS bank,COALESCE(SUM(refunded),0) AS refunds,COALESCE(SUM(chargeback),0) AS chargebacks
      FROM filtered`).get(...bind);
    const history=await db.prepare(`${common} SELECT period,COUNT(*) AS orders,
      COALESCE(SUM(amount_minor) FILTER (WHERE base_status='approved'),0) AS volume,COALESCE(SUM(bank_minor),0) AS bank
      FROM filtered GROUP BY period ORDER BY period`).all(...bind);
    const distribution = field => db.prepare(`${common} SELECT ${field} AS label,COUNT(*) AS count,
      COALESCE(SUM(amount_minor) FILTER (WHERE base_status='approved'),0) AS amount FROM filtered GROUP BY ${field} ORDER BY count DESC`).all(...bind);
    return {rows:rows.slice(0,30),next:rows.length>30?page+1:null,totals,history,
      providers:await distribution('adapter'),methods:await distribution('method')};
  }

  async function getProviders() {
    const output=[];
    for (const provider of providers) {
      const last=await db.prepare(`SELECT received_at,state,code FROM payment_delivery_log WHERE adapter=? AND channel='webhook'
        ORDER BY received_at DESC,id DESC LIMIT 1`).get(provider.id);
      const rules=await db.prepare('SELECT effective_on,method,currency,rate_bps,fixed_minor,tax_bps,additional_minor FROM payment_fee_rules WHERE adapter=? ORDER BY effective_on DESC LIMIT 50').all(provider.id);
      output.push({...provider,last:last??null,rules});
    }
    return {providers:output,methods:paymentMethods,refundDays};
  }

  async function activity(f,params,page) {
    const {common,bind}=scope(f,params);
    const unmatched = !f.status&&!f.search&&!params.get('method')&&!params.get('client')&&f.currency==='PEN';
    const channelProvider=params.get('provider')||'';
    const events=await db.prepare(`${common} SELECT l.event_id,l.order_id,l.adapter,l.state,l.code,l.channel,l.received_at
      FROM payment_delivery_log l LEFT JOIN filtered f ON f.id=l.order_id
      WHERE l.received_at>=?2 AND l.received_at<?3 AND (f.id IS NOT NULL OR (?11=1 AND l.order_id IS NULL AND (?12='' OR l.adapter=?12)))
      ORDER BY l.received_at DESC,l.id DESC LIMIT 31 OFFSET ?13`).all(...bind,unmatched?1:0,channelProvider,(page-1)*30);
    const reviews=await db.prepare(`${common} SELECT a.id,a.order_id,a.kind,a.state,a.amount_minor,a.reason,a.decision,a.credits_removed,
      a.evidence_id,a.journal_id,a.created_at,a.decided_at FROM payment_adjustments a JOIN filtered f ON f.id=a.order_id
      ORDER BY a.created_at DESC,a.id DESC LIMIT 31 OFFSET ?11`).all(...bind,(page-1)*30);
    return {events:events.slice(0,30),reviews:reviews.slice(0,30),next:events.length>30||reviews.length>30?page+1:null};
  }

  return {request:createAdjustment,review,addFeeRule,settle,report,getProviders,activity};
}
