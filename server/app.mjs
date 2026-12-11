import { infrastructure } from './infrastructure.mjs';
import { createBilling } from './billing.mjs';
import { createBillingReports } from './billing-reports.mjs';
import { billingFile } from './billing-routes.mjs';
import { randomBytes } from 'node:crypto';
import { mkdirSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve, sep } from 'node:path';
import { createAuth, SESSION_SECONDS } from './auth.mjs';
import { appTransaction, openAppDatabase } from './database.mjs';
import { objectBody, problem } from './errors.mjs';
import {
  assertSameOrigin, deliverMedia, deliverStatic, json, jsonBody, rawBody,
  sessionCookie, setSecurityHeaders, setSessionCookie
} from './http.mjs';
import { createJobs } from './jobs.mjs';
import { createEconomics } from './commercial-economics.mjs';
import { createDemoCommercialPolicy } from './commercial-catalog.mjs';
import { createTransactionalMail } from './mail.mjs';
import { createMockMailProvider } from './mail-provider.mjs';
import { createPaymentFinance } from './payment-finance.mjs';
import { createPayments } from './payments.mjs';
import { createMockProvider } from './providers/mock.mjs';
import { createControlLedger } from './control-ledger.mjs';
import { createControlOperations } from './control-operations.mjs';
import { controlRoutes } from './control-routes.mjs';
import { createControlAccess } from './control-access.mjs';
import { createVouchers, documentId } from './vouchers.mjs';

const prefix = '/api/v1';
const jobRoute = /^\/jobs\/([\da-z-]{1,64})(?:\/(cancel|media|report))?$/i;
const billingDocumentRoute = /^\/billing\/documents\/([a-f0-9-]{36})\/(pdf|xml|correction)$/;
const paymentRoute = /^\/payments\/([\da-z-]{1,64})(?:\/(session|simulate|refresh|refund-request))?$/i;
const packageRoute = /^\/admin\/packages\/([\da-z-]{1,64})$/i;
const moderationRoute = /^\/admin\/moderation\/(jobs|reports)\/([\da-z-]{1,64})$/i;
const demoAuthRoutes = new Set(['/auth/register', '/auth/verify', '/auth/verify/resend', '/auth/reset/request', '/auth/reset']);

function integerSetting(name, value, fallback, maximum) {
  const number = Number(value ?? fallback);
  if (!Number.isSafeInteger(number) || number < 1 || number > maximum) {
    throw new Error(`${name} admite un entero entre 1 y ${maximum}.`);
  }
  return number;
}

function privateDirectory(dataDir, staticRoot) {
  const requested = resolve(dataDir);
  const isStaticPath = path => path === staticRoot || path.startsWith(staticRoot + sep);
  if (isStaticPath(requested)) throw new Error('DATA_DIR debe estar fuera de los archivos públicos.');
  mkdirSync(requested, { recursive: true, mode: 0o700 });
  const canonical = realpathSync(requested);
  if (isStaticPath(canonical)) throw new Error('DATA_DIR debe estar fuera de los archivos públicos.');
  return canonical;
}

