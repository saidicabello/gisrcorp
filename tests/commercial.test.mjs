import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import pg from 'pg';
import { createApp } from '../server/app.mjs';
import { createDemoCommercialPolicy } from '../server/commercial-catalog.mjs';
import { evaluateOffer } from '../server/commercial-economics.mjs';
import { dayMs } from '../server/commercial-wallet.mjs';

const mp4Sample = Buffer.from('0000000c6674797069736f6d', 'hex');
const prompt = 'Un amanecer junto a la montaña';
const testDb = process.env.GISRCORP_COMMERCIAL_TEST_DB || null;
async function fixture(t, { realMock = false, commercialEnabled = true } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'gisrcorp-commercial-'));
  let clock = Date.UTC(2026, 0, 1, 23, 45);
  const rendered = [];
  const provider = { render: async (job, path) => { rendered.push(job); await writeFile(path, mp4Sample); } };
  let app;
  let databaseUrl = null;
  if (testDb) {
    const url = new URL(testDb);
    assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname),'Usa un servidor PostgreSQL local de pruebas.');
    const name = 'commercial_test_'+randomUUID().replaceAll('-','');
    const admin = new pg.Client({connectionString:url.href});
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    url.pathname = '/'+name;
    databaseUrl = url.href;
    t.after(async()=>{
      try { await app?.close(); await admin.query(`DROP DATABASE ${name} WITH (FORCE)`); }
      finally { await admin.end(); }
    });
  }
  const reopen = async (enabled = commercialEnabled) => {
    await app?.close();
    app = await createApp({ databaseUrl, dataDir, commercialEnabled: enabled, runWorker: false,
      operationClock: () => clock, ...(realMock ? {} : { provider }),
    });
    return app;
  };
  await reopen();
  t.after(async () => { if (!testDb) await app.close(); await rm(dataDir, { recursive: true, force: true }); });
  return { get app() { return app; }, reopen, rendered, advance: ms => { clock += ms; } };
}

async function customer(app) {
  const registered = await app.auth.register({ email: `${randomUUID()}@example.test`, password: 'demo-commercial-pass', acceptedPolicy: true });
  const token = new URL(registered.verificationPath, 'http://localhost').searchParams.get('verify');
  return (await app.auth.verify({ token })).user.id;
}

async function buy(app, user, packageId) {
  const order = await app.payments.create(user, { packageId }, randomUUID());
  await app.payments.completeDemo(user, order.id);
  await app.payments.completeDemo(user, order.id);
  return order;
}

test('packages, escrow, legacy grants and priority are consistent in the simulated catalog', async t => {
  const f = await fixture(t);
  const id = await customer(f.app);
  const config = f.app.jobs.config();
  assert.deepEqual(config.durations, [5,10,15,20,25,30]);
  assert.deepEqual([...config.aspects].sort(), ['16:9','1:1','3:4','4:3','9:16']);
  assert.equal(f.app.jobs.quote({ creditType: 'priority', seconds: 30 }).amountMinor, 4050);
  assert.equal(f.app.jobs.quote({ aspect: '3:4' }).credits, 2);
  assert.throws(() => f.app.jobs.quote({ aspect: '3:2' }), { code: 'INVALID_VIDEO_SETTINGS' });
  assert.equal((await f.app.payments.packages()).filter(p => !p.plan).length, 13);
  await assert.rejects(f.app.jobs.create(id, { prompt, creditType: 'priority' }, randomUUID()), { code: 'INSUFFICIENT_CREDITS' });
  await buy(f.app, id, 'priority-15');
  const settings={creditType:'priority'};
  const quote=await f.app.jobs.commercialQuote(id,settings);
  assert.equal(quote.allocation[0].source,'purchase');
  await assert.rejects(f.app.jobs.create(id,{prompt,...settings,expectedAllocation:'0'.repeat(64)},randomUUID()),{code:'ALLOCATION_CHANGED'});
  const key = randomUUID();
  const [a,b] = await Promise.all(Array.from({length:2}, () => f.app.jobs.create(id, {
    prompt,...settings,expectedAllocation:quote.allocationDigest,
  }, key)));
  assert.equal(a.id, b.id);
  assert.equal(a.creditType, 'priority');
  assert.equal((await f.app.jobs.wallet(id)).commercial.types.priority.reserved, 2);
  await f.app.jobs.cancel(id, a.id);
  await f.app.jobs.cancel(id, a.id);
  assert.equal((await f.app.jobs.wallet(id)).commercial.types.priority.available, 10);
  assert.equal((await f.app.jobs.wallet(id)).commercial.types.standard.available, 10);
});

