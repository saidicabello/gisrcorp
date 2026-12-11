import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { S3Client } from '@aws-sdk/client-s3';
import { URI } from 'otpauth';
import { createApp } from '../server/app.mjs';
import { appTransaction, openAppDatabase } from '../server/database.mjs';
import { createBilling } from '../server/billing.mjs';
import { scenarioRule } from '../server/billing-tax.mjs';
import { createS3MediaStorage } from '../server/media-storage.mjs';
import { runtimeOptions } from '../server/runtime-config.mjs';
import { stagingKeyNames } from '../server/staging-config.mjs';

function fixture(databaseUrl='postgresql://gisrcorp_app:fixture@postgres.railway.internal:5432/railway') {
  return {
    GISRCORP_ENV:'staging',APP_ORIGIN:'https://staging.example.test',DATABASE_URL:databaseUrl,
    DATABASE_POOL_MAX:'4',DATABASE_APPLY_MIGRATIONS:'false',VIDEO_PROVIDER:'mock',MAIL_PROVIDER:'mock',
    MEDIA_S3_ENDPOINT:'https://s3.example.test',MEDIA_S3_BUCKET:'private-tests',MEDIA_S3_REGION:'auto',
    MEDIA_S3_ACCESS_KEY_ID:'local-test-key',MEDIA_S3_SECRET_ACCESS_KEY:'local-test-s3-secret',
    ...Object.fromEntries(stagingKeyNames.map(name=>[name,randomBytes(32).toString('base64url')])),
  };
}

function accessHeader(env) {
  return 'Basic '+Buffer.from('staging:'+env.STAGING_ACCESS_TOKEN).toString('base64');
}

test('staging fails closed for missing secrets, deployments outside staging, privileged defaults and real adapters',()=>{
  const env={...fixture(),RAILWAY_ENVIRONMENT_NAME:'staging'};
  const options=runtimeOptions(env);
  assert.equal(options.profile,'staging');
  assert.equal(options.workerConcurrency,1);
  assert.equal(options.databasePoolMax,4);
  assert.ok(options.websiteGate(accessHeader(env)));
  assert.equal(options.websiteGate('Basic invalid'),false);
  assert.equal(options.mediaStorage.origin,'https://private-tests.s3.example.test');
  for (const key of stagingKeyNames) {
    assert.throws(()=>runtimeOptions({...env,[key]:''}),/STAGING|staging/);
    assert.throws(()=>runtimeOptions({...env,[key]:'bad-format'}),/STAGING|staging/);
  }
  for (const update of [
    {GISRCORP_ENV:'local'},{RAILWAY_ENVIRONMENT_NAME:'production'},{RAILWAY_ENVIRONMENT_NAME:'Production'},
    {VIDEO_PROVIDER:'runpod-pod'}, {MAIL_PROVIDER:'resend'}, {RESEND_API_KEY:'disabled'}, {RUNPOD_GATEWAY_URL:'https://unused.test'},
    {DATABASE_URL:'postgresql://postgres:fixture@postgres.railway.internal:5432/railway'},
    {DATABASE_URL:'postgresql://gisrcorp_app:fixture@external.example.test:5432/railway'},
    {DATABASE_APPLY_MIGRATIONS:'true'},{DATABASE_MIGRATION_URL:'postgresql://admin@postgres.railway.internal/railway'},
    {APP_ORIGIN:'http://staging.example.test'},{APP_ORIGIN:'https://staging.example.test/'},
    {MEDIA_S3_REGION:''},{MEDIA_S3_BUCKET:'${{Bucket.BUCKET}}'},{DATABASE_POOL_MAX:'5'},
    {DEMO_WORKERS:'2'},{VIDEO_WORKERS:'2'},{MAIL_TOKEN_KEY:env.BILLING_DATA_KEY},
  ]) assert.throws(()=>runtimeOptions({...env,...update}));
});

