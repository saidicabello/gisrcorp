import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { URI } from 'otpauth';
import { PDFDocument } from 'pdf-lib';
import { unzipSync,strFromU8 } from 'fflate';
import { createApp } from '../server/app.mjs';
import { taxBreakdown,rmtScenario,scenarioRule } from '../server/billing-tax.mjs';
import { openAppDatabase } from '../server/database.mjs';
import { createBilling } from '../server/billing.mjs';
import { backupSnapshot,restoreSnapshot } from '../scripts/snapshot.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
const password='Synthetic billing integration passphrase';
const dbUrl=process.env.GISRCORP_BILLING_TEST_DB||null;
export function testRuc(prefix) {
  const base=prefix+'00000357';
  return base+String((11-[5,4,3,2,7,6,5,4,3,2].reduce((sum,x,i)=>sum+x*Number(base[i]),0)%11)%10);
}

test('Billing tax engine rounds inclusive and exclusive amounts and applies exact RMT boundaries',()=>{
  assert.deepEqual(taxBreakdown(11800,scenarioRule),{base:10000,tax:1800,total:11800,igv:1600,ipm:200});
  assert.deepEqual(taxBreakdown(10000,scenarioRule,{mode:'excluded'}),{base:10000,tax:1800,total:11800,igv:1600,ipm:200});
  assert.deepEqual(taxBreakdown(25,scenarioRule,{mode:'excluded'}),{base:25,tax:5,total:30,igv:4,ipm:1});
  assert.equal(taxBreakdown(110,scenarioRule,{classification:'export_review'}),null);
  assert.equal(taxBreakdown(110,scenarioRule,{classification:'unaffected'}).tax,0);
  const uit=500000;
  const result=(amount,u=uit,rule=scenarioRule)=>rmtScenario({uit:u,annualNetIncome:amount,monthlyRevenue:10000},rule);
  assert.equal(result(15*uit-1).annualTax,750000);
  assert.equal(result(15*uit).annualTax,750000);
  assert.equal(result(15*uit+100).annualTax,750030);
  assert.equal(result(300*uit).monthlyTax,100);
  assert.equal(result(300*uit+1).monthlyTax,null);
  assert.equal(result(300*uit+1,uit,{...scenarioRule,highCoefficientBps:170}).monthlyTax,170);
  assert.equal(result(1700*uit).eligible,true);
  assert.equal(result(1700*uit+1).annualTax,null);
  assert.equal(result(1700*uit+1,520000).eligible,true);
  const cash=rmtScenario({uit,monthlyRevenue:100000,taxableSales:11800,documentedCredit:300,
    annualNetIncome:100000,deductible:20000,paidIncome:1000,paidMonthly:1000,cash:15000,operationalReserve:700},scenarioRule);
  assert.deepEqual([cash.vatDue,cash.annualTax,cash.taxReserve,cash.availableCash],[1500,8000,8500,5800]);
});

