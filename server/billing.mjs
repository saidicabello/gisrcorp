import { randomUUID, timingSafeEqual } from 'node:crypto';
import { appTransaction } from './database.mjs';
import { controlSchema, limaDay } from './control-ledger.mjs';
import { createMailTokens } from './mail-tokens.mjs';
import { problem } from './errors.mjs';
import { billingConfiguration, billingText, buyerData, uuidPattern } from './billing-config.mjs';
import { isInteger, taxBreakdown } from './billing-tax.mjs';
import { buildBillingPdf, buildInternalXml, documentHash, mockBillingProvider } from './billing-artifacts.mjs';

const columns=`d.id,d.kind,d.state,d.order_id,d.issuer_id,d.issuer_version,d.reference_id,d.document_day,
  d.amount_minor,d.base_minor,d.tax_minor,d.currency,d.result,d.attempts,d.sequence_no,s.series,d.classification`;
const documentJoin='billing_documents d JOIN billing_series s ON s.id=d.series_id';
const accepted='simulated_accepted';
const queueStates=['pending','prepared'];
const transientLimit=5;

export async function createBilling(db,{dataDir,key,clock=Date.now,demo,notify=()=>{},adapter=mockBillingProvider()}) {
  await controlSchema(db,'010_billing.sql');
  if (adapter.mode!=='demo') throw new TypeError('La emisión externa está deshabilitada.');
  // Require a shared secret only when configured Billing data is accessed outside the demo.
  let vault;
  const local=()=> {
    if (!demo&&!key) throw problem(503,'billing_key','Configura una clave privada de Billing en el servidor.');
    return (vault??=createMailTokens(dataDir,key,'billing.key'));
  };
  const box={seal:(...args)=>local().seal(...args),open:(...args)=>local().open(...args)};
  const config=billingConfiguration(db,box,clock);
  const now=()=>new Date(clock()).toISOString();
  const opened=db.prepare('SELECT * FROM billing_choices WHERE order_id=?');
  const transaction=db.prepare(`SELECT p.id,p.user_id,p.currency,p.credits,p.amount_minor,t.recorded_at FROM payment_orders p
    JOIN payment_transactions t ON t.order_id=p.id AND t.status='approved' WHERE p.id=?`);
  const fetchDocument=db.prepare('SELECT * FROM billing_documents WHERE id=?');
  const metadata=db.prepare(`SELECT ${columns} FROM ${documentJoin} WHERE d.id=?`);
  const fetchedArtifacts=db.prepare('SELECT * FROM billing_artifacts WHERE document_id=?');
  const saved=db.prepare('SELECT * FROM billing_buyer_profiles WHERE id=? AND user_id=?');
  const log=(id,state,code=null)=>db.prepare('INSERT INTO billing_events VALUES (?,?,?,?,?)').run(randomUUID(),id,state,code,now());
  const stash=(id,data)=>box.seal(id,JSON.stringify(data));
  const unpack=(id,value)=>JSON.parse(box.open(id,value));
  const encryptedOriginal=id=>'buyer:'+id;
  const enabled=()=>{
    if (!demo) throw problem(403,'billing_production_disabled','La emisión fiscal real sigue deshabilitada.');
  };

  async function checkout() {
    if (!demo) return {enabled:false,types:[]};
    const issuer=await config.checkoutIssuer();
    if (!issuer?.currencies.includes('PEN')) return {enabled:false,types:[]};
    const types=[];
    for (const type of ['receipt','invoice']) if (await config.currentSeries(issuer.id,type)) types.push(type);
    return {enabled:types.length>0,types};
  }
  async function buyer(userId,input) {
    if (input.profileId) {
      const row=await saved.get(input.profileId,userId);
      if (!row) throw problem(404,'billing_buyer','No se encontró el perfil de facturación.');
      const stored=unpack(encryptedOriginal(row.id),row.profile_box);
      if (stored.kind!==input.kind) throw problem(400,'billing_buyer','El perfil no corresponde al comprobante elegido.');
      return stored;
    }
    return {kind:input.kind,...buyerData(input,input.kind)};
  }
  async function orderChoice(order,userId,raw,repeat) {
    const previous=await opened.get(order.id);
    if (raw==null&&!previous) return;
    enabled();
    if (raw!=null&&(!raw||!['receipt','invoice'].includes(raw.kind))) throw problem(400,'billing_choice','Selecciona boleta o factura.');
    if (repeat) {
      const snapshot=previous&&unpack('choice:'+order.id,previous.buyer_box);
      const requested=raw&&await buyer(userId,raw);
      if (!snapshot || !requested || JSON.stringify(snapshot)!==JSON.stringify(requested)) {
        throw problem(409,'billing_idempotency','La clave ya corresponde a otra selección de comprobante.');
      }
      return;
    }
    const issuer=await config.checkoutIssuer();
    const series=issuer&&await config.currentSeries(issuer.id,raw.kind);
    if (!series||!issuer.currencies.includes(order.currency)) throw problem(409,'billing_unavailable','La serie y el emisor de prueba requieren configuración.');
    const requested=await buyer(userId,raw);
    await db.prepare('INSERT INTO billing_choices VALUES (?,?,?,?,?,?,?)').run(order.id,userId,raw.kind,issuer.id,issuer.version,
      series.id,stash('choice:'+order.id,requested));
  }
  async function saveBuyer(userId,input) {
    enabled();
    if (!['receipt','invoice'].includes(input.kind)) throw problem(400,'billing_choice','Selecciona el tipo de perfil.');
    const id=randomUUID();
    const profile={kind:input.kind,...buyerData(input,input.kind)};
    await db.prepare('INSERT INTO billing_buyer_profiles VALUES (?,?,?,?)').run(id,userId,stash(encryptedOriginal(id),profile),now());
    return {id,...profile};
  }
  async function buyers(userId) {
    const rows=await db.prepare('SELECT id,profile_box FROM billing_buyer_profiles WHERE user_id=? ORDER BY created_at DESC,id LIMIT 30').all(userId);
    return rows.map(row=>({id:row.id,...unpack(encryptedOriginal(row.id),row.profile_box)}));
  }
  async function billable(key,source,data,{reason=null,related=null,state='pending'}={}) {
    const id=randomUUID();
    const createdAt=now();
    const day=limaDay(new Date(source.recorded_at ?? createdAt));
    const boxData=stash('document:'+id,data);
    const change=await db.prepare(`INSERT INTO billing_documents
      (id,event_key,order_id,user_id,issuer_id,issuer_version,kind,reference_id,series_id,state,amount_minor,currency,snapshot_box,
        document_day,created_at,next_at,result)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(event_key) DO NOTHING`)
      .run(id,key,source.order_id??source.id,source.user_id,source.issuer_id,source.issuer_version,source.kind,related,source.series_id,
        state,source.amount_minor,source.currency,boxData,day,createdAt,clock(),reason);
    if (change.changes) { await log(id,state,reason); return {id}; }
    return db.prepare('SELECT id FROM billing_documents WHERE event_key=?').get(key);
  }
  async function paymentConfirmed(orderId) {
    if (!demo) return;
    const choice=await opened.get(orderId);
    if (!choice) return;
    const pay=await transaction.get(orderId);
    // Keep the outbox write independent of rendering, tax checks and network calls.
    await billable('payment:'+orderId,{...choice,...pay}, {credits:pay.credits,choice:choice.buyer_box});
  }
  async function correction(userId,id,data,key) {
    enabled();
    if (!uuidPattern.test(key??'')) throw problem(400,'billing_request','Incluye una clave UUID.');
    const doc=await fetchDocument.get(id);
    if (!doc||doc.user_id!==userId) throw problem(404,'billing_document','No se encontró el comprobante.');
    const reason=billingText(data.reason,240);
    const ref='customer:'+userId+':'+key;
    const found=await db.prepare('SELECT id,document_id,detail_box FROM billing_requests WHERE source_key=?').get(ref);
    if (found) {
      if (found.document_id!==id||box.open('request:'+found.id,found.detail_box)!==reason) throw problem(409,'billing_request','La clave corresponde a otra solicitud.');
      return {id:found.id};
    }
    const requestId=randomUUID();
    await db.prepare('INSERT INTO billing_requests(id,document_id,source_key,detail_box,state,created_at) VALUES (?,?,?,?,?,?)')
      .run(requestId,id,ref,box.seal('request:'+requestId,reason),'pending',now());
    return {id:requestId};
  }
  async function refundApproved(adjustment) {
    if (!demo||!['refund','chargeback'].includes(adjustment.kind)||adjustment.state!=='approved') return;
    const original=await db.prepare('SELECT id FROM billing_documents WHERE event_key=?').get('payment:'+adjustment.order_id);
    if (!original) return;
    const id=randomUUID();
    await db.prepare(`INSERT INTO billing_requests(id,document_id,source_key,detail_box,state,amount_minor,created_at)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(source_key) DO NOTHING`).run(id,original.id,'adjustment:'+adjustment.id,
      box.seal('request:'+id,'Revisión tributaria de '+(adjustment.kind==='refund'?'devolución':'contracargo')+' de Payments'),
      'pending',adjustment.amount_minor,now());
  }
  async function note(docId,input,key) {
    enabled();
    if (!uuidPattern.test(key??'')||!['credit_note','debit_note'].includes(input.kind)||!isInteger(input.amountMinor,1,100_000_000)) {
      throw problem(400,'billing_note','Revisa el tipo de nota, importe y clave de idempotencia.');
    }
    const original=await fetchDocument.get(docId);
    if (!original||original.state!==accepted||!['invoice','receipt'].includes(original.kind)) throw problem(409,'billing_note','Se requiere un comprobante de prueba aceptado.');
    if ((await config.issuer(original.issuer_id))?.closed_at) throw problem(409,'billing_issuer','El emisor histórico requiere un procedimiento autorizado.');
    const requestId=input.requestId||null;
    const reason=billingText(input.reason,240);
    const existing=await db.prepare('SELECT id,reference_id,kind,amount_minor,snapshot_box FROM billing_documents WHERE event_key=?').get('note:'+key);
    if (existing) {
      const snapshot=unpack('document:'+existing.id,existing.snapshot_box);
      if (existing.reference_id!==docId||existing.kind!==input.kind||existing.amount_minor!==input.amountMinor||reason!==snapshot.reason||requestId!==(snapshot.requestId??null)) {
        throw problem(409,'billing_note','La clave ya identifica otra nota.');
      }
      return {id:existing.id};
    }
    if (input.kind==='credit_note'&&await db.prepare(`SELECT id FROM billing_documents WHERE reference_id=? AND kind='credit_note'
      AND state IN ('pending','prepared','requires_review','technical_error') LIMIT 1`).get(docId)) {
      throw problem(409,'billing_note_pending','Completa primero la nota de crédito pendiente.');
    }
    const series=await config.currentSeries(original.issuer_id,input.kind);
    const total=await db.prepare(`SELECT COALESCE(SUM(amount_minor),0) AS total FROM billing_documents WHERE reference_id=? AND kind='credit_note'
      AND state NOT IN ('simulated_rejected','technical_error')`).get(docId);
    if (!series||input.kind==='credit_note'&&input.amountMinor>original.amount_minor-total.total) {
      throw problem(409,'billing_note','Falta serie o el importe excede el saldo del documento.');
    }
    if (requestId) {
      const request=await db.prepare('SELECT * FROM billing_requests WHERE id=? AND document_id=?').get(requestId,docId);
      if (!request||request.state!=='pending'||request.amount_minor!==null&&input.amountMinor!==request.amount_minor) {
        throw problem(409,'billing_note','La solicitud ya se revisó o no coincide con el importe.');
      }
    }
    const snap=unpack('document:'+docId,original.snapshot_box);
    const result=await billable('note:'+key,{...original,kind:input.kind,series_id:series.id,amount_minor:input.amountMinor},
      {credits:snap.credits,choice:snap.choice,choiceId:original.order_id,reason,requestId},{related:docId});
    if (requestId) await db.prepare("UPDATE billing_requests SET state='reviewed',reviewed_at=? WHERE id=?").run(now(),requestId);
    return result;
  }
  async function closeRequest(id) {
    const result=await db.prepare("UPDATE billing_requests SET state='reviewed',reviewed_at=? WHERE id=? AND state='pending'").run(now(),id);
    if (!result.changes) throw problem(409,'billing_request','La solicitud ya se revisó o no existe.');
    return {id};
  }

  const ready=db.prepare(`SELECT * FROM billing_documents WHERE state IN ('pending','prepared') AND next_at<=?
    AND (lease_until IS NULL OR lease_until<=?) ORDER BY next_at,id LIMIT 1`);
  async function claim() {
    if (!await ready.get(clock(),clock())) return;
    return appTransaction(db,async()=>{
      const row=await ready.get(clock(),clock());
      if (!row) return;
      const leaseId=randomUUID();
      const t=clock();
      await db.prepare('UPDATE billing_documents SET lease_id=?,lease_until=?,attempts=attempts+1 WHERE id=?')
        .run(leaseId,t+60_000,row.id);
      return fetchDocument.get(row.id);
    });
  }
  async function update(row,state,result,next=clock()) {
    const change=await db.prepare(`UPDATE billing_documents SET state=?,result=?,next_at=?,lease_id=NULL,lease_until=NULL WHERE id=? AND lease_id=?`)
      .run(state,result,next,row.id,row.lease_id);
    if (change.changes) await log(row.id,state,result);
    return change.changes;
  }
  async function prepare(row) {
    const related=row.reference_id&&await fetchDocument.get(row.reference_id);
    const selected=related ? await db.prepare('SELECT id,body FROM billing_rules WHERE id=?').get(related.rule_id)
      .then(r=>r&&{id:r.id,...JSON.parse(r.body)}) : await config.rule(row.issuer_id,row.document_day);
    const issuer=await config.issuer(row.issuer_id);
    if (!selected||!issuer||issuer.closed_at||selected.basis!=='payment'||selected.priceMode!=='included'||selected.classification==='export_review') {
      await appTransaction(db,()=>update(row,'requires_review','policy_review'));
      return;
    }
    return appTransaction(db,async()=>{
      const locked=await fetchDocument.get(row.id);
      if (locked.lease_id!==row.lease_id) return;
      if ((await config.issuer(row.issuer_id))?.closed_at) { await update(row,'requires_review','issuer_closed'); return; }
      let values=taxBreakdown(row.amount_minor,selected);
      if (related&&row.kind==='credit_note') {
        const used=await db.prepare(`SELECT COALESCE(SUM(amount_minor),0) AS amount,COALESCE(SUM(base_minor),0) AS base
          FROM billing_documents WHERE reference_id=? AND kind='credit_note' AND state='simulated_accepted'`).get(related.id);
        const total=BigInt(related.amount_minor);
        const base=Number((BigInt(used.amount+row.amount_minor)*BigInt(related.base_minor)+total/2n)/total)-used.base;
        values={base,tax:row.amount_minor-base};
      }
      const series=await db.prepare(`UPDATE billing_series SET last_number=last_number+1
        WHERE id=? AND environment='demo' RETURNING last_number`).get(row.series_id);
      if (!series) { await update(row,'requires_review','series_unavailable'); return; }
      await db.prepare(`UPDATE billing_documents SET sequence_no=?,rule_id=?,classification=?,base_minor=?,tax_minor=?,issued_at=?,state='prepared' WHERE id=?`)
        .run(series.last_number,selected.id,selected.classification,values.base,values.tax,now(),row.id);
      await log(row.id,'prepared');
      return fetchDocument.get(row.id);
    });
  }
  async function process(row) {
    const input=unpack('document:'+row.id,row.snapshot_box);
    const number=item=>item.series+'-'+String(item.sequence_no).padStart(8,'0');
    const own=await metadata.get(row.id);
    const issuer=await config.readProfile(row.issuer_id,row.issuer_version);
    const buyer=unpack('choice:'+(input.choiceId??row.order_id),input.choice);
    const reference=row.reference_id?number(await metadata.get(row.reference_id)):null;
    const detailed={issuer,buyer,reference,number:number(own),kind:own.kind,day:row.document_day,issuedAt:row.issued_at,
      reason:input.reason,credits:input.credits,base:row.base_minor,tax:row.tax_minor,total:row.amount_minor,currency:row.currency,
      rule:row.rule_id,classification:row.classification};
    const xml=buildInternalXml(detailed), pdf=await buildBillingPdf(detailed);
    const result=await adapter.submit({id:row.id,kind:row.kind,number:detailed.number,hash:documentHash(xml)});
    if (![accepted,'simulated_rejected'].includes(result?.state)||!['mock_accepted','mock_rejected'].includes(result.code)) {
      throw new Error('Respuesta del simulador inválida.');
    }
    await appTransaction(db,async()=>{
      if (!await update(row,result.state,result.code)) return;
      await db.prepare('INSERT INTO billing_artifacts VALUES (?,?,?,?,?)').run(row.id,
        box.seal('pdf:'+row.id,pdf.toString('base64')),box.seal('xml:'+row.id,xml.toString('base64')),documentHash(pdf),documentHash(xml));
      if (result.state===accepted) await notify(row.user_id,row.id);
      else if (input.requestId) await db.prepare("UPDATE billing_requests SET state='pending',reviewed_at=NULL WHERE id=?").run(input.requestId);
    });
  }
  let work;
  function tick() {
    if (!demo) return Promise.resolve();
    if (!work) work=claim().then(async row=>{
      if (!row) return;
      try {
        if (row.attempts>transientLimit) { await update(row,'technical_error','retry_exhausted'); return; }
        if (row.state==='pending') row=await prepare(row);
        if (row) await process(row);
      } catch {
        const current=await fetchDocument.get(row?.id);
        if (!current||current.lease_id!==row?.lease_id) return;
        await appTransaction(db,()=>update(current,current.attempts>=transientLimit?'technical_error':current.state,
          'technical_failure',clock()+5000*2**(current.attempts-1)));
      }
    }).finally(()=>{work=undefined;});
    return work;
  }
  async function retry(id) {
    enabled();
    const row=await fetchDocument.get(id);
    if (!row||row.state!=='technical_error') throw problem(409,'billing_retry','El documento no está en error técnico.');
    const state=queueStates[Number(row.sequence_no!==null)];
    await db.prepare('UPDATE billing_documents SET state=?,attempts=0,next_at=?,result=NULL WHERE id=?').run(state,clock(),id);
    await log(id,state,'manual_retry');
    return {id};
  }
  async function list(userId) {
    return db.prepare(`SELECT ${columns},(SELECT COUNT(*) FROM billing_requests r WHERE r.document_id=d.id AND r.state='pending') AS requests
      FROM ${documentJoin} WHERE d.user_id=? ORDER BY d.created_at DESC,d.id LIMIT 100`).all(userId);
  }
  async function file(id,extension,userId=null) {
    const doc=await fetchDocument.get(id);
    if (!doc||(userId!==null&&doc.user_id!==userId)) throw problem(404,'billing_document','No se encontró el documento.');
    const row=await fetchedArtifacts.get(id);
    if (!row||!['pdf','xml'].includes(extension)) throw problem(404,'billing_artifact','El archivo aún no está disponible.');
    const bytes=Buffer.from(box.open(extension+':'+id,row[extension+'_box']),'base64');
    if (!timingSafeEqual(Buffer.from(documentHash(bytes)),Buffer.from(row[extension+'_hash']))) throw problem(409,'billing_integrity','Falló la verificación de integridad del archivo.');
    return {bytes,hash:row[extension+'_hash'],name:'gisrcorp-prueba-'+id+'.'+extension};
  }
  async function detail(id,showReason=false) {
    const doc=await metadata.get(id);
    if (!doc) throw problem(404,'billing_document','No se encontró el comprobante.');
    const events=await db.prepare('SELECT state,code,created_at FROM billing_events WHERE document_id=? ORDER BY created_at,id LIMIT 100').all(id);
    const requests=await db.prepare('SELECT id,state,amount_minor,created_at,detail_box FROM billing_requests WHERE document_id=? ORDER BY created_at DESC LIMIT 100').all(id);
    return {...doc,events,requests:requests.map(({detail_box,...row})=>({...row,reason:showReason?box.open('request:'+row.id,detail_box):undefined}))};
  }
  return {config,checkout,buyers,saveBuyer,orderChoice,paymentConfirmed,refundApproved,list,file,detail,correction,closeRequest,note,retry,tick,
    close:async()=>{await work;},openRequest:(id,envelope)=>box.open('request:'+id,envelope),
    sealExpense:(id,value)=>box.seal('expense:'+id,value)};
}