function simulatedTransport(env) {
  const objects=new Map();
  const requests=[];
  const bucket=env.MEDIA_S3_BUCKET;
  const client=new S3Client({
    endpoint:env.MEDIA_S3_ENDPOINT,region:env.MEDIA_S3_REGION,forcePathStyle:false,
    credentials:{accessKeyId:env.MEDIA_S3_ACCESS_KEY_ID,secretAccessKey:env.MEDIA_S3_SECRET_ACCESS_KEY},
    maxAttempts:1,requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED',
    requestHandler:{
      async handle(req) {
        assert.equal(req.hostname,bucket+'.s3.example.test');
        assert.match(req.headers.authorization,/^AWS4-HMAC-SHA256/);
        requests.push(req.method);
        const key=req.path;
        const current=objects.get(key);
        const result=(statusCode,headers={},body)=>({response:{statusCode,headers,body}});
        if (req.method==='HEAD'&&key==='/') return result(200);
        if (req.method==='PUT') {
          assert.equal(req.headers['if-none-match'],'*');
          assert.equal(req.headers['cache-control'],'private, no-store');
          if (current) return result(412);
          const bytes=Buffer.from(req.body);
          objects.set(key,{bytes,sha:req.headers['x-amz-meta-sha256']});
          return result(200);
        }
        if (req.method==='GET'&&current) return result(200,{'content-type':'video/mp4',
          'content-length':String(current.bytes.length),'x-amz-meta-sha256':current.sha},Readable.from([current.bytes]));
        if (req.method==='DELETE') {objects.delete(key);return result(204);}
        return result(404);
      },
    },
  });
  const storage=createS3MediaStorage({
    endpoint:env.MEDIA_S3_ENDPOINT,bucket,region:env.MEDIA_S3_REGION,addressing:'virtual',
    accessKeyId:env.MEDIA_S3_ACCESS_KEY_ID,secretAccessKey:env.MEDIA_S3_SECRET_ACCESS_KEY,
  },{client});
  return {storage,objects,requests};
}

test('virtual hosted S3 presigns an exact HTTPS host and keeps compatibility with path-style',async()=>{
  const env=fixture();
  const storage=runtimeOptions(env).mediaStorage;
  const ids={jobId:randomUUID(),attemptId:randomUUID()};
  const url=new URL(await storage.signRead(ids));
  assert.equal(url.hostname,'private-tests.s3.example.test');
  assert.equal(url.pathname,`/results/v1/${ids.jobId}/${ids.attemptId}.mp4`);
  assert.equal(url.searchParams.get('X-Amz-Expires'),'90');
  assert.notEqual(url.href,await storage.signRead({...ids,head:true}));
  const original=runtimeOptions({...env,MEDIA_S3_ADDRESSING:'path'}).mediaStorage;
  assert.equal(new URL(await original.signRead(ids)).pathname,`/private-tests/results/v1/${ids.jobId}/${ids.attemptId}.mp4`);
  assert.throws(()=>runtimeOptions({...env,MEDIA_S3_BUCKET:'dotted.bucket'}),/virtual-hosted/);
  original.close();
  storage.close();
});

