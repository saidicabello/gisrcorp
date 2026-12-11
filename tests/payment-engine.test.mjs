import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { URI } from 'otpauth';
import { unzipSync,strFromU8 } from 'fflate';
import { createApp } from '../server/app.mjs';
import { limaDay } from '../server/control-ledger.mjs';
import { mercadoPagoSandbox } from '../server/payment-providers/mercado-pago.mjs';

const password='Synthetic payment engine passphrase';
const secret='payment-test-local-key-at-least-32-bytes';
const databaseUrl=process.env.GISRCORP_PAYMENT_TEST_DB||null;
const insecureMail={
  mode:'mock',
  async send(message) {
    if (message.attachment) throw new Error('synthetic delivery unavailable');
    return {id:'simulated',status:'simulated'};
  },
};

test('checkout transitions persist and only confirmed captures credit the wallet',async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'gisrcorp-engine-'));
  let now=Date.now();
  const options={dataDir,databaseUrl,runWorker:false,webhookSecret:secret,operationClock:()=>now,mailProvider:insecureMail};
  let app,origin,cookie,otherCookie,customerId;
  async function start() {
    app=await createApp(options);
    await once(app.server.listen(0,'127.0.0.1'),'listening');
    origin='http://127.0.0.1:'+app.server.address().port;
  }
  t.after(async()=>{await app?.close();await rm(dataDir,{recursive:true,force:true});});
  await start();
  function call(path,body,headers={},user=cookie) {
    return fetch(origin+'/api/v1'+path,{method:body===undefined?'GET':'POST',body:body===undefined?undefined:JSON.stringify(body),
      headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(user?{Cookie:user}:{}),...headers}});
  }
  async function register() {
    const email=randomUUID()+'@example.test';
    const raw=await (await call('/auth/register',{email,password,acceptedPolicy:true})).json();
    const verified=await call('/auth/verify',{token:new URL(raw.verificationPath,origin).searchParams.get('verify')});
    assert.equal(verified.status,200);
    return {cookie:verified.headers.get('set-cookie').split(';')[0],id:(await verified.json()).user.id};
  }
  ({cookie,id:customerId}=await register());
  ({cookie:otherCookie}=await register());
  const pkg=await (await call('/packages')).json();
  assert.deepEqual(pkg.methods.map(m=>[m.id,m.simulated]),[['demo-card',true],['demo-wallet',true],['demo-transfer',true]]);
  const order=async(method='demo-card',packageId='pen-10')=>{
    const response=await call('/payments',{packageId,method,amountMinor:1,credits:999},{'Idempotency-Key':randomUUID()});
    assert.equal(response.status,201);
    return (await response.json()).payment;
  };
  const trigger=(id,outcome)=>call('/payments/'+id+'/simulate',{outcome});
  const land=async(id,outcome,state)=>{
    const response=await trigger(id,outcome);
    assert.equal(response.status,200);
    const {payment}=await response.json();
    assert.equal(payment.state,state);
    return payment;
  };
  async function deliver(entry,fields={},sign=true) {
    const body=JSON.stringify({ id:randomUUID(),orderId:entry.id,transactionId:'demo-'+entry.id,adapter:entry.provider,
      merchantId:entry.provider==='demo'?'gisrcorp-demo':'gisrcorp-demo-alternative',
      timestamp:Math.floor(now/1000),currency:'PEN',amountMinor:entry.amountMinor,status:'approved',...fields });
    return fetch(origin+'/api/v1/payments/webhook/demo',{method:'POST',body,headers:{
      'x-gisrcorp-signature':sign?createHmac('sha256',secret).update(body).digest('hex'):'00'.repeat(32),
    }});
  }

  const approved=await order('demo-transfer','pen-50');
  assert.deepEqual([approved.state,approved.amountMinor,approved.credits,approved.provider],['created',5000,52,'demo-alternative']);
  assert.equal((await call('/payments/'+approved.id,undefined,{},otherCookie)).status,404);
  assert.equal((await call('/payments/'+approved.id+'/session',{}, {},otherCookie)).status,404);
  assert.equal((await call('/payments/'+approved.id+'/session',{})).status,200);
  await land(approved.id,'authentication','requires_authentication');
  assert.equal((await deliver(approved)).status,409);
  assert.equal((await trigger(approved.id,'approved')).status,409);
  await land(approved.id,'authorize','authorized');
  await land(approved.id,'disconnect','captured');
  assert.equal((await app.jobs.wallet(customerId)).available,10);
  assert.equal((await app.vouchers.list(customerId)).vouchers.length,0);
  await app.close();
  await start();
  const active=await Promise.all([call('/payments/'+approved.id+'/refresh',{}),call('/payments/'+approved.id+'/refresh',{})]);
  for (const res of active) assert.equal((await res.json()).payment.state,'confirmed');
  assert.equal((await app.jobs.wallet(customerId)).available,62);
  assert.equal((await app.vouchers.list(customerId)).vouchers.length,1);
  assert.equal((await deliver(approved)).status,200);
  assert.equal((await deliver(approved,{status:'rejected'})).status,409);
  assert.equal((await deliver(approved,{amountMinor:10})).status,409);
  assert.equal((await deliver(approved,{currency:'USD'})).status,409);
  assert.equal((await deliver(approved,{},false)).status,401);

  for (const [outcome,state] of [['insufficient_funds','rejected'],['security','rejected'],['cancelled','cancelled']]) {
    const entry=await order();
    await land(entry.id,outcome,state);
    assert.equal((await deliver(entry)).status,409);
  }
  const pending=await order('demo-wallet');
  await land(pending.id,'pending','pending');
  await land(pending.id,'approved','confirmed');
  const expired=await order();
  now+=31*60_000;
  assert.equal((await (await call('/payments/'+expired.id)).json()).payment.state,'expired');
  assert.equal((await deliver(expired)).status,409);
  assert.equal((await trigger(expired.id,'approved')).status,409);

  for(let i=0;i<8;i++) await app.mail.tick();
  const mails=await app.mail.listDemo(customerId);
  assert.equal(mails.filter(row=>row.kind==='recharge').length,2);
  assert.equal(mails.filter(row=>row.kind==='recharge').every(row=>row.attempts>0),true);
  assert.equal((await app.vouchers.list(customerId)).vouchers.length,2);
  assert.equal((await app.jobs.wallet(customerId)).available,72);

  const email=randomUUID()+'@example.test';
  const otp=URI.parse(await app.auth.createAdministrator({email,password}));
  const session=await app.auth.login({email,password,totp:otp.generate({timestamp:now})});
  await app.access.bootstrapOwner(session.user.id);
  const owner='gis_session='+session.session;
  const read=(path)=>call('/control'+path,undefined,{},owner);
  const write=(path,body,headers={})=>{
    now+=30_000;
    return call('/control'+path,{...body,totp:otp.generate({timestamp:now})},headers,owner);
  };
  assert.equal((await call('/control/payment-engine')).status,403);
  assert.equal((await call('/control/payment-fees',{currency:'PEN'}, {},owner)).status,401);
  const date=limaDay(new Date(now));
  const filters='?period=year&currency=PEN&client='+customerId;
  const summary=await (await read('/payment-engine'+filters)).json();
  assert.deepEqual([summary.totals.approved,summary.totals.rejected,summary.totals.volume,summary.totals.pending],[2,2,6000,0]);
  const alt=await (await read('/payment-engine'+filters+'&provider=demo-alternative&group=week')).json();
  assert.deepEqual(alt.rows.map(row=>row.id),[approved.id]);
  assert.equal(alt.history.length,1);
  const activity=await (await read('/payment-activity'+filters)).json();
  assert.ok(activity.events.some(row=>row.channel==='webhook'&&row.state==='invalid'));
  assert.ok(!JSON.stringify(activity).includes(secret));

  assert.equal((await write('/payment-fees',{provider:'demo',method:'demo-card',effectiveOn:date,currency:'PEN',rateBps:200,
    fixedMinor:35,taxBps:1800,additionalMinor:5})).status,200);
  const fresh=await order();
  assert.equal(fresh.estimatedFeeMinor,70);
  await land(fresh.id,'approved','confirmed');
  const bankRef='deposit-'+randomUUID();
  const settle={date,reference:bankRef,feeMinor:72,bankMinor:920};
  assert.equal((await write('/payment-settlement/'+fresh.id,settle)).status,200);
  assert.equal((await write('/payment-settlement/'+fresh.id,settle)).status,200);
  assert.equal((await write('/payment-settlement/'+fresh.id,{...settle,bankMinor:921})).status,409);
  const bank=await (await read('/payment-engine'+filters+'&q='+bankRef)).json();
  assert.deepEqual([bank.rows[0].actual_fee,bank.rows[0].expected_net,bank.rows[0].bank_minor,bank.rows[0].difference],[72,928,920,-8]);

  const applyRefund=async(id,amountMinor)=>{
    const key=randomUUID(), input={amountMinor,reason:'Devolución sintética validada'};
    assert.equal((await call('/payments/'+id+'/refund-request',input,{'Idempotency-Key':key},otherCookie)).status,404);
    assert.equal((await call('/payments/'+id+'/refund-request',input,{'Idempotency-Key':key})).status,201);
    const review=await write('/payment-review/'+key,{decision:'approve',reason:'Revisión administrativa simulada'});
    assert.equal(review.status,200);
    return review.json();
  };
  const partial=await applyRefund(approved.id,1250);
  const total=await applyRefund(approved.id,3750);
  assert.deepEqual([partial.credits_removed,total.credits_removed],[13,39]);
  assert.equal((await app.jobs.wallet(customerId)).available,30);

  const disputeId=randomUUID(),chargebackId=randomUUID();
  assert.equal((await write('/payment-dispute/'+pending.id,{kind:'dispute',amountMinor:250,reason:'Disputa sintética abierta'},{'Idempotency-Key':disputeId})).status,200);
  assert.equal((await write('/payment-review/'+disputeId,{decision:'reject',reason:'Traslado al contracargo sintético'})).status,200);
  assert.equal((await write('/payment-dispute/'+pending.id,{kind:'chargeback',amountMinor:500,reason:'Contracargo sintético'},{'Idempotency-Key':chargebackId})).status,200);
  const chargeback=await (await write('/payment-review/'+chargebackId,{decision:'approve',reason:'Débito revisado con crédito disponible'})).json();
  assert.equal(chargeback.credits_removed,5);
  assert.equal((await app.jobs.wallet(customerId)).available,25);
  const job=await app.jobs.create(customerId,{prompt:'Un lago tranquilo bajo el cielo nocturno',aspect:'16:9'},randomUUID());
  assert.ok(job.id);
  const review=await applyRefund(fresh.id,500);
  assert.equal(review.state,'requires_review');
  assert.equal(review.credits_removed,0);

  const csv=await (await read('/export/payment-engine'+filters+'&provider=demo-alternative')).text();
  const xlsxResponse=await read('/export/payment-engine'+filters+'&provider=demo-alternative&format=xlsx');
  assert.equal(xlsxResponse.status,200);
  const xml=strFromU8(unzipSync(new Uint8Array(await xlsxResponse.arrayBuffer()))['xl/worksheets/sheet1.xml']);
  assert.ok(csv.includes(approved.id) && xml.includes(approved.id));
  assert.ok(!csv.includes(pending.id) && !xml.includes(pending.id));
  const books=await (await read('/journal?period=year&page=1')).json();
  assert.ok(books.rows.some(row=>row.id===chargeback.journal_id&&row.debit==='credits'&&row.credit==='clearing'));
  assert.ok(books.rows.some(row=>row.id===total.journal_id));
});

