import { createHash, randomUUID } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { controlSchema, dateField, limaDay, minor, textField } from './control-ledger.mjs';
import { problem } from './errors.mjs';

const amountLimit = 100_000_000_000;
const validCurrency = c => {
  if (!['PEN','USD'].includes(c)) throw problem(400,'control_currency','Moneda no admitida.');
  return c;
};
const bounded = (value,max=amountLimit) => value === 0 ? 0 : minor(value,max);
const signed = value => Math.sign(value)*minor(Math.abs(value));
const round = (numerator,denom) => Number((numerator + denom/2n)/denom);

export async function createControlOperations(db,ledger) {
  await controlSchema(db,'006_control_operations.sql');
  const filters = f => [f.start,f.end,f.currency];
  const payments = db.prepare(`SELECT o.id,o.amount_minor,o.currency,o.status,o.created_at,t.id AS transaction_id
    FROM payment_orders o LEFT JOIN payment_transactions t ON t.order_id=o.id
    WHERE o.created_at>=? AND o.created_at<? AND o.currency=? ORDER BY o.created_at DESC,o.id LIMIT 100`);
  const paymentTotals = db.prepare(`SELECT status,COUNT(*) AS count,SUM(amount_minor) AS total FROM payment_orders
    WHERE created_at>=? AND created_at<? AND currency=? GROUP BY status`);
  const creditTotals = db.prepare(`SELECT COALESCE(SUM(available),0) AS available,COALESCE(SUM(reserved),0) AS reserved FROM wallets`);
  const creditRows = db.prepare(`SELECT kind,COUNT(*) AS count,SUM(available_delta) AS available_delta,SUM(reserved_delta) AS reserved_delta
    FROM credit_ledger WHERE created_at>=? AND created_at<? GROUP BY kind ORDER BY kind`);
  const clients = db.prepare(`SELECT u.id,u.created_at,u.verified_at,COALESCE(w.available,0) AS available,
    COALESCE(w.reserved,0) AS reserved,(SELECT COUNT(*) FROM payment_orders p WHERE p.user_id=u.id AND p.status='approved') AS recharges,
    (SELECT COUNT(*) FROM privacy_requests r WHERE r.user_id=u.id) AS requests
    FROM users u LEFT JOIN wallets w ON w.user_id=u.id WHERE u.role='customer' ORDER BY u.created_at DESC,u.id LIMIT 100`);
  const voucherList = db.prepare(`SELECT v.id,o.amount_minor,o.currency,t.recorded_at,
    (SELECT m.status FROM transactional_mail m WHERE m.event_key='recharge:' || v.id) AS mail_status
    FROM payment_vouchers v JOIN payment_orders o ON o.id=v.order_id JOIN payment_transactions t ON t.id=v.transaction_id
    WHERE t.recorded_at>=? AND t.recorded_at<? AND o.currency=? ORDER BY t.recorded_at DESC,v.id LIMIT 100`);
  const voucherPdf = db.prepare('SELECT pdf FROM payment_vouchers WHERE id=?');
  const documentPdf = db.prepare('SELECT filename,pdf FROM control_documents WHERE entry_id=?');
  const attach = db.prepare('INSERT INTO control_documents VALUES (?,?,?) ON CONFLICT(entry_id) DO NOTHING');

  const bankRows = db.prepare(`SELECT b.movement_date,b.reference,b.amount_minor,
    COALESCE((SELECT SUM(CASE WHEN l.debit='bank' THEN l.amount_minor ELSE -l.amount_minor END) FROM control_entries l
      WHERE l.reference=b.reference AND l.currency=b.currency AND (l.debit='bank' OR l.credit='bank')),0) AS posted_minor
    FROM control_bank_rows b WHERE b.movement_date>=? AND b.movement_date<=? AND b.currency=?
    ORDER BY b.movement_date DESC,b.reference LIMIT 200`);
  const importHeader = db.prepare('INSERT INTO control_imports VALUES (?,?,?,?) ON CONFLICT(digest) DO NOTHING');
  const importRow = db.prepare(`INSERT INTO control_bank_rows VALUES (?,?,?,?,?,?) ON CONFLICT(currency,reference) DO NOTHING`);
  const existingBank = db.prepare('SELECT movement_date,amount_minor FROM control_bank_rows WHERE currency=? AND reference=?');

  const taxRules = db.prepare('SELECT * FROM control_tax_rules ORDER BY effective_on DESC');
  const addRule = db.prepare('INSERT INTO control_tax_rules VALUES (?,?,?,?,?,?) ON CONFLICT(effective_on) DO NOTHING');
  const taxEntries = db.prepare(`SELECT x.occurred_at AS applied_at, x.occurred_at, x.kind,x.amount_minor,1 AS sign, r.occurred_at AS recharge_at
    FROM control_entries x LEFT JOIN control_entries r ON r.event_key='recharge:' || x.reference AND r.currency=x.currency
    WHERE x.kind IN ('recharge','recognition','income') AND x.currency=? AND x.occurred_at>=? AND x.occurred_at<?
    UNION ALL
    SELECT a.occurred_at,b.occurred_at,b.kind,a.amount_minor,-1 AS sign,r.occurred_at AS recharge_at
    FROM control_entries a JOIN control_entries b ON b.id=a.reversal_of
    LEFT JOIN control_entries r ON r.event_key='recharge:' || b.reference AND r.currency=b.currency
    WHERE b.kind IN ('recharge','recognition','income') AND a.currency=? AND a.occurred_at>=? AND a.occurred_at<?`);
  const taxAdjustments = db.prepare('SELECT * FROM control_tax_adjustments WHERE currency=? AND day>=? AND day<=? ORDER BY day');
  const addTaxAdjustment = db.prepare('INSERT INTO control_tax_adjustments VALUES (?,?,?,?,?,?) ON CONFLICT(reference) DO NOTHING');
  const jobCosts = db.prepare(`SELECT c.*,j.seconds,j.aspect,j.width,j.height,j.status,j.attempt_count
    FROM control_costs c JOIN generation_jobs j ON j.id=c.job_id WHERE c.currency=? AND j.created_at>=? AND j.created_at<?
    ORDER BY j.created_at DESC,j.id LIMIT 1000`);
  const pendingCosts = db.prepare(`SELECT j.id,j.seconds,j.aspect,j.status FROM generation_jobs j
    WHERE j.status IN ('completed','failed','cancelled') AND NOT EXISTS (SELECT 1 FROM control_costs c WHERE c.job_id=j.id)
    ORDER BY j.created_at DESC,j.id LIMIT 100`);
  const addCost = db.prepare('INSERT INTO control_costs VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(job_id) DO NOTHING');
  const job = db.prepare("SELECT id FROM generation_jobs WHERE id=? AND status IN ('completed','failed','cancelled')");

  async function overview(f) {
    const grouped = await ledger.flows(f);
    const rows = f.source ? grouped : grouped.filter(row=>row.source!=='estimate');
    const names = new Map((await ledger.accounts()).map(row => [row.code,row.kind]));
    const net = (predicate) => rows.reduce((total,row) => total + row.amount*(Number(predicate(row.debit))-Number(predicate(row.credit))),0);
    const income = -net(code => names.get(code)==='income');
    const expense = net(code => names.get(code)==='expense');
    const moneyPending = -net(code => code==='credits');
    const bank = net(code => code==='bank');
    const confirmed = rows.filter(row => row.debit==='clearing' && row.credit==='credits').reduce((a,row)=>a+row.amount,0)
      - rows.filter(row => row.credit==='clearing' && row.debit==='credits').reduce((a,row)=>a+row.amount,0);
    const byDay = new Map();
    const values = await ledger.daily(f);
    for (const row of values.slice(0,20000)) {
      if (!f.source && row.source==='estimate') continue;
      const day = limaDay(new Date(row.occurred_at));
      if (!byDay.has(day)) byDay.set(day,{day,income:0,expense:0});
      const current = byDay.get(day);
      current.income += row.amount_minor*(Number(names.get(row.credit)==='income')-Number(names.get(row.debit)==='income'));
      current.expense += row.amount_minor*(Number(names.get(row.debit)==='expense')-Number(names.get(row.credit)==='expense'));
    }
    return {income,expense,result:income-expense,bank,confirmed,moneyPending,chart:[...byDay.values()],
      chartTruncated:values.length>20000,credits:await creditTotals.get(),orders:await paymentTotals.all(...filters(f))};
  }

  function previewCsv(text,currency) {
    validCurrency(currency);
    textField(text,12000);
    let rows;
    try { rows=parse(text,{bom:true,skip_empty_lines:true,trim:true}); }
    catch { throw problem(400,'control_csv','El CSV contiene filas o comillas inválidas.'); }
    if (rows.length<2 || rows.length>101 || rows.shift().join(',')!=='fecha,referencia,importe_menor') {
      throw problem(400,'control_csv','Usa las columnas fecha, referencia e importe_menor y un máximo de 100 movimientos.');
    }
    const refs = new Set();
    const parsed = rows.map(([day,ref,value]) => {
      if (!/^-?[1-9]\d{0,11}$/.test(value) || refs.has(ref)) throw problem(400,'control_csv','Hay importes inválidos o referencias duplicadas.');
      refs.add(ref);
      return {day:dateField(day),reference:textField(ref,128),amount:signed(Number(value))};
    });
    const digest = createHash('sha256').update(JSON.stringify([currency,parsed])).digest('hex');
    return {digest,currency,rows:parsed};
  }

  async function importCsv(actor,{csv,currency,digest}) {
    const data = previewCsv(csv,currency);
    if (digest!==data.digest) throw problem(409,'control_csv','Vuelve a generar la previsualización.');
    if (!(await importHeader.run(digest,currency,new Date().toISOString(),actor)).changes) return {duplicate:true,inserted:0};
    let inserted=0;
    for (const row of data.rows) {
      const found=await existingBank.get(currency,row.reference);
      if (found && (found.amount_minor!==row.amount || found.movement_date!==row.day)) throw problem(409,'control_csv','Una referencia ya tiene datos diferentes.');
      inserted+=(await importRow.run(randomUUID(),digest,row.day,row.reference,row.amount,currency)).changes;
    }
    return {duplicate:false,inserted};
  }

  async function tax(f) {
    const rules = await taxRules.all();
    const entries = await taxEntries.all(f.currency,f.start,f.end,f.currency,f.start,f.end);
    let base=0,output=0,unclassified=0;
    for (const entry of entries) {
      const rule = rules.find(r=>r.effective_on<=limaDay(new Date(entry.occurred_at)));
      if (!rule) { unclassified++; continue; }
      const advanceRule=entry.recharge_at && rules.find(r=>r.effective_on<=limaDay(new Date(entry.recharge_at)));
      const basis=advanceRule?.basis ?? rule.basis;
      if (entry.kind!=='income' && (entry.kind==='recharge') !== (basis==='advance')) continue;
      const taxAmount = rule.classification==='taxable' ? round(BigInt(entry.amount_minor)*BigInt(rule.rate_bps),BigInt(rule.inclusive?10000+rule.rate_bps:10000)) : 0;
      base+=entry.sign*(entry.amount_minor-(rule.inclusive?taxAmount:0));
      output+=entry.sign*taxAmount;
    }
    const adjustments=await taxAdjustments.all(f.currency,f.from,f.to);
    return {rules,base,output,unclassified,adjustments,estimate:output+adjustments.reduce((a,x)=>a+x.adjustment_minor,0)};
  }

  async function costs(f) {
    const rows=(await jobCosts.all(f.currency,Date.parse(f.start),Date.parse(f.end))).map(r=>{
      const active = r.preparation_ms+r.inference_ms+r.transfer_ms;
      const direct = round(BigInt(r.hourly_minor)*BigInt(active),3600000n)+r.storage_minor+r.fee_minor;
      const allocated = round(BigInt(r.hourly_minor)*BigInt(r.idle_ms),3600000n)+r.allocated_minor;
      const durationCost = round(BigInt(direct+allocated),BigInt(r.seconds));
      return {...r,direct,allocated,total:direct+allocated,per_second:durationCost,
        margin:r.paid_minor===null?null:r.paid_minor-direct, utilization_bps:active+r.idle_ms ? round(BigInt(active)*10000n,BigInt(active+r.idle_ms)) : null};
    });
    const byModel = new Map();
    const totals = {successful:0,failed:0,seconds:0,direct:0,allocated:0,knownMargin:0,priced:0};
    for (const row of rows) {
      const key = JSON.stringify([row.model,row.gpu,row.seconds,row.basis]);
      const group = byModel.get(key) ?? {model:row.model,gpu:row.gpu,seconds:row.seconds,basis:row.basis,count:0,cost:0};
      group.cost+=row.total; group.count++;
      byModel.set(key,group);
      if (row.status==='completed') { totals.successful++; totals.seconds+=row.seconds; }
      if (row.status==='failed') totals.failed+=row.total;
      totals.direct+=row.direct; totals.allocated+=row.allocated;
      if (row.margin!==null && row.status==='completed') { totals.priced++; totals.knownMargin+=row.margin; }
    }
    totals.breakEven = totals.knownMargin>0 ? Number((BigInt(totals.allocated)*BigInt(totals.priced)+BigInt(totals.knownMargin)-1n)/BigInt(totals.knownMargin)) : null;
    return {rows,totals,groups:[...byModel.values()],pending:await pendingCosts.all()};
  }

  return {
    overview, payments: f => payments.all(...filters(f)), vouchers: f => voucherList.all(...filters(f)),
    clients: () => clients.all(), creditMovements: f => creditRows.all(Date.parse(f.start),Date.parse(f.end)),
    async recon(f) {
      return {payments:(await ledger.discrepancies()).filter(row=>!row.recorded_at || (row.recorded_at>=f.start && row.recorded_at<f.end && f.currency==='PEN')),
        bank:(await bankRows.all(f.from,f.to,f.currency)).map(r=>({...r,difference:r.amount_minor-r.posted_minor}))};
    },
    previewCsv,importCsv, tax,costs,
    voucherPdf: id=>voucherPdf.get(id), documentPdf: id=>documentPdf.get(id),
    async attach(id,buffer) {
      if (buffer.length<5 || buffer.subarray(0,5).toString()!=='%PDF-') throw problem(400,'control_pdf','Selecciona un PDF válido.');
      if (!(await attach.run(id,'justificante.pdf',buffer)).changes) throw problem(409,'control_pdf','El asiento ya tiene un justificante.');
    },
    async taxRule(data) {
      if (!['advance','recognition'].includes(data.basis) || !['taxable','exempt','other'].includes(data.classification) || typeof data.inclusive!=='boolean') {
        throw problem(400,'control_tax','Selecciona el supuesto tributario.');
      }
      if (!(await addRule.run(dateField(data.date),bounded(data.rate,10000),data.basis,data.classification,Number(data.inclusive),textField(data.reason,240))).changes) {
        throw problem(409,'control_tax','Ya existe una regla para esa fecha.');
      }
    },
    async taxAdjustment(data) {
      const doc=data.documentEntry || null;
      const adjustment=signed(data.amountMinor);
      if (adjustment<0 && (!doc || !await documentPdf.get(doc))) throw problem(400,'control_tax','El crédito fiscal requiere un justificante.');
      if (!(await addTaxAdjustment.run(textField(data.reference,128),dateField(data.date),validCurrency(data.currency),
        adjustment,textField(data.reason,240),doc)).changes) throw problem(409,'control_tax','El ajuste ya existe.');
    },
    async cost(data) {
      if (!['estimated','measured','invoiced'].includes(data.basis) || !await job.get(data.jobId)) throw problem(400,'control_cost','Elige un trabajo terminado y una fuente.');
      if (!(await addCost.run(data.jobId,textField(data.gpu,80),textField(data.model,100),textField(data.workflow,100),data.basis,
        validCurrency(data.currency),bounded(data.hourlyMinor),...['preparationMs','inferenceMs','transferMs','idleMs'].map(key=>bounded(data[key],86400000)),
        ...['storageMinor','feeMinor','allocatedMinor'].map(key=>bounded(data[key])),data.paidMinor===null?null:bounded(data.paidMinor))).changes) {
        throw problem(409,'control_cost','El trabajo ya tiene un registro de costo.');
      }
    },
  };
}