const dsn=process.env.GISRCORP_TEST_STAGING_DSN;
test('staging runs the private lifecycle using a restricted PostgreSQL role and an emulated signed S3 transport',{
  skip:!dsn,
},async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'gisrcorp-staging-'));
  const env=fixture(dsn);
  const local=simulatedTransport(env);
  const headers={Authorization:accessHeader(env),Origin:env.APP_ORIGIN};
  let app,base;
  t.after(async()=>{await app?.close();await rm(dataDir,{recursive:true,force:true});});
  async function start() {
    app=await createApp({...runtimeOptions(env),mediaStorage:local.storage,dataDir,
      staticRoot:process.env.TEST_STATIC_ROOT,runWorker:false});
    await once(app.server.listen(0,'127.0.0.1'),'listening');
    base='http://127.0.0.1:'+app.server.address().port;
  }
  await start();
  const get=(path,cookie,extra={})=>fetch(base+path,{redirect:'manual',headers:{...headers,...extra,...cookie?{Cookie:cookie}:{}}});
  const post=(path,body,cookie,key)=>fetch(base+'/api/v1'+path,{method:'POST',headers:{
    ...headers,'Content-Type':'application/json',...cookie?{Cookie:cookie}:{},...key?{'Idempotency-Key':key}:{},
  },body:JSON.stringify(body)});
  const body=async(p,code=200)=>{
    const r=await p;
    assert.equal(r.status,code,await r.clone().text());
    return r.json();
  };
  assert.deepEqual(await body(fetch(base+'/api/v1/health/ready')),{status:'ok'});
  assert.equal((await fetch(base+'/studio/')).status,401);
  assert.equal((await fetch(base+'/assets/unavailable.js')).status,401);
  assert.equal((await fetch(base+'/api/v1/billing/options')).status,401);
  assert.equal((await get('/studio/')).status,200);
  assert.equal((await get('/studio/')).headers.get('cache-control'),'private, no-store');

  const password='Local synthetic staging test passphrase';
  const otp=URI.parse(await app.auth.createAdministrator({email:'owner-staging@example.test',password}));
  const admin=await app.auth.login({email:'owner-staging@example.test',password,totp:otp.generate({timestamp:Date.now()-30_000})});
  await app.access.bootstrapOwner(admin.user.id);
  await app.auth.logout(admin.session);
  assert.equal((await post('/control/login',{email:'owner-staging@example.test',password})).status,401);
  const login=await post('/control/login',{email:'owner-staging@example.test',password,totp:otp.generate()});
  assert.equal(login.status,200);
  assert.match(login.headers.get('set-cookie'),/Secure/);
  const owner=login.headers.get('set-cookie').split(';')[0];

  const writer=await openAppDatabase(dataDir,{databaseUrl:dsn,migrate:false,poolMax:2});
  try {
    const role=await writer.prepare(`SELECT has_schema_privilege(current_user,'gisrcorp','CREATE') AS ddl,
      has_table_privilege(current_user,'gisrcorp.control_entries','UPDATE') AS "mutatesJournal"`).get();
    assert.deepEqual(role,{ddl:false,mutatesJournal:false});
    const billing=await createBilling(writer,{dataDir,demo:true,key:env.BILLING_DATA_KEY});
    const profile=await appTransaction(writer,()=>billing.config.save(admin.user.id,{
      purpose:'demo',ruc:'10000003579',entityType:'natural_business',fiscalName:'Emisor Sintético Staging',tradeName:'GISRCORP de prueba',currencies:['PEN'],
    }));
    await appTransaction(writer,async()=>{
      await billing.config.series({issuerId:profile.id,kind:'invoice',establishment:'DEMO',series:'ST01'});
      await billing.config.series({issuerId:profile.id,kind:'receipt',establishment:'DEMO',series:'ST02'});
      await billing.config.addRule(admin.user.id,{issuerId:profile.id,effectiveOn:'2025-01-01',source:'Escenario local',...scenarioRule});
    });
  } finally {await writer.close();}

  async function account(email) {
    const {verificationPath}=await body(post('/auth/register',{email,password,acceptedPolicy:true}),201);
    const result=await post('/auth/verify',{token:new URL(verificationPath,env.APP_ORIGIN).searchParams.get('verify')});
    assert.equal(result.status,200);
    return {cookie:result.headers.get('set-cookie').split(';')[0],id:(await result.json()).user.id};
  }
  const testUser=await account('comprador-staging@example.test'), other=await account('otra-cuenta-staging@example.test');
  const create=async billing=>{
    const {payment}=await body(post('/payments',{packageId:'pen-10',billing},testUser.cookie,randomUUID()),201);
    await Promise.all([1,2].map(()=>body(post('/payments/'+payment.id+'/simulate',{},testUser.cookie))));
    return payment.id;
  };
  await create({kind:'receipt'});
  await create({kind:'invoice',name:'Cliente Empresarial Ficticio',document:'20000003574'});
  assert.equal((await body(get('/api/v1/account',testUser.cookie))).wallet.available,30);
  await app.billing.tick();
  await app.billing.tick();
  const docs=await body(get('/api/v1/billing/documents',testUser.cookie));
  assert.equal(docs.length,2);
  for (const row of docs) {
    assert.equal((await get('/api/v1/billing/documents/'+row.id+'/pdf',other.cookie)).status,404);
    assert.equal((await get('/api/v1/billing/documents/'+row.id+'/xml',testUser.cookie)).status,200);
  }
  const voucher=(await body(get('/api/v1/vouchers',testUser.cookie))).vouchers[0];
  assert.equal((await get('/api/v1/vouchers/'+voucher.id,other.cookie)).status,404);
  assert.equal((await get('/api/v1/control/billing-export/sales?period=year&format=xlsx',owner)).status,200);

  const job=await body(post('/jobs',{prompt:'Un amanecer sobre un bosque',aspect:'16:9'},testUser.cookie,randomUUID()),201);
  assert.ok((await body(get('/api/v1/account',testUser.cookie))).wallet.reserved>0);
  await app.jobs.tick();
  const complete=(await body(get('/api/v1/jobs/'+job.id,testUser.cookie)));
  assert.equal(complete.status,'completed');
  const redirect=await get('/api/v1/jobs/'+job.id+'/media',testUser.cookie);
  assert.equal(redirect.status,307);
  assert.match(redirect.headers.get('location'),/^https:\/\/private-tests\.s3\.example\.test\/results\//);
  assert.equal((await get('/api/v1/jobs/'+job.id+'/media',other.cookie)).status,404);
  assert.ok(local.requests.includes('PUT')&&local.requests.includes('GET'));
  await app.close();
  app=undefined;
  await rm(dataDir,{recursive:true,force:true}); // Railway's local filesystem may be replaced on deploy.
  await start();
  const metrics=await body(get('/api/v1/control/infrastructure',owner));
  assert.match(metrics.connection.database.version, /^(17|18)\./);
  assert.equal(metrics.connection.database.migrations,13);
  assert.equal(metrics.connection.storage.state,'ok');
  assert.deepEqual(metrics.objects,{count:1,measured_count:1,bytes:[...local.objects.values()][0].bytes.length});
  assert.equal(metrics.backup.lastSuccessfulAt,null);
  assert.equal(metrics.providers.billing,'simulated');
  assert.equal((await get('/api/v1/vouchers/'+voucher.id,testUser.cookie)).status,200);
  assert.equal((await get('/api/v1/billing/documents/'+docs[0].id+'/pdf',testUser.cookie)).status,200);
});
