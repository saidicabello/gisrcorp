import { createHash, timingSafeEqual } from 'node:crypto';

export const stagingKeyNames = [
  'ADMIN_TOTP_KEY', 'BILLING_DATA_KEY', 'MAIL_TOKEN_KEY', 'DEMO_WEBHOOK_SECRET', 'STAGING_ACCESS_TOKEN',
];

function configurationError(variable) {
  return Object.assign(new Error('Revisa la configuración de staging: '+variable), {code:'STAGING_CONFIG'});
}

const key32 = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
  && Buffer.from(value,'base64url').toString('base64url')===value;
const digest = value => createHash('sha256').update(value).digest();

export function stagingOptions(env, {providerMode,mailMode,mediaValues}) {
  const profile=env.GISRCORP_ENV || 'local';
  if (!['local','staging'].includes(profile)) throw configurationError('GISRCORP_ENV');
  if ((env.RAILWAY_ENVIRONMENT_NAME || env.RAILWAY_PROJECT_ID) &&
    (profile!=='staging' || env.RAILWAY_ENVIRONMENT_NAME!=='staging')) {
    throw configurationError('RAILWAY_ENVIRONMENT_NAME');
  }
  if (profile!=='staging') return {};
  if (providerMode!=='mock' || mailMode!=='mock' ||
      ['RESEND_API_KEY','MAIL_FROM','RUNPOD_GATEWAY_URL','RUNPOD_GATEWAY_TOKEN','DATABASE_MIGRATION_URL'].some(name=>env[name])) {
    throw configurationError('Solo simulación y credenciales operativas');
  }
  const keys=stagingKeyNames.map(name=>{
    if (!key32(env[name])) throw configurationError(name);
    return env[name];
  });
  if (new Set(keys).size!==keys.length) throw configurationError('Claves independientes');
  let origin, db;
  try { origin=new URL(env.APP_ORIGIN); db=new URL(env.DATABASE_URL); } catch { throw configurationError('APP_ORIGIN o DATABASE_URL'); }
  if (origin.protocol!=='https:' || origin.origin!==env.APP_ORIGIN || origin.username || origin.password) throw configurationError('APP_ORIGIN');
  if (!['postgres:','postgresql:'].includes(db.protocol) || db.username!=='gisrcorp_app' || !db.password ||
      !db.hostname || db.pathname.length<2 || env.DATABASE_APPLY_MIGRATIONS!=='false') {
    throw configurationError('DATABASE_URL o DATABASE_APPLY_MIGRATIONS');
  }
  if (env.RAILWAY_ENVIRONMENT_NAME && !db.hostname.endsWith('.railway.internal')) throw configurationError('Host privado de PostgreSQL');
  if (Object.values(mediaValues).some(value=>!value || value.includes('${{')) || !env.MEDIA_S3_REGION || env.MEDIA_S3_REGION.includes('${{')) {
    throw configurationError('Referencias MEDIA_S3');
  }
  const pool=Number(env.DATABASE_POOL_MAX ?? 4);
  if (!Number.isSafeInteger(pool) || pool<2 || pool>4) throw configurationError('DATABASE_POOL_MAX');
  if ((env.DEMO_WORKERS && env.DEMO_WORKERS!=='1') || (env.VIDEO_WORKERS && env.VIDEO_WORKERS!=='1')) {
    throw configurationError('Concurrencia del Trial');
  }
  const expected=digest('Basic '+Buffer.from('staging:'+env.STAGING_ACCESS_TOKEN).toString('base64'));
  return {
    profile, workerConcurrency:1, databaseUrl:env.DATABASE_URL, migrateDatabase:false, databasePoolMax:pool,
    websiteGate:header=>typeof header==='string' && timingSafeEqual(digest(header),expected),
    appOrigin:origin.origin, adminTotpKey:env.ADMIN_TOTP_KEY, billingDataKey:env.BILLING_DATA_KEY, webhookSecret:env.DEMO_WEBHOOK_SECRET,
  };
}
