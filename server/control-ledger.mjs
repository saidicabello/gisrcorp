import { paymentMethods } from './payment-adapters.mjs';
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

export function periodBucket(dialect, column, grain, milliseconds = false) {
  if (dialect === 'postgres') {
    const utc = milliseconds ? `to_timestamp(${column}/1000.0)` : `${column}::timestamptz`;
    const local = `(${utc} AT TIME ZONE 'America/Lima')`;
    if (grain === 'week') return `to_char(date_trunc('week',${local}),'YYYY-MM-DD')`;
    return `to_char(${local},'${grain === 'year' ? 'YYYY' : grain === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD'}')`;
  }
  const local = milliseconds ? `datetime(${column}/1000,'unixepoch','-5 hours')` : `datetime(${column},'-5 hours')`;
  if (grain === 'week') return `date(${local},'-6 days','weekday 1')`;
  return `strftime('${grain === 'year' ? '%Y' : grain === 'month' ? '%Y-%m' : '%Y-%m-%d'}',${local})`;
}

export function pageNumber(query, key = 'page') {
  const page = Number(query.get(key) || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw problem(400,'control_page','Página inválida.');
  return page;
}

export function searchPattern(value) {
  if (typeof value !== 'string' || value.length > 100) throw problem(400,'control_search','La búsqueda es demasiado extensa.');
  return '%' + value.trim().toLowerCase().replace(/[!%_]/g, char => '!' + char) + '%';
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
  const kind = query.get('kind') || '';
  const search = (query.get('q') || '').trim();
  const status = query.get('status') || '';
  if (start > end || !['PEN','USD'].includes(currency) || !['','demo','manual','import','estimate'].includes(source) || category.length > 80) {
    throw problem(400,'control_filters','Revisa los filtros del reporte.');
  }
  if (kind && !['recharge','reversal',...Object.keys(mappings)].includes(kind)) throw problem(400,'control_filters','Tipo de asiento inválido.');
  let group = query.get('group') || (period === 'year' ? 'month' : 'day');
  if (!['day','week','month','year'].includes(group)) throw problem(400,'control_filters','Agrupación inválida.');
  const days = (Date.parse(end) - Date.parse(start))/86400000;
  if ((group === 'day' && days > 400) || (group === 'week' && days > 2100)) group = 'month';
  if (group === 'month' && days > 12000) group = 'year';
  return { from:start,to:end,currency,source,category,kind,search,pattern:searchPattern(search),status,group,start:start+'T05:00:00.000Z',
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
  const payment = db.prepare(`SELECT t.id, t.recorded_at, o.amount_minor, o.currency, s.method, s.adapter
    FROM payment_transactions t JOIN payment_orders o ON o.id=t.order_id
    LEFT JOIN payment_checkout_sessions s ON s.order_id=o.id
    WHERE o.id=? AND t.status='approved'`);
  const conditions = `e.occurred_at >= ? AND e.occurred_at < ? AND e.currency = ? AND (?='' OR e.source=?) AND (?='' OR e.category=?)
    AND (?='' OR e.kind=?) AND (?='' OR LOWER(e.reference || ' ' || e.description || ' ' || e.supplier || ' ' || e.id) LIKE ? ESCAPE '!')`;
  let selected;
  const selectEntries = () => selected ??= db.prepare(`SELECT e.*,d.label AS debit_label,c.label AS credit_label,
    CASE WHEN EXISTS(SELECT 1 FROM control_documents x WHERE x.entry_id=e.id) THEN 1 ELSE 0 END AS has_document,
    (SELECT r.id FROM control_entries r WHERE r.reversal_of=e.id) AS reversed_by
    FROM control_entries e JOIN control_accounts d ON d.code=e.debit JOIN control_accounts c ON c.code=e.credit
    WHERE ${conditions} ORDER BY e.occurred_at DESC,e.id DESC LIMIT ? OFFSET ?`);
  const flows = db.prepare(`SELECT e.debit,e.credit,e.source,COALESCE(o.kind,e.kind) AS original_kind,
    e.kind,e.method,e.category,e.supplier, SUM(e.amount_minor) AS amount
    FROM control_entries e LEFT JOIN control_entries o ON o.id=e.reversal_of WHERE ${conditions}
    GROUP BY e.debit,e.credit,e.source,COALESCE(o.kind,e.kind),e.kind,e.method,e.category,e.supplier`);
  const series = grain => db.prepare(`SELECT ${periodBucket(db.dialect,'e.occurred_at',grain)} AS period,
    d.kind AS debit_kind,c.kind AS credit_kind,e.debit,e.credit,e.kind,e.source,e.category,
    SUM(e.amount_minor) AS amount FROM control_entries e JOIN control_accounts d ON d.code=e.debit
    JOIN control_accounts c ON c.code=e.credit WHERE ${conditions}
    GROUP BY period,d.kind,c.kind,e.debit,e.credit,e.kind,e.source,e.category ORDER BY period`);
  const refunds = db.prepare(`SELECT COALESCE(SUM(CASE WHEN x.reversal_of IS NOT NULL THEN -x.amount_minor ELSE x.amount_minor END),0) AS amount
    FROM control_entries x LEFT JOIN control_entries original ON original.id=x.reversal_of
    WHERE x.reference=? AND x.currency=? AND COALESCE(original.kind,x.kind) IN (?,?) AND (?='' OR COALESCE(original.debit,x.debit)=?)`);
  const discrepancies = db.prepare(`
    SELECT o.id, t.id AS transaction_id, o.amount_minor, o.status, t.recorded_at,
      CASE WHEN t.id IS NULL THEN 'missing_confirmation' WHEN l.id IS NULL THEN 'missing_entry'
        WHEN l.kind <> 'recharge' OR l.amount_minor <> o.amount_minor OR l.currency <> o.currency THEN 'amount_mismatch'
        WHEN v.id IS NULL THEN 'missing_voucher' ELSE 'missing_credit' END AS issue
    FROM payment_orders o LEFT JOIN payment_transactions t ON t.order_id=o.id AND t.status='approved'
    LEFT JOIN control_entries l ON l.event_key='recharge:' || t.id
    LEFT JOIN payment_vouchers v ON v.transaction_id=t.id
    LEFT JOIN credit_ledger c ON c.user_id=o.user_id AND c.reference='payment:' || o.id AND c.available_delta=o.credits
    WHERE o.status='approved' AND o.currency=? AND COALESCE(t.recorded_at,o.created_at)>=? AND COALESCE(t.recorded_at,o.created_at)<?
       AND (t.id IS NULL OR l.id IS NULL OR l.kind <> 'recharge' OR l.amount_minor <> o.amount_minor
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

  function inputEntry(actor, data, key, allowDemo) {
    if (typeof key !== 'string' || !keyPattern.test(key)) throw problem(400,'control_idempotency','Incluye una clave de idempotencia.');
    const { kind, currency, source = 'manual' } = data;
    if (!Object.hasOwn(mappings,kind) || !['PEN','USD'].includes(currency) || !['manual','estimate','import',...(allowDemo?['demo']:[])].includes(source)) {
      throw problem(400,'control_entry','Tipo, moneda u origen inválidos.');
    }
    const [debit,credit] = kind === 'adjustment'
      ? [textField(data.debit,40),textField(data.credit,40)]
      : kind === 'expense' && categories.slice(0,6).includes(data.category) ? ['infrastructure','bank']
        : allowDemo && kind==='chargeback' ? ['credits','clearing'] : mappings[kind];
    if (debit === credit) throw problem(400,'control_accounts','El debe y el haber requieren cuentas diferentes.');
    const fx = data.fx && { micros:minor(data.fx.micros,100_000_000),date:dateField(data.fx.date),origin:textField(data.fx.origin,120) };
    if (fx && currency !== 'USD') throw problem(400,'control_fx','El tipo de cambio se registra solo para USD.');
    return { actor,key:`manual:${actor}:${key}`,kind,currency,source,debit,credit,fx,
      when:dateField(data.date)+'T05:00:00.000Z',amount:minor(data.amountMinor),
      reference:textField(data.reference,128),description:textField(data.description,240),category:textField(data.category ?? '',80,true),
      supplier:textField(data.supplier ?? '',120,true),method:textField(data.method ?? '',80,true) };
  }

  const binds = f => [f.start,f.end,f.currency,f.source,f.source,f.category,f.category,f.kind ?? '',f.kind ?? '',f.search ?? '',f.pattern ?? '%'];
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
        category:'Recargas',supplier:row.adapter??'',method:paymentMethods[row.method]??'Pasarela demo'});
    },
    manual: async (actor,data,key,{demo=false}={}) => {
      const entry = inputEntry(actor,data,key,demo);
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
        const needsLiability = entry.debit === 'credits' || entry.kind==='recognition';
        const needsReimbursable = entry.kind !== 'recognition';
        const totalTaken = async (a,b,liability='')=>(await refunds.get(entry.reference,entry.currency,a,b,liability,liability)).amount;
        if ((needsLiability && (await totalTaken('recognition','money_refund'))+
              (await totalTaken('chargeback','chargeback','credits'))+entry.amount>original.amount_minor) ||
            (needsReimbursable && (await totalTaken('chargeback','money_refund'))+entry.amount>original.amount_minor)) {
          throw problem(409,'control_amount','El importe excede el saldo de la recarga para esta operación.');
        }
      }
      return post(entry);
    },
    async reverse(actor,id,data) {
      const original = await entryById.get(id);
      if (!original || original.reversal_of || original.kind === 'recharge' || /^manual:[^:]+:(payments:|sim-fee:|sim-bank:)/.test(original.event_key)) throw problem(404,'control_entry','Asiento original no disponible.');
      return post({key:'reverse:'+id,actor,when:dateField(data.date)+'T05:00:00.000Z',kind:'reversal',
        source:original.source,currency:original.currency,amount:original.amount_minor,debit:original.credit,credit:original.debit,
        reference:original.reference,description:textField(data.reason,240),category:original.category,supplier:original.supplier,
        method:original.method,fx:original.fx_micros ? {micros:original.fx_micros,date:original.fx_date,origin:original.fx_origin} : null,reversal:id});
    },
    discrepancies: f => discrepancies.all(f.currency,f.start,f.end),
    entries: (f,limit,offset=0) => selectEntries().all(...binds(f),limit,offset),
    flows: f => flows.all(...binds(f)),
    series: f => series(f.group ?? 'day').all(...binds(f)),
  };
}
