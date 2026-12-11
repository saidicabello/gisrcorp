import { randomUUID } from 'node:crypto';
import { appTransaction } from './database.mjs';
import { dateField, limaDay, minor } from './control-ledger.mjs';
import { billingText } from './billing-config.mjs';
import { isInteger, rmtScenario, scenarioRule } from './billing-tax.mjs';
import { problem } from './errors.mjs';

export const expenseCategories=['RunPod GPU','Network Volumes','Railway','Almacenamiento de videos','Dominios','Correo transaccional',
  'Servicios de inteligencia artificial','Suscripciones de desarrollo','Comisiones de pasarelas','Comisiones bancarias',
  'Publicidad','Facturación electrónica','Equipos informáticos','Licencias','Servicios profesionales','Personal','Otros gastos empresariales'];
const taxKinds=['net_income','advance_paid','vat_paid','vat_opening_credit','rmt_adjustment','loss_validated','cash_operating_reserve'];
const states=['pending','requires_review','prepared','simulated_accepted','simulated_rejected','technical_error'];
export function createBillingReports(db,billing,ops,clock=Date.now) {
  const now=()=>new Date(clock());
  const selectEntry=db.prepare('SELECT id,currency,amount_minor,source FROM control_entries WHERE id=?');
  const evidence=db.prepare('SELECT entry_id FROM control_documents WHERE entry_id=?');
  async function issuer(id) {
    if (!id||!await billing.config.issuer(id)) throw problem(404,'billing_issuer','Selecciona un emisor registrado.');
    return id;
  }

  async function expense(actor,data) {
    const issuerId=await issuer(data.issuerId);
    const {currency,category,basis,treatment,origin,scope,evidenceId,entryId}=data;
    const credit=data.fiscalCreditMinor??0;
    minor(data.amountMinor);
    if (!['PEN','USD'].includes(currency)||!expenseCategories.includes(category)||!['paid','accrued','estimated'].includes(basis)||
       !['deductible','non_deductible','asset','unclassified'].includes(treatment)||!['local','foreign'].includes(origin)||
       !['business','personal'].includes(scope)||!isInteger(credit,0,data.amountMinor)) throw problem(400,'billing_expense','Revisa moneda, categoría, tratamiento e importes.');
    if (evidenceId&&!await evidence.get(evidenceId)) throw problem(400,'billing_evidence','Adjunta un justificante privado en el libro.');
    if ((credit||treatment==='deductible')&&(!evidenceId||origin==='foreign'||scope==='personal'||basis==='estimated')) {
      throw problem(409,'billing_expense_review','El tratamiento propuesto requiere sustento y revisión adicional.');
    }
    if (credit&&currency!=='PEN') throw problem(400,'billing_expense','El crédito fiscal se registra sustentado en PEN.');
    if (entryId) {
      const entry=await selectEntry.get(entryId);
      if (!entry||entry.currency!==currency||entry.amount_minor!==data.amountMinor||entry.source==='estimate'&&basis!=='estimated') {
        throw problem(409,'billing_entry','El asiento no coincide con la clasificación de gasto.');
      }
    }
    const id=randomUUID(), cause=billingText(data.note,400,true);
    const record=await db.prepare(`INSERT INTO billing_expenses VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(entry_id) DO NOTHING`)
      .run(id,issuerId,entryId||null,evidenceId||null,dateField(data.day),currency,category,basis,treatment,origin,scope,
        data.amountMinor,credit,billing.sealExpense(id,cause),actor);
    if (!record.changes) throw problem(409,'billing_expense','El asiento ya tiene clasificación registrada.');
    return {id};
  }
  async function movement(actor,data) {
    const issuerId=await issuer(data.issuerId);
    if (!taxKinds.includes(data.kind)||!isInteger(data.amountMinor,data.kind==='rmt_adjustment'?-1_000_000_000_000:0)||!data.amountMinor) {
      throw problem(400,'billing_movement','Revisa el tipo y el importe de la referencia tributaria.');
    }
    const ref=billingText(data.reference,120);
    if (!/^[A-Za-z0-9._:/-]+$/.test(ref)) throw problem(400,'billing_movement','Usa una referencia sin datos personales.');
    const id=randomUUID();
    const record=await db.prepare('INSERT INTO billing_tax_movements VALUES (?,?,?,?,?,?,?) ON CONFLICT(issuer_id,kind,reference) DO NOTHING')
      .run(id,issuerId,dateField(data.day),data.kind,data.amountMinor,ref,actor);
    if (!record.changes) throw problem(409,'billing_movement','La referencia ya identifica otro registro.');
    return {id};
  }
  async function obligation(actor,data) {
    const issuerId=await issuer(data.issuerId);
    const id=randomUUID(), due=data.dueOn?dateField(data.dueOn):null;
    const source=billingText(data.source,280,true);
    const digit=data.digit??'';
    if (!isInteger(data.exercise,2000,2099)||!/^\d?$/.test(digit)||due&&!source) {
      throw problem(400,'billing_obligation','Registra un ejercicio y una fuente para las fechas ingresadas.');
    }
    await db.prepare('INSERT INTO billing_obligations VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id,issuerId,data.exercise,digit||null,billingText(data.label,150),due,source||null,null,actor);
    return {id};
  }
  async function done(id) {
    const result=await db.prepare('UPDATE billing_obligations SET done_at=? WHERE id=? AND done_at IS NULL').run(now().toISOString(),id);
    if (!result.changes) throw problem(409,'billing_obligation','La obligación ya está cerrada o no existe.');
    return {id};
  }

  async function filters(f,params) {
    const id=params.get('issuer')||'';
    if (id) await issuer(id);
    const profile=id?await billing.config.issuer(id):await billing.config.latestDemo();
    const state=params.get('status')||'';
    if (state&&!states.includes(state)) throw problem(400,'billing_filter','Estado de comprobante inválido.');
    return {...f,issuerId:profile?.id??'',state};
  }
  const month=column=>`substr(${column},1,7)`;
  const sign=`CASE WHEN d.kind='credit_note' THEN -1 ELSE 1 END`;
  const documentSql=`FROM billing_documents d JOIN billing_series s ON s.id=d.series_id
    LEFT JOIN payment_transactions t ON t.order_id=d.order_id AND t.status='approved'
    LEFT JOIN control_entries e ON e.event_key='recharge:' || t.id
    WHERE d.issuer_id=? AND d.currency=? AND d.document_day>=? AND d.document_day<=?
      AND (?='' OR d.state=?)`;
  const reportBind=f=>[f.issuerId,f.currency,f.from,f.to,f.state,f.state];
  const dataForDocs=f=>reportBind(f);
  const selectFields=`d.id,d.document_day,d.kind,d.classification,d.issuer_version,d.currency,d.state,d.amount_minor,d.base_minor,d.tax_minor,
    d.reference_id,d.sequence_no,s.series,d.order_id,e.id AS journal_id`;
  async function documents(f,page=1) {
    const rows=await db.prepare(`SELECT ${selectFields} ${documentSql} ORDER BY d.document_day DESC,d.created_at DESC,d.id LIMIT ? OFFSET ?`)
      .all(...dataForDocs(f),page?31:10001,page?(page-1)*30:0);
    return page?{rows:rows.slice(0,30),next:rows.length>30?page+1:null}:rows;
  }
  async function expenses(f,page=1) {
    const rows=await db.prepare(`SELECT id,day,currency,category,basis,treatment,scope,origin,amount_minor,fiscal_credit_minor,entry_id,evidence_id
      FROM billing_expenses WHERE issuer_id=? AND currency=? AND day>=? AND day<=? ORDER BY day DESC,id LIMIT ? OFFSET ?`)
      .all(f.issuerId,f.currency,f.from,f.to,page?31:10001,page?(page-1)*30:0);
    return page?{rows:rows.slice(0,30),next:rows.length>30?page+1:null}:rows;
  }
  function months(f) {
    return db.prepare(`SELECT ${month('d.document_day')} AS period,
      COALESCE(SUM(d.base_minor*${sign}) FILTER (WHERE d.classification='taxable'),0) AS taxed,
      COALESCE(SUM(d.base_minor*${sign}) FILTER (WHERE d.classification='exempt'),0) AS exempt,
      COALESCE(SUM(d.base_minor*${sign}) FILTER (WHERE d.classification='unaffected'),0) AS unaffected,
      COALESCE(SUM(d.tax_minor*${sign}),0) AS vat
      ${documentSql} AND d.state='simulated_accepted' GROUP BY period ORDER BY period`).all(...reportBind(f));
  }
  const statusCounts=f=>db.prepare(`SELECT d.state,COUNT(*) AS count ${documentSql} GROUP BY d.state`).all(...reportBind(f));
  async function upcomingAlerts(notify) {
    const day=limaDay(now()), end=limaDay(new Date(now().getTime()+7*86400000));
    const rows=await db.prepare(`SELECT o.id,o.actor_id,o.ruc_digit,o.issuer_id FROM billing_obligations o
      JOIN billing_issuers i ON i.id=o.issuer_id
      WHERE i.purpose='demo' AND i.closed_at IS NULL AND o.done_at IS NULL AND o.due_on>=? AND o.due_on<=?
        AND NOT EXISTS(SELECT 1 FROM transactional_mail m WHERE m.event_key='billing-obligation:' || o.id)
      ORDER BY o.due_on,o.id LIMIT 50`).all(day,end);
    for (const row of rows) {
      const fiscal=row.ruc_digit&&await billing.config.readProfile(row.issuer_id);
      if (!row.ruc_digit||fiscal?.ruc.endsWith(row.ruc_digit)) await appTransaction(db,()=>notify(row.actor_id,row.id));
    }
  }
  async function report(f) {
    const exercise=Number(f.to.slice(0,4));
    const annualStart=exercise+'-01-01', prior=String(exercise-1);

    const fiscal=f.issuerId?await billing.config.readProfile(f.issuerId):null;
    const digit=fiscal?.ruc.slice(-1)??'';
    const periodKey=f.to.slice(0,7);
    const [count,periods,lastPeriods,expenseRows,moves,uit,calendar,book,rule,monthDocuments]=await Promise.all([
      statusCounts(f),
      months({...f,state:''}),
      months({...f,from:prior+'-01-01',to:prior+f.to.slice(4),state:''}),
      db.prepare(`SELECT ${month('day')} AS period,category,SUM(amount_minor) AS amount,
        COALESCE(SUM(amount_minor) FILTER (WHERE treatment='deductible'),0) AS deductible,
        COALESCE(SUM(fiscal_credit_minor),0) AS credit
        FROM billing_expenses WHERE issuer_id=? AND currency=? AND day>=? AND day<=?
          AND scope='business' AND basis<>'estimated' GROUP BY period,category`).all(f.issuerId,f.currency,annualStart,f.to),
      db.prepare(`SELECT ${month('day')} AS period,kind,SUM(amount_minor) AS amount FROM billing_tax_movements
        WHERE issuer_id=? AND day>=? AND day<=? GROUP BY period,kind`).all(f.issuerId,annualStart,f.to),
      db.prepare('SELECT exercise,amount_minor,source FROM billing_uit WHERE exercise=? AND effective_from<=? AND effective_to>=?').get(exercise,f.to,f.to),
      db.prepare(`SELECT id,exercise,ruc_digit,label,due_on,source,done_at FROM billing_obligations WHERE issuer_id=?
        AND exercise=? AND (ruc_digit IS NULL OR ruc_digit=? OR ?='') ORDER BY CASE WHEN due_on IS NULL THEN 1 ELSE 0 END,due_on,id LIMIT 100`)
        .all(f.issuerId,exercise,digit,digit),
      ops.bookTotals(f,false),billing.config.rule(f.issuerId,f.to),months({...f,from:periodKey+'-01',state:''})
    ]);
    // Fiscal net income and adjustments are recorded separately from credit top-ups and book revenue.
    const movementRows=f.currency==='PEN'?moves:[];
    const sum=(rows,key)=>rows.reduce((value,row)=>value+row[key],0);
    const movement=(kind,period)=>sum(movementRows.filter(r=>r.kind===kind&&(!period||r.period===period)),'amount');
    const monthlyExpense=expenseRows.filter(r=>r.period===periodKey);
    const monthlyVat=monthDocuments.find(r=>r.period===periodKey)?.vat??0;
    const vatCredit=sum(monthlyExpense,'credit');
    const assessedVat=Math.max(0,monthlyVat-vatCredit-movement('vat_opening_credit',periodKey)-movement('vat_paid',periodKey));
    const scenario=f.currency==='PEN'&&rule&&uit?rmtScenario({uit:uit.amount_minor,monthlyRevenue:movement('net_income',periodKey),
      annualNetIncome:movement('net_income'),deductible:sum(expenseRows,'deductible'),expenses:sum(expenseRows,'amount'),
      paidMonthly:movement('advance_paid',periodKey),paidIncome:movement('advance_paid'),adjustments:movement('rmt_adjustment'),
      loss:movement('loss_validated'),cash:Math.max(0,book.bank),operationalReserve:movement('cash_operating_reserve')},rule):null;
    const incomeReserve=scenario?.annualTax==null||scenario.monthlyDue===null?null:Math.max(0,scenario.incomeBalance,scenario.monthlyDue);
    const reserve=incomeReserve===null?null:assessedVat+incomeReserve;
    const series=periods.map(row=>({...row,vAtPaid:movement('vat_paid',row.period),expense:sum(expenseRows.filter(x=>x.period===row.period),'amount')}));
    const deductibleByCategory=new Map();
    for (const row of expenseRows) deductibleByCategory.set(row.category,(deductibleByCategory.get(row.category)??0)+row.deductible);
    return {issuerId:f.issuerId,rule:rule??null,uit:uit??null,exercise,counts:count,obligations:calendar,periods:series,lastPeriods,scenario,
      assessedVat,monthlyVat,vatCredit,paidVat:movement('vat_paid',periodKey),cash:book.bank,clearing:book.bridge.clearing,
      outstandingCredits:book.moneyPending,reserve,available:reserve===null?null:book.bank-reserve-movement('cash_operating_reserve'),
      annualNet:movement('net_income'),deductible:sum(expenseRows,'deductible'),byCategory:Array.from(deductibleByCategory,([label,value])=>({label,value})),
      total:{taxed:sum(periods,'taxed'),exempt:sum(periods,'exempt'),unaffected:sum(periods,'unaffected'),vat:sum(periods,'vat')},
      taxMovementKinds:taxKinds,expenseCategories,preliminary:true};
  }
  async function exportRows(dataset,f) {
    const convert=(title,fields,rows)=>{
      if (rows.length>10000) throw problem(400,'billing_export','Reduce el intervalo para exportar hasta 10 000 filas.');
      return [[title],fields,...rows.map(row=>fields.map(k=>row[k]))];
    };
    if (dataset==='billing-sales') return convert('Registro interno de ventas',selectFields.split(',').map(x=>x.trim().split(' AS ').at(-1).split('.').at(-1)),
      await documents(f,0));
    if (dataset==='billing-purchases') return convert('Registro interno de compras',
      ['id','day','currency','category','basis','treatment','scope','origin','amount_minor','fiscal_credit_minor','entry_id','evidence_id'],await expenses(f,0));
    if (dataset==='billing-tax') {
      const r=await report(f);
      return [['Estimación preliminar',r.exercise],['Ventas gravadas',r.total.taxed],['IGV de ventas',r.total.vat],['Crédito mensual',r.vatCredit],
        ['IGV mensual estimado',r.assessedVat],['Renta anual estimada',r.scenario?.annualTax],['Reserva informativa',r.reserve],
        ...convert('Evolución mensual',['period','taxed','exempt','unaffected','vat','vAtPaid','expense'],r.periods)];
    }
    const book=await ops.bookTotals(f);
    if (dataset==='billing-balances') return [['Balance de comprobación interno'],['Caja neta',book.bank],['Ingresos reconocidos',book.income],
      ['Resultado operativo',book.result],['Créditos pendientes (movimiento)',book.moneyPending],['Pasarelas',book.bridge.clearing],
      ...convert('Movimientos por cuenta',['code','label','kind','debit','credit'],book.accounts)];
    throw problem(404,'billing_export','Reporte interno no disponible.');
  }
  return {filters,documents,expenses,expense,movement,obligation,done,report,exportRows,statusCounts,upcomingAlerts,
    calculate:(input,rule)=>rmtScenario(input,rule??scenarioRule)};
}