test('a Pro member spends day six on day five, with no duplicate grant and expiring reservations', async t => {
  const f = await fixture(t);
  const id = await customer(f.app);
  const key = randomUUID();
  const order = await f.app.payments.create(id, { packageId:'membership-pro' }, key);
  assert.equal((await f.app.payments.create(id, { packageId:'membership-pro' }, key)).id, order.id);
  await assert.rejects(f.app.payments.create(id, { packageId:'membership-plus' }, randomUUID()), { code:'membership_unavailable' });
  await f.app.payments.completeDemo(id, order.id);
  f.advance(dayMs * 4);
  let member = (await f.app.jobs.wallet(id)).commercial.membership;
  assert.equal(member.calendar.length, 30);
  assert.equal(member.calendar[4].start.slice(11,16), '23:45');
  await assert.rejects(f.app.jobs.create(id,{ prompt, seconds:10 },randomUUID()), { code:'INSUFFICIENT_CREDITS' });
  const first = await f.app.jobs.create(id,{ prompt,seconds:10,allowFuture:true,futureDay:6 },randomUUID());
  await f.app.jobs.tick();
  assert.deepEqual((await f.app.jobs.get(id,first.id)).creditAllocations.map(row=>[row.day,row.credits]), [[5,4],[6,1]]);
  const second = await f.app.jobs.create(id,{ prompt,allowFuture:true,futureDay:6 },randomUUID());
  await f.app.jobs.tick();
  await buy(f.app,id,'standard-5');
  const pending = await f.app.jobs.create(id,{ prompt,allowFuture:true,allowPurchased:true,futureDay:6 },randomUUID());
  assert.equal((await f.app.jobs.get(id,second.id)).status,'completed');
  f.advance(dayMs);
  await f.reopen();
  member = (await f.app.jobs.wallet(id)).commercial.membership;
  assert.equal(member.calendar[5].credits.standard.available, 0);
  assert.equal(member.calendar[5].credits.standard.consumed, 3);
  assert.equal(member.calendar[5].credits.standard.reserved, 1);
  f.advance(dayMs);
  await f.app.jobs.cancel(id,pending.id);
  await f.app.jobs.cancel(id,pending.id);
  const balance = (await f.app.jobs.wallet(id)).commercial.types.standard;
  assert.equal(balance.sources.retry.available, 1);
  assert.equal(balance.sources.purchase.available, 5);
});

test('the scheduler selects three funded Priority jobs and then Standard across a restart', async t => {
  const f = await fixture(t);
  const ids = await Promise.all(Array.from({length:6},()=>customer(f.app)));
  await f.app.jobs.create(ids[0],{prompt},randomUUID());
  for (const id of ids.slice(1)) {
    await buy(f.app,id,'priority-15');
    await f.app.jobs.create(id,{prompt,creditType:'priority'},randomUUID());
  }
  await f.app.jobs.tick();
  await f.app.jobs.tick();
  await f.reopen();
  await f.app.jobs.tick();
  await f.app.jobs.tick();
  assert.deepEqual(f.rendered.map(job=>job.creditType),['priority','priority','priority','standard']);
});

test('a simulated HD extension keeps the original private and playable', { timeout: 90_000 }, async t => {
  const f = await fixture(t,{realMock:true});
  const owner = await customer(f.app);
  const other = await customer(f.app);
  const original = await f.app.jobs.create(owner,{prompt,aspect:'3:4'},randomUUID());
  await f.app.jobs.tick();
  const file = await f.app.jobs.media(owner,original.id);
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const originalHash = hash(await readFile(file));
  const request = {prompt,aspect:'3:4',sourceJobId:original.id};
  await assert.rejects(f.app.jobs.create(other,request,randomUUID()), { code:'JOB_NOT_FOUND' });
  const extension = await f.app.jobs.create(owner,request,randomUUID());
  assert.equal(extension.seconds,10);
  assert.equal(extension.credits,3);
  await assert.rejects(f.app.jobs.remove(owner,original.id),{ code:'EXTENSION_ACTIVE' });
  await f.app.jobs.tick();
  assert.equal((await f.app.jobs.get(owner,extension.id)).status,'completed');
  assert.equal(hash(await readFile(file)),originalHash);
  assert.notEqual(hash(await readFile(await f.app.jobs.media(owner,extension.id))),originalHash);
  await assert.rejects(f.app.jobs.media(other,extension.id),{ code:'JOB_NOT_FOUND' });
});