export async function createApp({
  dataDir = process.env.DATA_DIR || '.gisrcorp-data',
  staticRoot = resolve('dist'),
  appOrigin = process.env.APP_ORIGIN,
  retentionDays = process.env.MEDIA_RETENTION_DAYS,
  workerConcurrency = process.env.DEMO_WORKERS,
  provider = createMockProvider(),
  providerMode = 'mock',
  databaseUrl,
  databasePoolMax,
  migrateDatabase,
  adminTotpKey,
  profile='local',
  websiteGate,
  mediaStorage,
  videoPolicy,
  commercialEnabled = false,
  jobTimeoutMs,
  mailProvider = createMockMailProvider(),
  mailTokenKey,
  billingDataKey=process.env.BILLING_DATA_KEY,
  billingAdapter,
  paymentRefundDays = process.env.DEMO_REFUND_DAYS,
  authClock,
  operationClock,
  runWorker = true,
  webhookSecret = process.env.DEMO_WEBHOOK_SECRET || randomBytes(32),
  logger = console
} = {}) {
  if (appOrigin && new URL(appOrigin).origin !== appOrigin) {
    throw new Error('APP_ORIGIN debe ser exactamente el origen, sin ruta ni barra final.');
  }
  staticRoot = resolve(staticRoot);
  dataDir = privateDirectory(dataDir, staticRoot);
  const retentionMs = integerSetting('MEDIA_RETENTION_DAYS', retentionDays, 30, 365) * 86_400_000;
  const demo = providerMode === 'mock';
  if (commercialEnabled && (!demo || videoPolicy)) throw new Error('El catálogo comercial provisional requiere el simulador.');
  if (demo && mailProvider.mode !== 'mock') throw new Error('La demostración requiere correo simulado.');
  const concurrency = integerSetting('VIDEO_WORKERS', workerConcurrency, 1, demo ? 4 : 2);
  const mediaDir = resolve(dataDir, 'media');
  mkdirSync(mediaDir, { recursive: true, mode: 0o700 });
  if (profile==='staging'&&(!demo||!websiteGate||!databaseUrl||migrateDatabase!==false||!mediaStorage?.check||!appOrigin?.startsWith('https://'))) {
    throw new Error('Staging requiere PostgreSQL, Bucket privado, HTTPS y acceso autenticado.');
  }
  const db = await openAppDatabase(dataDir, { databaseUrl,migrate:migrateDatabase,poolMax:databasePoolMax });
  let auth, jobs, payments, vouchers, mail, ledger, access, ops, paymentFinance, billing, billingReports;
  try {
    if (profile==='staging') {
      const {privileged}=await db.prepare(`SELECT r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls
        OR has_schema_privilege(current_user,'gisrcorp','CREATE')
        OR EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid) AS privileged
        FROM pg_roles r WHERE r.rolname=current_user`).get();
      if (privileged) throw Object.assign(new Error('Usa un rol operativo sin DDL.'),{code:'STAGING_DB_ROLE'});
    }
    auth = await createAuth(db, {
      dataDir,adminTotpKey,
      now: authClock ?? operationClock,
      onVerify: async userId => {
        if (demo) await jobs.grantCreditsInTransaction(userId, 10, 'registration', { kind: 'promotion' });
      },
      consumeRecovery: (id,code) => access.consumeRecovery(id,code),
      onTokenIssued: (...args) => mail.issuedAuthToken(...args),
      onTokenClosed: (...args) => mail.closeAuthToken(...args),
    });
    payments = await createPayments(db, {
      getJobs:()=>jobs, webhookSecret, clock:operationClock, commercialEnabled,
      onOrder:(...args)=>billing.orderChoice(...args),
      onApproved: async (userId, orderId) => {
        await ledger.recharge(orderId);
        await access.audit(userId,'payment_confirmed',orderId);
        await mail.recharge(userId, await vouchers.issueInTransaction(userId, orderId));
        await billing.paymentConfirmed(orderId);
      },
    });
    jobs = await createJobs(db, {
      provider, mediaDir, retentionMs, now:operationClock, workerConcurrency: concurrency, mediaStorage,
      videoPolicy: commercialEnabled ? createDemoCommercialPolicy() : videoPolicy, commercialEnabled, jobTimeoutMs,
      onRefund: (...args) => mail.refund(...args),
      onCompleted: (...args) => mail.generation(...args),
    });
    access = await createControlAccess(db);
    vouchers = await createVouchers(db);
    ledger = await createControlLedger(db);
    mail = await createTransactionalMail(db, { dataDir, tokenKey: mailTokenKey, provider: mailProvider, vouchers, origin: appOrigin });
    ops = await createControlOperations(db,ledger);
    billing=await createBilling(db,{dataDir,key:billingDataKey,demo,clock:operationClock,adapter:billingAdapter,
      notify:(...args)=>mail.billing(...args)});
    billingReports=createBillingReports(db,billing,ops,operationClock);
    paymentFinance = createPaymentFinance(db,{ledger,jobs,demo,clock:operationClock,onRefund:billing.refundApproved,
      refundDays:integerSetting('DEMO_REFUND_DAYS',paymentRefundDays,30,365)});
  } catch (error) {
    await db.close().catch(() => {});
    mediaStorage?.close?.();
    throw error;
  }
  const useSecureCookie = appOrigin?.startsWith('https://') ?? false;

  const status=infrastructure(db,{mediaStorage,profile,demo});
  const economics = commercialEnabled ? createEconomics(db, { jobs, payments, now: operationClock }) : null;
  const handleControl = controlRoutes({db,auth,access,ledger,ops,mail,paymentFinance,billing,billingReports,secure:useSecureCookie,demo,status,jobs,payments,economics});

  async function handleApi(req, res, url) {
    const apiPath = url.pathname.slice(prefix.length);
    const method = req.method;
    const ip = req.socket.remoteAddress || 'local';
    const key = req.headers['idempotency-key'];
    const token = sessionCookie(req);
    if (method === 'GET' && ['/health', '/health/ready'].includes(apiPath)) {
      if (apiPath==='/health/ready'&&!await status.ready()) return json(res,503,{status:'unavailable'});
      return json(res,200,profile==='staging'?{status:'ok'}:{status:'ok',mode:demo?'demo':providerMode});
    }
    const user = await auth.current(token);
    const send = (value, code = 200) => json(res, code, value);
    const body = () => jsonBody(req);
    const requireUser = () => {
      if (!user) throw problem(401, 'auth_required', 'Inicia sesión para continuar.');
      return user.id;
    };
    const requireAdmin = async (action) => {
      const userId = requireUser();
      const scope = await access.studioRole(user);
      const operational = action==='admin_overview_read' || action.startsWith('admin_moderation_');
      if (!scope || scope==='operator' && !operational) throw problem(403, 'forbidden', 'Esta operación requiere permisos administrativos.');
      await auth.audit(userId, action);
      return userId;
    };

    if (!['GET', 'HEAD'].includes(method) && apiPath !== '/payments/webhook/demo') assertSameOrigin(req, appOrigin);
    if (!apiPath.endsWith('/media')) await auth.limit('api-ip', ip, 360, 60_000);
    if (apiPath.startsWith('/control/')) return handleControl({req,res,url,apiPath,ip,user,send});

    if (method === 'POST' && !demo && demoAuthRoutes.has(apiPath)) {
      throw problem(403, 'demo_auth_disabled', 'El registro y la recuperación de acceso solo están disponibles en la demostración.');
    }
    if (method === 'POST' && (demoAuthRoutes.has(apiPath) || apiPath === '/auth/login')) {
      await auth.limit(`auth-ip:${apiPath}`, ip, 20);
      const input = await body();
      if (apiPath === '/auth/register') return send(await auth.register(input), 201);
      if (apiPath === '/auth/verify/resend') return send(await auth.resendVerification(input));
      if (apiPath === '/auth/reset/request') {
        await auth.requestReset(input);
        return send({ accepted: true }, 202);
      }
      if (apiPath === '/auth/reset') {
        await auth.reset(input);
        setSessionCookie(res, null, 0, useSecureCookie);
        return send({ reset: true });
      }
      const signedIn = apiPath === '/auth/verify' ? await auth.verify(input) : await auth.login(input);
      setSessionCookie(res, signedIn.session, SESSION_SECONDS, useSecureCookie);
      return send({ user: signedIn.user });
    }
    if (apiPath === '/auth/logout' && method === 'POST') {
      await auth.logout(token);
      setSessionCookie(res, null, 0, useSecureCookie);
      return send({ signedOut: true });
    }
    if (apiPath === '/auth/revoke' && method === 'POST') {
      await auth.revokeSessions(requireUser(), token);
      return send({ revoked: true });
    }
    if (apiPath === '/account' && method === 'GET') {
      const userId = requireUser();
      return send({ user: { ...user, studioRole: await access.studioRole(user) }, wallet: await jobs.wallet(userId) });
    }
    if (apiPath === '/vouchers' && method === 'GET') return send(await vouchers.list(requireUser(), url.searchParams.get('before')));
    if (apiPath.startsWith('/vouchers/') && ['GET', 'HEAD'].includes(method)) {
      const userId = requireUser();
      const id = apiPath.slice('/vouchers/'.length);
      if (!documentId.test(id)) throw problem(404, 'voucher_not_found', 'No se encontró el voucher.');
      const { bytes, filename } = await vouchers.pdf(userId, id);
      res.writeHead(200, {
        'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store',
        'Content-Length': bytes.length, 'Content-Disposition': `attachment; filename="${filename}"`,
      });
      return res.end(method === 'HEAD' ? undefined : bytes);
    }
    if (demo && method === 'GET' && (apiPath === '/mail/demo' || apiPath.startsWith('/mail/demo/'))) {
      const userId = requireUser();
      if (apiPath === '/mail/demo') return send({ mail: await mail.listDemo(userId) });
      const id = apiPath.slice('/mail/demo/'.length);
      if (documentId.test(id)) return send(await mail.preview(userId, id));
      throw problem(404, 'mail_not_found', 'No se encontró el correo de demostración.');
    }
    if (apiPath === '/privacy/requests' && method === 'POST') {
      return send({ request: await auth.requestPrivacy(requireUser(), await body()) }, 201);
    }

    if (apiPath === '/quote' && method === 'POST') return send(await jobs.commercialQuote(user?.id,objectBody(await body())));
    if (apiPath === '/config' && method === 'GET') return send(jobs.config());
    if (apiPath==='/billing/options'&&method==='GET') return send(await billing.checkout());
    if (apiPath==='/billing/profiles'&&method==='GET') return send(await billing.buyers(requireUser()));
    if (apiPath==='/billing/profiles'&&method==='POST') {
      const userId=requireUser();
      await auth.limit('billing-profile',userId,20);
      return send(await billing.saveBuyer(userId,objectBody(await body())),201);
    }
    if (apiPath==='/billing/documents'&&method==='GET') return send(await billing.list(requireUser()));
    const fiscalDocument=billingDocumentRoute.exec(apiPath);
    if (fiscalDocument) {
      const userId=requireUser();
      const [,id,ext]=fiscalDocument;
      if (['GET','HEAD'].includes(method)&&ext!=='correction') return billingFile(res,await billing.file(id,ext,userId),ext,
        {inline:url.searchParams.get('view')==='inline',head:method==='HEAD'});
      if (method==='POST'&&ext==='correction') {
        await auth.limit('billing-correction',userId,20);
        const data=objectBody(await body());
        return send(await appTransaction(db,()=>billing.correction(userId,id,data,key)),201);
      }
    }

    if (apiPath === '/packages' && method === 'GET') return send(demo ? {packages:await payments.packages(),methods:payments.methods()} : {packages:[]});
    if (!demo && method !== 'GET' && (apiPath === '/payments' || apiPath.startsWith('/payments/'))) {
      throw problem(403, 'demo_payments_disabled', 'Los pagos simulados están deshabilitados para video real.');
    }
    if (apiPath === '/payments' && method === 'GET') return send({ payments: await payments.list(requireUser()) });
    if (apiPath === '/payments' && method === 'POST') {
      const userId = requireUser();
      await auth.limit('payment-user', userId, 35);
      return send({ payment: await payments.create(userId, objectBody(await body()), key) }, 201);
    }
    if (apiPath === '/payments/webhook/demo' && method === 'POST') {
      return send({ payment: await payments.webhook(await rawBody(req), req.headers['x-gisrcorp-signature']) });
    }
    const payment = paymentRoute.exec(apiPath);
    if (payment) {
      const [,id,action] = payment;
      const userId = requireUser();
      if (method === 'GET' && !action) {
        const order=await payments.detail(userId,id);
        const reference=await db.prepare(`SELECT t.id AS "transactionId",j.id AS "journalId",v.id AS "voucherId"
          FROM payment_transactions t LEFT JOIN control_entries j ON j.event_key='recharge:' || t.id
          LEFT JOIN payment_vouchers v ON v.order_id=t.order_id WHERE t.order_id=?`).get(id);
        return send({payment:{...order,...reference,voucherState:reference?.voucherId?'issued':'not_issued'}});
      }
      if (method === 'POST' && action) {
        await auth.limit('payment-attempt',userId,60);
        if (action === 'session') return send({payment:await payments.start(userId,id)});
        if (action === 'refund-request') {
          const refundInput=objectBody(await body());
          return send({request:await appTransaction(db,()=>
          paymentFinance.request(userId,id,refundInput,key))},201);
        }
        if (action === 'refresh') return send({payment:await payments.completeDemo(userId,id,'recover')});
        const hasBody=Number(req.headers['content-length'] ?? 0)>0 || req.headers['transfer-encoding'];
        const data = hasBody ? objectBody(await body()) : {};
        return send({payment:await payments.completeDemo(userId,id,data.outcome)});
      }
    }

    if (apiPath === '/jobs' && method === 'GET') return send({ jobs: await jobs.list(requireUser()) });
    if (apiPath === '/jobs' && method === 'POST') {
      const userId = requireUser();
      await auth.limit('job-user', userId, 40);
      return send(await jobs.create(userId, objectBody(await body()), key), 201);
    }
    const job = jobRoute.exec(apiPath);
    if (job) {
      const userId = requireUser();
      const [, jobId, action] = job;
      if (!action && method === 'GET') return send(await jobs.get(userId, jobId));
      if (!action && method === 'DELETE') {
        await jobs.remove(userId, jobId);
        return send({ removed: true });
      }
      if (action === 'cancel' && method === 'POST') return send(await jobs.cancel(userId, jobId));
      if (action === 'report' && method === 'POST') {
        const { reason } = objectBody(await body());
        return send({ report: await jobs.report(userId, jobId, reason) }, 201);
      }
      if (action === 'media' && ['GET', 'HEAD'].includes(method)) {
        const media = await jobs.media(userId, jobId);
        const download = url.searchParams.get('download') === '1';
        if (typeof media === 'string') return deliverMedia(req, res, media, download);
        const location = await mediaStorage.signRead({ ...media, download, head: method === 'HEAD' });
        res.writeHead(307, { Location: location, 'Cache-Control': 'private, no-store' });
        return res.end();
      }
    }

    if (apiPath === '/admin/overview' && method === 'GET') {
      await requireAdmin('admin_overview_read');
      const stats = await jobs.stats();
      if (await access.studioRole(user)==='operator') {
        const { availableCredits, reservedCredits, ...operational } = stats;
        return send({ jobs: operational });
      }
      return send({
        jobs: stats, wallets: { available: stats.availableCredits, reserved: stats.reservedCredits },
        payments: await payments.stats(), privacyRequests: await auth.outstandingPrivacy()
      });
    }
    if (apiPath === '/admin/moderation' && method === 'GET') {
      await requireAdmin('admin_moderation_read');
      return send(await jobs.listReview());
    }
    const moderation = moderationRoute.exec(apiPath);
    if (moderation && method === 'POST') {
      const actorId = await requireAdmin('admin_moderation_action_requested');
      const input = objectBody(await body());
      return send(moderation[1] === 'jobs'
        ? await jobs.resolveReview(actorId, moderation[2], input)
        : await jobs.closeReport(actorId, moderation[2], input));
    }
    if (apiPath === '/admin/payments/reconciliation.csv' && method === 'GET') {
      await requireAdmin('admin_reconciliation_exported');
      const csv = await payments.reconciliationCsv();
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Disposition': 'attachment; filename="gisrcorp-conciliacion-demo.csv"'
      });
      return res.end(csv);
    }
    const creditPackage = packageRoute.exec(apiPath);
    if (creditPackage && method === 'PATCH') {
      if (!demo) throw problem(403, 'demo_payments_disabled', 'La tarifa vigente se configura en el entorno.');
      const actorId = await requireAdmin('admin_price_change_requested');
      const input=objectBody(await body());
      await auth.stepUp(actorId,input.totp);
      return send({ package: await payments.setPackagePrice(actorId,creditPackage[1],input,async()=>{
        if (!['owner','legacy'].includes(await access.studioRole(await auth.current(token)))) throw problem(403,'forbidden','Se requiere una sesión administrativa vigente.');
        await auth.audit(actorId,'admin_price_change_confirmed');
      }) });
    }
    throw problem(404, 'not_found', 'Operación no disponible.');
  }

  const server = createServer({ maxHeaderSize: 12288, requestTimeout: 30_000, headersTimeout: 10_000 }, async (req, res) => {
    setSecurityHeaders(res);
    if (useSecureCookie) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = new URL(req.url, 'http://local.invalid');
      const health=req.method==='GET'&&['/api/v1/health','/api/v1/health/ready'].includes(url.pathname);
      if (websiteGate&&!health) {
        if (!websiteGate(req.headers.authorization)) {
          res.setHeader('WWW-Authenticate','Basic realm="GISRCORP staging", charset="UTF-8"');
          return json(res,401,{error:{code:'staging_access_required',message:'Se requiere acceso a staging.'}});
        }
        res.setHeader('Cache-Control','private, no-store');
        res.setHeader('Vary','Authorization');
      }
      if (url.pathname === prefix || url.pathname.startsWith(prefix + '/')) await handleApi(req, res, url);
      else {
        let path;
        try { path = decodeURIComponent(url.pathname); } catch { throw problem(400,'invalid_path','Ruta inválida.'); }
        if (['/control','/control/','/control/index.html'].includes(path)) {
          const user = await auth.current(sessionCookie(req));
          if (user) await access.identity(user);
          if (path === '/control') { res.writeHead(308,{Location:'/control/'}); return res.end(); }
        }
        await deliverStatic(req, res, url, staticRoot, mediaStorage?.origin);
      }
    } catch (error) {
      if (res.headersSent || res.destroyed) {
        if (!res.destroyed) res.destroy();
        return;
      }
      const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
      if (status === 500) logger.error('GISRCORP HTTP error:', error.code || error.name);
      if (status === 413) {
        res.setHeader('Connection', 'close');
        req.resume();
      }
      json(res, status, {
        error: { code: status === 500 ? 'internal_error' : error.code, message: status === 500 ? 'La solicitud no pudo completarse.' : error.message }
      });
    }
  });

  let workerLoop;
  let mailLoop;
  let pruning;
  let maintenance;
  let running;
  if (runWorker) {
    const staging=profile==='staging';
    workerLoop = setInterval(() => {
      if (running) return;
      running = Promise.resolve().then(() => jobs.tick())
        .catch(error => logger.error('GISRCORP worker error:', error.code || error.name))
        .finally(() => { running = null; });
    }, staging?2000:500);
    mailLoop = setInterval(() => {
      void mail.tick().catch(error => logger.error('GISRCORP mail error:', error.code || error.name));
      if (demo) void billing.tick().catch(error => logger.error('GISRCORP billing error:', error.code || error.name));
    }, staging?3000:1000);
    pruning = setInterval(() => {
      if (maintenance) return;
      maintenance = Promise.all([auth.prune(), mail.prune(), demo?billingReports.upcomingAlerts(mail.billingObligation):null])
        .catch(error => logger.error('GISRCORP maintenance error:', error.code || error.name))
        .finally(() => { maintenance = null; });
    }, 60_000);
  }

  async function close() {
    clearInterval(workerLoop);
    clearInterval(mailLoop);
    clearInterval(pruning);
    try {
      if (server.listening) await new Promise((accept, reject) => server.close(error => error ? reject(error) : accept()));
    } finally {
      try {
        await jobs.close();
        await running;
      } finally {
        try {
          await maintenance;
          await mail.close();
          await billing.close();
        } finally {
          try { await db.close(); } finally { mediaStorage?.close?.(); }
        }
      }
    }
  }

  return { server, jobs, auth, payments, vouchers, mail, ledger, access, billing, billingReports, close };
}