test('isolated Mercado Pago sandbox adapter confirms only authoritative matching sandbox captures',async()=>{
  const order={id:randomUUID(),currency:'PEN',amountMinor:1005,packageId:'pen-10'};
  let details={id:173,external_reference:order.id,collector_id:35,status:'approved',captured:true,live_mode:false,
    currency_id:'PEN',transaction_amount:10.05};
  const adapter=mercadoPagoSandbox({collectorId:35,sandboxOrigin:'https://sandbox.example.test',
    preference:{create:async({body})=>{
      assert.equal(body.external_reference,order.id);
      assert.deepEqual([body.items[0].unit_price,body.items[0].currency_id],[10.05,'PEN']);
      return {id:'abc',collector_id:35,external_reference:order.id,sandbox_init_point:'https://sandbox.example.test/checkout'};
    }},payment:{get:async({id})=>{assert.equal(id,173);return details;}}});
  assert.equal((await adapter.open(order)).externalId,'abc');
  assert.equal((await adapter.inspect(order,173)).status,'confirmed');
  details={...details,captured:false};
  assert.equal((await adapter.inspect(order,173)).status,'requires_review');
  for (const [key,value] of Object.entries({live_mode:true,collector_id:36,external_reference:randomUUID(),currency_id:'USD',transaction_amount:10.04})) {
    const original=details[key];details[key]=value;
    await assert.rejects(adapter.inspect(order,173),{code:'provider_payment_mismatch'});
    details[key]=original;
  }
});
