import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFile,mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { URI } from 'otpauth';
import { unzipSync,strFromU8 } from 'fflate';
import { createApp } from '../server/app.mjs';
import { limaDay,reportFilters } from '../server/control-ledger.mjs';
import { projectScenario } from '../src/control/scenario.js';
import { backupSnapshot,restoreSnapshot } from '../scripts/snapshot.mjs';

const password='Synthetic integration password for Control';
const testDb=process.env.GISRCORP_CONTROL_TEST_DB||null;

test('Control isolates roles and sessions and keeps financial operations auditable',async t=>{
  const root=await mkdtemp(join(tmpdir(),'gisr-control-'));
  const dir=join(root,'live');
  let time=Date.now();
  const config={dataDir:dir,databaseUrl:testDb,runWorker:false,authClock:()=>time,staticRoot:process.env.TEST_STATIC_ROOT};
  const app=await createApp(config);
  t.after(()=>rm(root,{recursive:true,force:true}));
  let closed=false;
  t.after(()=>closed?undefined:app.close());
  await once(app.server.listen(0,'127.0.0.1'),'listening');
  const origin='http://127.0.0.1:'+app.server.address().port;
  const call=(path,{cookie,body,options={}}={})=>fetch(origin+path,{
    method:body===undefined?'GET':'POST',body:body instanceof Blob?body:JSON.stringify(body),
    headers:{...(body===undefined?{}:{'Content-Type':body instanceof Blob?body.type:'application/json'}),
      ...(cookie?{Cookie:cookie}:{}),...options},
  });
  const control=(path,options)=>call('/api/v1/control'+path,options);
  const identifier = () => randomUUID()+'@example.test';
  const nextFactor = otp => { time+=30_000; return otp.generate({timestamp:time}); };
  async function admin() {
    const email=identifier();
    const otp=URI.parse(await app.auth.createAdministrator({email,password}));
    const session=await app.auth.login({email,password,totp:nextFactor(otp)});
    return {email,otp,user:session.user,cookie:'gis_session='+session.session};
  }
  const customerEmail=identifier();
  const registration=await app.auth.register({email:customerEmail,password,acceptedPolicy:true});
  const customer=await app.auth.verify({token:new URL(registration.verificationPath,origin).searchParams.get('verify')});
  const customerCookie='gis_session='+customer.session;
  assert.equal((await control('/summary',{cookie:customerCookie})).status,403);
  assert.equal((await call('/control/',{cookie:customerCookie})).status,403);
  assert.equal((await control('/export/journal',{cookie:customerCookie})).status,403);
  assert.equal((await control('/summary')).status,401);
  const owner=await admin();
  assert.equal((await control('/summary',owner)).status,403);
  await app.access.bootstrapOwner(owner.user.id);
  const [recovery,unusedRecovery] = await app.access.recoveryCodes(owner.user.id);
  const restoredLogin = await control('/login',{body:{email:owner.email,password,recovery}});
  assert.equal(restoredLogin.status,200);
  assert.equal((await control('/login',{body:{email:owner.email,password,recovery}})).status,401);

  for (let count=0;count<3;count++) {
    assert.equal((await control('/login',{body:{email:owner.email,password:'Incorrect synthetic password'}})).status,401);
  }
  await app.mail.tick();
  const alerts=await (await control('/alerts',owner)).json();
  assert.equal(alerts.length,1);
  assert.equal(alerts[0].status,'simulated');

  const staff=await admin();
  const write=(path,body,options={})=>control(path,{cookie:owner.cookie,body:{...body,totp:nextFactor(owner.otp)},options});
  assert.equal((await write('/members',{userId:staff.user.id,role:'owner'})).status,403);
  assert.equal((await write('/members',{userId:staff.user.id,role:'accountant'})).status,200);
  assert.equal((await control('/journal',staff)).status,200);
  assert.equal((await control('/clients',staff)).status,403);
  assert.equal((await control('/members',staff)).status,403);
  assert.equal((await fetch(origin+'/api/v1/admin/overview',{headers:{Cookie:staff.cookie}})).status,403);
  const matches=await (await control('/members?email='+encodeURIComponent(staff.email),owner)).json();
  assert.equal(matches[0].id,staff.user.id);
  const moderator=await admin();
  const support=await admin();
  assert.equal((await write('/members',{userId:moderator.user.id,role:'moderator'})).status,200);
  assert.equal((await write('/members',{userId:support.user.id,role:'support'})).status,200);
  assert.equal((await control('/journal',moderator)).status,403);
  assert.equal((await control('/finance-metrics',support)).status,403);
  assert.equal((await write('/members',{userId:moderator.user.id,role:'none'})).status,200);
  assert.equal((await control('/moderation',moderator)).status,401);


  assert.equal((await write('/accounts',{code:'office',label:'Caja de oficina',kind:'asset'})).status,200);
  assert.equal((await write('/accounts',{code:'office',label:'Duplicado',kind:'asset'})).status,409);
  assert.ok((await (await control('/accounts',owner)).json()).some(row=>row.code==='office'));
  const topup=await app.payments.create(customer.user.id,{packageId:'pen-10'},randomUUID());
  await Promise.all([app.payments.completeDemo(customer.user.id,topup.id),app.payments.completeDemo(customer.user.id,topup.id)]);
  const vouchers=await app.vouchers.list(customer.user.id);
  assert.equal(vouchers.vouchers.length,1);
  const v=vouchers.vouchers[0];
  assert.equal((await control('/voucher/'+v.id,owner)).status,200);
  assert.equal((await control('/voucher/'+v.id,{cookie:customerCookie})).status,403);
  const inline=await control('/voucher/'+v.id+'?view=inline',owner);
  assert.match(inline.headers.get('content-disposition'),/^inline/);
  const list=(await (await control('/clients?page=1&activity=active&verified=yes&q='+customer.user.id,owner)).json());
  assert.deepEqual(list.rows.map(row=>row.id),[customer.user.id]);
  assert.ok(!Object.hasOwn(list.rows[0],'email'));
  assert.equal((await control('/clients/'+customer.user.id,{cookie:customerCookie})).status,403);
  assert.equal((await control('/clients/'+customer.user.id,staff)).status,403);
  assert.equal((await control('/clients/'+owner.user.id,owner)).status,404);
  const history=await (await control('/clients/'+customer.user.id+'?tab=payments&page=1',owner)).json();
  assert.equal(history.rows[0].id,topup.id);
  const creditsHistory=await (await control('/clients/'+customer.user.id+'?tab=credits&page=1',owner)).json();
  assert.ok(creditsHistory.rows.some(row=>row.available_delta===10));
  assert.ok(!JSON.stringify(history).includes(customerEmail));

  const day=limaDay();
  const key={'Idempotency-Key':randomUUID()};
  const expense={kind:'expense',currency:'PEN',date:day,amountMinor:431,reference:'bank-fixture',description:'=Texto importado',category:'Railway'};
  assert.equal((await control('/journal',{cookie:owner.cookie,body:expense,options:key})).status,401);
  const created=await write('/journal',expense,key);
  assert.equal(created.status,200);
  const entry=await created.json();
  assert.equal((await (await write('/journal',expense,key)).json()).id,entry.id);
  assert.equal((await write('/journal',{...expense,amountMinor:432},key)).status,409);
  const query='?from='+day+'&to='+day+'&currency=PEN';
  const reconciliation=await (await control('/reconciliation'+query,owner)).json();
  assert.deepEqual(reconciliation.payments,[]);
  const csv='fecha,referencia,importe_menor\n'+day+',bank-fixture,-431';
  const preview=await (await control('/imports/preview',{cookie:owner.cookie,body:{csv,currency:'PEN'}})).json();
  const deposit={csv,currency:'PEN',digest:preview.digest};
  assert.deepEqual(await (await write('/imports/confirm',deposit)).json(),{duplicate:false,inserted:1});
  assert.deepEqual(await (await write('/imports/confirm',deposit)).json(),{duplicate:true,inserted:0});
  assert.equal((await (await control('/reconciliation'+query,owner)).json()).bank[0].difference,0);
  assert.equal((await write('/journal',{...expense,source:'estimate',amountMinor:89,reference:'synthetic-estimate'},
    {'Idempotency-Key':randomUUID()})).status,200);
  const report=await control('/export/journal'+query,owner);
  const csvReport=await report.text();
  assert.match(csvReport,/'=Texto importado/);
  assert.ok(csvReport.includes('"Egresos efectivos",431'));
  assert.ok(csvReport.includes('"Egresos estimados",89'));
  const excel=await control('/export/journal'+query+'&format=xlsx',owner);
  const xml=strFromU8(unzipSync(new Uint8Array(await excel.arrayBuffer()))['xl/worksheets/sheet1.xml']);
  assert.match(xml,/<t xml:space="preserve">=Texto importado<\/t>/);
  assert.doesNotMatch(xml,/<f>/);
  assert.match(xml,/Egresos efectivos<\/t><\/is><\/c><c><v>431<\/v>/);
  const content=new Blob([await (await app.vouchers.pdf(customer.user.id,v.id)).bytes],{type:'application/pdf'});
  assert.equal((await control('/document/'+entry.id,{cookie:owner.cookie,body:content,options:{'X-Control-TOTP':nextFactor(owner.otp)}})).status,200);
  assert.equal((await control('/document/'+entry.id,owner)).status,200);
  assert.equal((await write('/tax/rules',{date:day,basis:'advance',classification:'taxable',inclusive:true,rate:1800,reason:'Escenario sintético'})).status,200);
  assert.equal((await (await control('/tax'+query,owner)).json()).estimate,153);
  const tomorrow=new Date(Date.parse(day)+86400000).toISOString().slice(0,10);
  assert.equal((await write('/tax/rules',{date:tomorrow,basis:'recognition',classification:'taxable',inclusive:false,rate:1800,reason:'Cambio de supuesto'})).status,200);
  assert.equal((await write('/journal',{kind:'recognition',currency:'PEN',date:tomorrow,amountMinor:100,reference:v.transactionId,description:'Ingreso después del anticipo'},{'Idempotency-Key':randomUUID()})).status,200);
  assert.equal((await (await control('/tax?from='+day+'&to='+tomorrow+'&currency=PEN',owner)).json()).estimate,153);
  const returned=await write('/journal',{kind:'money_refund',currency:'PEN',date:day,amountMinor:100,reference:v.transactionId,description:'Devolución sintética'},{'Idempotency-Key':randomUUID()});
  assert.equal(returned.status,200);
  assert.equal((await write('/journal',{kind:'chargeback',currency:'PEN',date:day,amountMinor:100,reference:v.transactionId,description:'Contracargo sintético'},{'Idempotency-Key':randomUUID()})).status,200);
  const reversal=await (await write('/reverse/'+entry.id,{date:day,reason:'Corrección documentada'})).json();
  assert.deepEqual([reversal.debit,reversal.credit,reversal.amount_minor],[entry.credit,entry.debit,431]);
  const rows=(await (await control('/journal'+query,owner)).json()).rows;
  assert.equal(rows.filter(r=>r.kind==='recharge').length,1);
  assert.ok(rows.every(r=>r.debit!==r.credit && Number.isSafeInteger(r.amount_minor)));
  const summary=await (await control('/summary'+query,owner)).json();
  assert.equal(summary.confirmed,900);
  assert.equal(summary.expense,100);
  assert.equal(summary.estimateExpense,89);
  assert.deepEqual([summary.bridge.gross,summary.bridge.refunds,summary.bridge.chargebacks,summary.bridge.expected,summary.bridge.clearing],
    [1000,100,100,800,800]);
  assert.equal(summary.accounts.reduce((sum,row)=>sum+row.debit-row.credit,0),0);
  const filtered=await (await control('/journal'+query+'&kind=chargeback&q='+v.transactionId,owner)).json();
  assert.deepEqual(filtered.rows.map(r=>r.kind),['chargeback']);
  const orders=await (await control('/payments'+query+'&page=1&status=pending',owner)).json();
  assert.equal(orders.total,0);
  const month=await (await control('/summary'+query+'&group=month',owner)).json();
  assert.deepEqual(month.chart.map(r=>r.period),[day.slice(0,7)]);
  assert.equal(month.chart[0].recharges,1000);
  assert.deepEqual(month.bridge,summary.bridge);
  assert.equal((await (await control('/audit',owner)).json()).filter(r=>r.action==='export').length,2);
  const sessions=await (await control('/sessions',owner)).json();
  assert.equal((await write('/sessions/revoke',{id:sessions.find(r=>!r.current).id})).status,200);

  const credentials=await app.auth.rotateAdministrator(owner.email,'Replacement Control integration password',app.access.rotateOwnerRecovery);
  assert.equal((await control('/summary',owner)).status,401);
  await assert.rejects(()=>app.auth.login({email:owner.email,password,totp:nextFactor(owner.otp)}),{code:'invalid_credentials'});
  const newPassword='Replacement Control integration password';
  await assert.rejects(()=>app.auth.login({email:owner.email,password:newPassword,recovery:unusedRecovery}),{code:'mfa_required'});
  const newFactor=URI.parse(credentials.uri);
  time+=16*60_000;
  const fresh=await app.auth.login({email:owner.email,password:newPassword,totp:nextFactor(newFactor)});
  assert.equal((await control('/summary',{cookie:'gis_session='+fresh.session})).status,200);
  if (!testDb) {
    await app.close();
    closed=true;
    const copy=join(root,'copy'), restored=join(root,'restored');
    await backupSnapshot(dir,copy);
    await restoreSnapshot(copy,restored);
    await copyFile(join(dir,"admin-totp.key"),join(restored,"admin-totp.key"));
    const recovered=await createApp({...config,dataDir:restored});
    try {
      assert.equal((await recovered.access.identity(owner.user)).role,'owner');
      assert.equal((await recovered.vouchers.list(customer.user.id)).vouchers[0].id,v.id);
      assert.ok((await recovered.ledger.entries({start:day+'T05:00:00.000Z',end:'2099-01-01T00:00:00.000Z',currency:'PEN',source:'',category:''},30)).some(r=>r.id===entry.id));
    } finally { await recovered.close(); }
  }
});

test('scenario is exact in cents and bounds sales to available GPU time',()=>{
  const result=projectScenario({price:200,hourly:360,seconds:60,hours:1,fixed:100,fee:500,sales:100});
  assert.deepEqual(result,{gpu:6,commission:10,margin:184,idle:0,result:10940,capacity:60,realizable:60,minimum:3});
  assert.equal(projectScenario({price:1,hourly:360,seconds:60,hours:1,fixed:100,fee:0,sales:10}).minimum,null);
});
test('Lima cutoffs and year grouping do not depend on the host timezone',()=>{
  const range=reportFilters(new URLSearchParams({from:'2026-12-10',to:'2026-12-10',group:'year'}));
  assert.deepEqual([range.start,range.end,range.group],['2026-12-10T05:00:00.000Z','2026-12-11T05:00:00.000Z','year']);
  assert.equal(limaDay(new Date('2026-12-10T04:59:59Z')),'2026-12-09');
});