test('private Billing connects purchases, queue retries, series, adjustments and immutable issuer history',async t=>{
  const root=await mkdtemp(join(tmpdir(),'gis-billing-'));
  const dataDir=join(root,'live');
  let now=Date.parse('2026-11-28T20:00:00Z');
  let attempts=0, shouldReject=false;
  const adapter={mode:'demo',async submit(){
    if (++attempts===1) throw new Error('Déconnexion simulée');
    return shouldReject?{state:'simulated_rejected',code:'mock_rejected'}:{state:'simulated_accepted',code:'mock_accepted'};
  }};
  const options={dataDir,databaseUrl:dbUrl,authClock:()=>now,operationClock:()=>now,billingAdapter:adapter,runWorker:false};
  let app,origin;
  let cookies=[];
  async function start() {
    app=await createApp(options);
    await once(app.server.listen(0,'127.0.0.1'),'listening');
    origin='http://127.0.0.1:'+app.server.address().port;
  }
  t.after(async()=>{await app?.close();await rm(root,{recursive:true,force:true});});
  await start();
  function request(path,{cookie,body,key}={}) {
    return fetch(origin+'/api/v1'+path,{method:body===undefined?'GET':'POST',body:body===undefined?undefined:JSON.stringify(body),
      headers:{...(cookie?{Cookie:cookie}:{}),...(key?{'Idempotency-Key':key}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})}});
  }
  async function read(path,body={}){
    const result=await request(path,body);
    assert.equal(result.status,200,await result.clone().text());
    return result.json();
  }
  async function customer() {
    const email=randomUUID()+'@example.test';
    const registration=await request('/auth/register',{body:{email,password,acceptedPolicy:true}});
    const {verificationPath}=await registration.json();
    const verify=await request('/auth/verify',{body:{token:new URL(verificationPath,origin).searchParams.get('verify')}});
    assert.equal(verify.status,200);
    return {id:(await verify.json()).user.id,cookie:verify.headers.get('set-cookie').split(';')[0]};
  }
  const [ana,beto]=[await customer(),await customer()];
  const email=randomUUID()+'@example.test';
  const otp=URI.parse(await app.auth.createAdministrator({email,password}));
  const session=await app.auth.login({email,password,totp:otp.generate({timestamp:now})});
  const owner='gis_session='+session.session;
  await app.access.bootstrapOwner(session.user.id);
  async function write(path,data,key) {
    now+=30_000;
    return request('/control/billing-'+path,{cookie:owner,key,body:{...data,totp:otp.generate({timestamp:now})}});
  }
  async function ok(path,data,key) {
    const result=await write(path,data,key);
    assert.equal(result.status,200,await result.clone().text());
    return result.json();
  }
  const profile={ruc:testRuc('10'),entityType:'natural_business',fiscalName:'Emisor Sintético Uno',tradeName:'GISRCORP Pruebas',
    purpose:'demo',country:'PE',regime:'rmt',currencies:['PEN'],address:'Domicilio de demostración',ubigeo:'150101'};
  assert.equal((await request('/control/billing-config',{cookie:ana.cookie})).status,403);
  assert.equal((await request('/control/billing-config',{cookie:owner,body:profile})).status,401);
  const first=await ok('config',profile);
  const series=async id=>{
    for(const [i,kind] of ['receipt','invoice','credit_note','debit_note'].entries()) {
      await ok('series',{issuerId:id,kind,establishment:'DEMO',series:'T00'+i});
    }
  };
  await series(first.id);
  await ok('rule',{...scenarioRule,issuerId:first.id,effectiveOn:'2026-01-01',source:'Supuestos Ficticios'});
  await ok('uit',{exercise:2025,amountMinor:500000,source:'Ejercicio sintético anterior'});
  await ok('uit',{exercise:2026,amountMinor:520000,source:'Ejercicio sintético actual'});
  assert.equal((await write('uit',{exercise:2027,amountMinor:540000,source:'Dato futuro inventado'})).status,400);
  assert.deepEqual((await read('/billing/options')).types,['receipt','invoice']);
  const prof=await request('/billing/profiles',{cookie:ana.cookie,body:{kind:'invoice',document:testRuc('20'),name:'Comprador Sintético & Co.'}});
  const buyer=(await prof.json()).id;
  assert.equal(prof.status,201);
  assert.equal((await read('/billing/profiles',{cookie:beto.cookie})).length,0);

  const buying=async(user,billing,key=randomUUID())=>{
    const r=await request('/payments',{cookie:user.cookie,key,body:{packageId:'pen-25',billing,amountMinor:1,credits:300}});
    assert.equal(r.status,201,await r.clone().text());
    return (await r.json()).payment;
  };
  const invoice=await buying(ana,{kind:'invoice',profileId:buyer});
  const receiptKey=randomUUID();
  const receipt=await buying(ana,{kind:'receipt'},receiptKey);
  assert.equal((await buying(ana,{kind:'receipt'},receiptKey)).id,receipt.id);
  assert.equal((await request('/payments',{cookie:ana.cookie,key:receiptKey,body:{packageId:'pen-25'}})).status,409);
  assert.equal((await request('/payments',{cookie:beto.cookie,key:randomUUID(),body:{packageId:'pen-25',billing:{kind:'invoice',profileId:buyer}}})).status,404);
  const confirms=await Promise.all([invoice,invoice,receipt].map(x=>request('/payments/'+x.id+'/simulate',{cookie:ana.cookie,body:{}})));
  assert.ok(confirms.every(r=>r.status===200));
  assert.equal((await app.jobs.wallet(ana.id)).available,60);
  assert.equal((await app.vouchers.list(ana.id)).vouchers.length,2);
  assert.equal((await app.billing.list(ana.id)).length,2);
  await app.billing.tick();
  assert.ok((await app.billing.list(ana.id)).some(row=>row.state==='prepared'&&row.result==='technical_failure'));
  await app.close();
  await start();
  now+=60_000;
  await Promise.all([app.billing.tick(),app.billing.tick()]);
  await app.billing.tick();
  const docs=await app.billing.list(ana.id);
  assert.deepEqual(docs.map(r=>r.state),['simulated_accepted','simulated_accepted']);
  const inv=docs.find(x=>x.kind==='invoice');
  const access='/billing/documents/'+inv.id;
  assert.equal((await request(access+'/pdf',{cookie:beto.cookie})).status,404);
  const response=await request(access+'/pdf',{cookie:ana.cookie});
  const pdf=Buffer.from(await response.arrayBuffer());
  assert.equal(response.headers.get('etag'),'"'+digest(pdf)+'"');
  assert.match((await PDFDocument.load(pdf)).getSubject(),/SIN VALIDEZ TRIBUTARIA/);
  const internalXml=await (await request(access+'/xml',{cookie:ana.cookie})).text();
  assert.match(internalXml,/sin validez tributaria/i);
  assert.match(internalXml,/Comprador Sintético &amp; Co./);
  for(let i=0;i<10;i++) await app.mail.tick();
  assert.ok((await app.mail.listDemo(ana.id)).some(x=>x.kind==='billing_demo'));

  const ref=randomUUID();
  assert.equal((await request('/payments/'+invoice.id+'/refund-request',{cookie:ana.cookie,key:ref,
    body:{amountMinor:500,reason:'Devolución parcial de prueba'}})).status,201);
  now+=30_000;
  const reviewed=await request('/control/payment-review/'+ref,{cookie:owner,body:{decision:'approve',reason:'Prueba de ajuste financiero',
    totp:otp.generate({timestamp:now})}});
  assert.equal(reviewed.status,200,await reviewed.clone().text());
  const detail=await read('/control/billing-document/'+inv.id,{cookie:owner});
  assert.equal(detail.requests[0].amount_minor,500);
  assert.equal((await app.billing.list(ana.id)).length,2);
  const cn=await ok('note/'+inv.id,{amountMinor:500,kind:'credit_note',reason:'Ajuste autorizado de prueba',requestId:detail.requests[0].id},randomUUID());
  const dn=await ok('note/'+inv.id,{amountMinor:200,kind:'debit_note',reason:'Ajuste simulado independiente'},randomUUID());
  await app.billing.tick();
  await app.billing.tick();
  assert.equal((await read('/control/billing-document/'+cn.id,{cookie:owner})).reference_id,inv.id);
  assert.equal((await read('/control/billing-document/'+dn.id,{cookie:owner})).state,'simulated_accepted');

  await ok('movements',{issuerId:first.id,day:'2026-11-28',kind:'net_income',amountMinor:500000,reference:'ingreso-sintetico'});
  await ok('expenses',{issuerId:first.id,day:'2026-11-28',amountMinor:2500,currency:'PEN',category:'Railway',basis:'paid',
    scope:'business',treatment:'unclassified',origin:'foreign',note:'Factura externa sintética'});
  assert.equal((await write('expenses',{issuerId:first.id,day:'2026-11-28',amountMinor:2500,currency:'PEN',category:'Railway',basis:'paid',
    scope:'business',treatment:'deductible',origin:'foreign',fiscalCreditMinor:450})).status,409);
  await ok('obligations',{issuerId:first.id,exercise:2026,label:'Revisar declaración anual'});
  await ok('obligations',{issuerId:first.id,exercise:2026,label:'Recordatorio de prueba',dueOn:'2026-12-02',source:'Fecha ilustrativa'});
  const calendarNotice=()=>app.billingReports.upcomingAlerts(app.mail.billingObligation);
  await calendarNotice();
  await calendarNotice();
  assert.equal((await app.mail.listDemo(session.user.id)).filter(row=>row.kind==='billing_obligation').length,1);
  const qs='?from=2026-11-01&to=2026-11-30&issuer='+first.id;
  const report=await read('/control/billing-tax'+qs,{cookie:owner});
  assert.equal(report.uit.amount_minor,520000);
  assert.equal(report.annualNet,500000);
  assert.equal(report.total.vat,717);
  assert.equal(report.periods.at(0).period,'2026-11');
  const csv=await (await request('/control/billing-export/sales'+qs,{cookie:owner})).text();
  const binary=await request('/control/billing-export/sales'+qs+'&format=xlsx',{cookie:owner});
  assert.equal(binary.status,200,await binary.clone().text());
  const xml=strFromU8(unzipSync(new Uint8Array(await binary.arrayBuffer()))['xl/worksheets/sheet1.xml']);
  assert.ok(csv.includes(inv.id)&&xml.includes(inv.id)&&!csv.includes('Comprador Sintético'));
  assert.equal((await write('config',{...profile,id:first.id,ruc:testRuc('20'),entityType:'sac'})).status,409);
  await ok('config',{...profile,id:first.id,fiscalName:'Emisor Ficticio versión posterior'});
  await ok('close/'+first.id,{});
  const second=await ok('config',{...profile,ruc:testRuc('20'),entityType:'sac',fiscalName:'Emisor Jurídico Ficticio'});
  await series(second.id);
  await ok('rule',{...scenarioRule,igvBps:1400,issuerId:second.id,effectiveOn:'2026-01-01',source:'Supuesto distinto de prueba'});
  const parallel=await Promise.all([buying(ana,{kind:'receipt'}),buying(beto,{kind:'receipt'})]);
  await Promise.all(parallel.map((row,i)=>app.payments.completeDemo([ana,beto][i].id,row.id)));
  shouldReject=true;
  await app.billing.tick();
  shouldReject=false;
  if (dbUrl) {
    const concurrent=await openAppDatabase(dataDir,{databaseUrl:dbUrl});
    try {
      const independent=await createBilling(concurrent,{dataDir,demo:true,clock:()=>now,adapter});
      await Promise.all([app.billing.tick(),independent.tick()]);
    } finally { await concurrent.close(); }
  } else {
    await Promise.all([app.billing.tick(),app.billing.tick()]);
  }
  const migrated=[...await app.billing.list(ana.id),...await app.billing.list(beto.id)].filter(row=>row.issuer_id===second.id);
  assert.deepEqual(migrated.map(row=>row.sequence_no).sort(),[1,2]);
  assert.ok(migrated.some(row=>row.state==='simulated_rejected'));
  assert.equal(migrated[0].tax_minor,345);
  assert.equal(await (await request(access+'/xml',{cookie:ana.cookie})).text(),internalXml);
  assert.equal((await read('/control/billing-config',{cookie:owner})).activation.enabled,false);

  if (!dbUrl) {
    await app.close();
    app=undefined;
    const snapshot=join(root,'snapshot'), restored=join(root,'restored');
    await backupSnapshot(dataDir,snapshot);
    await restoreSnapshot(snapshot,restored);
    await copyFile(join(dataDir,'billing.key'),join(restored,'billing.key'));
    const copy=await createApp({dataDir:restored,databaseUrl:null,runWorker:false});
    assert.equal(digest((await copy.billing.file(inv.id,'pdf',ana.id)).bytes),digest(pdf));
    await copy.close();
  }
});

test('real-video mode blocks billing issuance and refuses a live adapter',async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'gis-billing-disabled-'));
  t.after(()=>rm(dataDir,{recursive:true,force:true}));
  const db=await openAppDatabase(dataDir,{databaseUrl:null});
  try { await assert.rejects(()=>createBilling(db,{dataDir,demo:false,adapter:{mode:'live'}}),/deshabilitada/); }
  finally { await db.close(); }
  const app=await createApp({dataDir,databaseUrl:null,providerMode:'runpod-pod',runWorker:false});
  try {
    assert.deepEqual(await app.billing.checkout(),{enabled:false,types:[]});
    await assert.rejects(()=>app.billing.note(randomUUID(),{},randomUUID()),{code:'billing_production_disabled'});
  } finally { await app.close(); }
});