test('costs require complete measurements and include full use, failed jobs, fees, tax and discounts',()=>{
  const video = createDemoCommercialPolicy().config();
  const offer = { amountMinor: 29_900,plan:{ days:30,standard:4,priority:2 } };
  const costs = {
    gpuUsdMinorPerHour:59,fxMicros:3_800_000,utilizationBps:4000,failureBps:2000,storageMinorPerJob:1,transferMinorPerJob:1,
    processingMinorPerJob:1,overheadMinorPerJob:1,priorityMinorPerJob:2,supportMinorPerSale:20,benefitsMinorPerDay:1,
    fixedFeeMinor:20,feeBps:300,taxBps:1800,chargebackBps:100,contingencyBps:1000,marginBps:3000,basis:'measured',source:'Datos sintéticos',
    scenarios:video.aspects.flatMap(aspect=>video.durations.flatMap(seconds=>['generation','extension'].map(kind=>({aspect,seconds,kind,runSeconds:seconds*6,preparationSeconds:10})))),
  };
  const high = evaluateOffer(offer,costs,video);
  const low = evaluateOffer({...offer,amountMinor:1200},costs,video,{discountBps:1000});
  assert.equal(high.approved,true);
  assert.equal(low.approved,false);
  assert.equal(low.conservativeCostMinor,high.conservativeCostMinor);
  assert.ok(evaluateOffer(offer,{...costs,utilizationBps:500},video).conservativeCostMinor > high.conservativeCostMinor);
  assert.ok(evaluateOffer(offer,{...costs,fxMicros:5_000_000},video).conservativeCostMinor > high.conservativeCostMinor);
  assert.equal(evaluateOffer(offer,{...costs,basis:'estimated'},video).approved,false);
  assert.equal(evaluateOffer(offer,{...costs,scenarios:[]},video).approved,false);
});

test('versioned offers preserve pending quotes and exhausted memberships can be renewed once', async t=>{
  const f=await fixture(t);
  const id=await customer(f.app);
  const order=await f.app.payments.create(id,{packageId:'membership-plus'},randomUUID());
  await f.app.payments.setPackagePrice(id,'membership-plus',{
    amountMinor:3500,reason:'Nuevo escenario sintético',active:true,
    plan:{standard:4,priority:1,retentionDays:55,pendingLimit:3,discountBps:400,preferredSupport:true},
  });
  const captured=await f.app.payments.completeDemo(id,order.id);
  assert.equal(captured.amountMinor,2990);
  let {membership}= (await f.app.jobs.wallet(id)).commercial;
  assert.equal(membership.plan.standard,2);
  assert.equal(membership.plan.amountMinor,2990);
  const oldEnd=membership.endsAt;
  for (const seconds of [30,30,5,5,5]) {
    await f.app.jobs.create(id,{prompt,seconds,allowFuture:true},randomUUID());
    await f.app.jobs.tick();
  }
  assert.equal((await f.app.jobs.wallet(id)).commercial.membership.eligibleForRenewal,true);
  f.advance(60_000);
  const renewed=await buy(f.app,id,'membership-plus');
  membership=(await f.app.jobs.wallet(id)).commercial.membership;
  assert.equal(renewed.packageVersion,2);
  assert.equal(membership.plan.priority,1);
  assert.equal(membership.plan.standard,4);
  assert.equal(membership.plan.amountMinor,3500);
  assert.notEqual(membership.endsAt,oldEnd);
  assert.equal((await f.app.payments.packageHistory('membership-plus')).length,2);
  const current=(await f.app.payments.packages()).find(p=>p.id==='standard-5');
  await f.app.payments.setPackagePrice(id,current.id,{credits:current.credits,amountMinor:current.amountMinor,active:false,reason:'Pausa de prueba'});
  assert.ok(!(await f.app.payments.packages()).some(p=>p.id===current.id));
  await assert.rejects(f.app.payments.create(id,{packageId:current.id},randomUUID()),{code:'payment_package_unavailable'});
});

test('opening a migrated wallet preserves existing balances, reservations, video formats and order IDs', {skip:Boolean(testDb)}, async t=>{
  const f=await fixture(t,{commercialEnabled:false});
  const user=await customer(f.app);
  const input={prompt,aspect:'3:2'};
  const key=randomUUID();
  const job=await f.app.jobs.create(user,input,key);
  const order=await buy(f.app,user,'pen-10');
  const before=await f.app.jobs.wallet(user);
  await f.reopen(true);
  const after=await f.app.jobs.wallet(user);
  assert.equal(after.available,before.available);
  assert.equal(after.reserved,before.reserved);
  assert.deepEqual(after.ledger,before.ledger);
  assert.equal(after.commercial.types.standard.sources.legacy.available,before.available);
  assert.equal((await f.app.payments.detail(user,order.id)).amountMinor,1000);
  assert.equal((await f.app.jobs.create(user,input,key)).id,job.id);
  await f.app.jobs.cancel(user,job.id);
  assert.equal((await f.app.jobs.wallet(user)).commercial.types.standard.available,20);
});
