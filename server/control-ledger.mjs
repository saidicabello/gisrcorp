import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { appTransaction } from './database.mjs';
import { problem } from './errors.mjs';

const accounts = [
  ['bank','Caja y bancos','asset'], ['clearing','Pasarelas por liquidar','asset'],
  ['credits','Obligaciones por créditos adquiridos','liability'], ['sales','Ingresos por servicios','income'],
  ['tax','Tributos por pagar','liability'], ['fees','Comisiones de pasarela','expense'],
  ['infrastructure','Infraestructura','expense'], ['operations','Gastos administrativos','expense'],
  ['chargebacks','Contracargos','expense'], ['adjustments','Diferencias y ajustes','equity'],
];
export const categories = ['RunPod / GPU','Network Volume','Railway','Objetos','Dominios y DNS','Correo',
  'Comisiones bancarias','Facturación electrónica','Licencias','Publicidad','Personal','Servicios profesionales','Otros'];
const mappings = {
  expense: ['operations','bank'], income: ['bank','sales'], recognition: ['credits','sales'],
  fee: ['fees','clearing'], settlement: ['bank','clearing'],
  money_refund: ['credits','clearing'], chargeback: ['chargebacks','clearing'], adjustment: [],
};
const isoDay = /^\d{4}-\d{2}-\d{2}$/;
const keyPattern = /^[\w:.-]{8,128}$/;

export async function controlSchema(db, file) {
  if (db.dialect !== 'sqlite') return;
  const sql = await readFile(new URL('./postgres/' + file, import.meta.url), 'utf8');
  await db.exec(sql.replaceAll('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS ').replace(/CREATE (UNIQUE )?INDEX /g, (_, unique = '') => 'CREATE '+unique+'INDEX IF NOT EXISTS '));
}

export function textField(value, max, optional = false) {
  if (typeof value === 'string' && value.trim().length <= max && (optional || value.trim().length)) return value.trim();
  throw problem(400,'control_field','Completa los campos requeridos.');
}

export function dateField(value) {
  if (typeof value === 'string' && isoDay.test(value) && value >= '2000-01-01' && value < '2100-01-01') {
    const date = new Date(value);
    if (!Number.isNaN(+date) && date.toISOString().slice(0,10) === value) return value;
  }
  throw problem(400,'control_date','Indica una fecha válida.');
}

export function minor(value, max = 100_000_000_000) {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) throw problem(400,'control_minor','Indica un importe entero positivo en unidades menores.');
  return value;
}

const limaFormatter = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'});

export function limaDay(now = new Date()) {
  return limaFormatter.format(now);
}

export function reportFilters(query) {
  const today = limaDay();
  const period = query.get('period') || 'month';
  const from = Object.assign(Object.create(null), {
    day: today, week: new Date(Date.parse(today) - ((new Date(today).getUTCDay()+6)%7)*86400000).toISOString().slice(0,10),
    month: today.slice(0,7)+'-01', year: today.slice(0,4)+'-01-01',
  })[period];
  const start = dateField(query.get('from') || from || today);
  const end = dateField(query.get('to') || today);
  const currency = query.get('currency') || 'PEN';
  const source = query.get('source') || '';
  const category = query.get('category') || '';
  if (start > end || !['PEN','USD'].includes(currency) || !['','demo','manual','import','estimate'].includes(source) || category.length > 80) {
    throw problem(400,'control_filters','Revisa los filtros del reporte.');
  }
  return { from:start,to:end,currency,source,category,start:start+'T05:00:00.000Z',
    end:new Date(Date.parse(end)+29*3600000).toISOString() };
}

export async function createControlLedger(db) {
  await controlSchema(db,'004_control_ledger.sql');
  const seed = db.prepare('INSERT INTO control_accounts VALUES (?, ?, ?) ON CONFLICT (code) DO NOTHING');
  await appTransaction(db, async () => { for (const account of accounts) await seed.run(...account); });
  const listAccounts = db.prepare('SELECT * FROM control_accounts ORDER BY code');
  const find = db.prepare('SELECT * FROM control_entries WHERE event_key = ?');
  const entryById = db.prepare('SELECT * FROM control_entries WHERE id = ?');
  const insert = db.prepare(`INSERT INTO control_entries
    (id,event_key,occurred_at,recorded_at,actor_id,kind,source,currency,amount_minor,debit,credit,
     reference,description,category,supplier,method,fx_micros,fx_date,fx_origin,reversal_of)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const payment = db.prepare(`SELECT t.id, t.recorded_at, o.amount_minor, o.currency
    FROM payment_transactions t JOIN payment_orders o ON o.id=t.order_id
    WHERE o.id=? AND t.status='approved'`);
  const conditions = "occurred_at >= ? AND occurred_at < ? AND currency = ? AND (?='' OR source=?) AND (?='' OR category=?)";
  const selected = db.prepare(`SELECT * FROM control_entries WHERE ${conditions} ORDER BY occurred_at DESC,id DESC LIMIT ? OFFSET ?`);
  const flows = db.prepare(`SELECT debit, credit, source, SUM(amount_minor) AS amount
    FROM control_entries WHERE ${conditions} GROUP BY debit,credit,source`);
  const daily = db.prepare(`SELECT occurred_at, debit, credit, amount_minor, source FROM control_entries WHERE ${conditions}
    ORDER BY occurred_at ASC,id ASC LIMIT 20001`);
  const refunds = db.prepare(`SELECT COALESCE(SUM(CASE WHEN x.reversal_of IS NOT NULL THEN -x.amount_minor ELSE x.amount_minor END),0) AS amount
    FROM control_entries x LEFT JOIN control_entries original ON original.id=x.reversal_of
    WHERE x.reference=? AND x.currency=? AND COALESCE(original.kind,x.kind) IN (?,?)`);
  const discrepancies = db.prepare(`
    SELECT o.id, t.id AS transaction_id, o.amount_minor, o.status, t.recorded_at,
      CASE WHEN t.id IS NULL THEN 'missing_confirmation' WHEN l.id IS NULL THEN 'missing_entry'
        WHEN l.kind <> 'recharge' OR l.amount_minor <> o.amount_minor OR l.currency <> o.currency THEN 'amount_mismatch'
        WHEN v.id IS NULL THEN 'missing_voucher' ELSE 'missing_credit' END AS issue
    FROM payment_orders o LEFT JOIN payment_transactions t ON t.order_id=o.id AND t.status='approved'
    LEFT JOIN control_entries l ON l.event_key='recharge:' || t.id
    LEFT JOIN payment_vouchers v ON v.transaction_id=t.id
    LEFT JOIN credit_ledger c ON c.user_id=o.user_id AND c.reference='payment:' || o.id AND c.available_delta=o.credits
    WHERE o.status='approved' AND (t.id IS NULL OR l.id IS NULL OR l.kind <> 'recharge' OR l.amount_minor <> o.amount_minor
       OR l.currency <> o.currency OR v.id IS NULL OR c.reference IS NULL)
    ORDER BY o.created_at DESC,o.id LIMIT 200`);

  async function post(x) {
    if (!db.isTransaction) throw new Error('El asiento requiere una transacción.');
    const existing = await find.get(x.key);
    if (existing) {
      if (existing.amount_minor !== x.amount || existing.currency !== x.currency || existing.description !== x.description ||
          existing.reference !== x.reference || existing.debit !== x.debit || existing.credit !== x.credit || existing.kind !== x.kind ||
          existing.category !== x.category || existing.supplier !== x.supplier || existing.method !== x.method ||
          existing.fx_micros !== (x.fx?.micros ?? null) || existing.fx_date !== (x.fx?.date ?? null) ||
          existing.fx_origin !== (x.fx?.origin ?? null) || existing.source !== x.source ||
          existing.occurred_at !== x.when || existing.reversal_of !== (x.reversal ?? null)) {
        throw problem(409,'control_idempotency','La referencia ya identifica otra operación.');
      }
      return existing;
    }
    const id = randomUUID();
    await insert.run(id,x.key,x.when,new Date().toISOString(),x.actor ?? null,x.kind,x.source,x.currency,x.amount,x.debit,x.credit,
      x.reference,x.description,x.category,x.supplier,x.method,x.fx?.micros ?? null,x.fx?.date ?? null,x.fx?.origin ?? null,x.reversal ?? null);
    return entryById.get(id);
  }

  function inputEntry(actor, data, key) {
    if (typeof key !== 'string' || !keyPattern.test(key)) throw problem(400,'control_idempotency','Incluye una clave de idempotencia.');
    const { kind, currency, source = 'manual' } = data;
    if (!Object.hasOwn(mappings,kind) || !['PEN','USD'].includes(currency) || !['manual','estimate','import'].includes(source)) {
      throw problem(400,'control_entry','Tipo, moneda u origen inválidos.');
    }
    const [debit,credit] = kind === 'adjustment'
      ? [textField(data.debit,40),textField(data.credit,40)]
      : kind === 'expense' && categories.slice(0,6).includes(data.category) ? ['infrastructure','bank'] : mappings[kind];
    if (debit === credit) throw problem(400,'control_accounts','El debe y el haber requieren cuentas diferentes.');
    const fx = data.fx && { micros:minor(data.fx.micros,100_000_000),date:dateField(data.fx.date),origin:textField(data.fx.origin,120) };
    if (fx && currency !== 'USD') throw problem(400,'control_fx','El tipo de cambio se registra solo para USD.');
    return { actor,key:`manual:${actor}:${key}`,kind,currency,source,debit,credit,fx,
      when:dateField(data.date)+'T05:00:00.000Z',amount:minor(data.amountMinor),
      reference:textField(data.reference,128),description:textField(data.description,240),category:textField(data.category ?? '',80,true),
      supplier:textField(data.supplier ?? '',120,true),method:textField(data.method ?? '',80,true) };
  }

  const binds = f => [f.start,f.end,f.currency,f.source,f.source,f.category,f.category];
  return {
    accounts: () => listAccounts.all(),
    async addAccount(data) {
      if (!/^[a-z][a-z0-9_]{2,30}$/.test(data.code ?? '') ||
          !['asset','liability','income','expense','equity'].includes(data.kind)) {
        throw problem(400,'control_accounts','Indica un código y una clase válidos.');
      }
      if (!(await seed.run(data.code,textField(data.label,100),data.kind)).changes) {
        throw problem(409,'control_accounts','El código de cuenta ya existe.');
      }
    },
    async recharge(orderId) {
      const row = await payment.get(orderId);
      if (!row) throw new Error('Falta la confirmación de recarga.');
      return post({key:'recharge:'+row.id,when:row.recorded_at,kind:'recharge',source:'demo',currency:row.currency,
        amount:row.amount_minor,debit:'clearing',credit:'credits',reference:row.id,description:'Recarga confirmada de demostración',
        category:'Recargas',supplier:'',method:'Pasarela demo'});
    },
    manual: async (actor,data,key) => {
      const entry = inputEntry(actor,data,key);
      if (entry.kind === 'adjustment') {
        const codes = new Set((await listAccounts.all()).map(row => row.code));
        if (!codes.has(entry.debit) || !codes.has(entry.credit)) throw problem(400,'control_accounts','Elige cuentas del catálogo.');
      }
      const existing = await find.get(entry.key);
      if (!existing && ['recognition','money_refund','chargeback'].includes(entry.kind)) {
        const original = await find.get('recharge:'+entry.reference);
        if (!original || original.currency !== entry.currency || (await find.get('reverse:'+original.id))) {
          throw problem(409,'control_original','Indica una recarga vigente en la misma moneda.');
        }
        const needsLiability = entry.kind !== 'chargeback';
        const needsReimbursable = entry.kind !== 'recognition';
        const totalTaken = (async (a,b)=>(await refunds.get(entry.reference,entry.currency,a,b)).amount);
        if ((needsLiability && (await totalTaken('recognition','money_refund'))+entry.amount>original.amount_minor) ||
            (needsReimbursable && (await totalTaken('chargeback','money_refund'))+entry.amount>original.amount_minor)) {
          throw problem(409,'control_amount','El importe excede el saldo de la recarga para esta operación.');
        }
      }
      return post(entry);
    },
    async reverse(actor,id,data) {
      const original = await entryById.get(id);
      if (!original || original.reversal_of || original.kind === 'recharge') throw problem(404,'control_entry','Asiento original no disponible.');
      return post({key:'reverse:'+id,actor,when:dateField(data.date)+'T05:00:00.000Z',kind:'reversal',
        source:original.source,currency:original.currency,amount:original.amount_minor,debit:original.credit,credit:original.debit,
        reference:original.reference,description:textField(data.reason,240),category:original.category,supplier:original.supplier,
        method:original.method,fx:original.fx_micros ? {micros:original.fx_micros,date:original.fx_date,origin:original.fx_origin} : null,reversal:id});
    },
    discrepancies: () => discrepancies.all(),
    entries: (f,limit,offset=0) => selected.all(...binds(f),limit,offset),
    flows: f => flows.all(...binds(f)),
    daily: f => daily.all(...binds(f)),
  };
}
