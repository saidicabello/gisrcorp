import { performance } from 'node:perf_hooks';

async function measured(operation) {
  const start=performance.now();
  try {
    const details=await operation();
    return {state:'ok',latencyMs:Math.round((performance.now()-start)*10)/10,...details};
  } catch {
    return {state:'unavailable',latencyMs:null};
  }
}

export function infrastructure(db, {mediaStorage,profile,demo}) {
  const pg=db.dialect==='postgres';
  const databaseQuery=db.prepare(pg ? `SELECT current_setting('server_version') AS version,
    (SELECT COUNT(*) FROM gisrcorp.schema_migrations) AS migrations` : 'SELECT sqlite_version() AS version');
  const queue=db.prepare('SELECT status,COUNT(*) AS count FROM generation_jobs GROUP BY status');
  // Track durable verified video objects only. Omits incomplete writes and objects owned by other apps.
  const assets=db.prepare(`SELECT COUNT(*) AS count,COUNT(media_bytes) AS measured_count,COALESCE(SUM(media_bytes),0) AS bytes
    FROM generation_attempts WHERE storage_mode='s3' AND status='completed' AND purged_at IS NULL`);
  const noData={state:'not_available',latencyMs:null};
  let snapshot, inFlight, expires=0;

  async function probe() {
    if (snapshot&&Date.now()<expires) return snapshot;
    if (!inFlight) {
      const storage = mediaStorage?.check ? measured(()=>mediaStorage.check()) : Promise.resolve({...noData,state:mediaStorage?'configured':'local'});
      const database=measured(()=>databaseQuery.get());
      inFlight=Promise.all([database,storage]).then(([db,s3])=>{
        snapshot={database:db,storage:s3,checkedAt:new Date().toISOString()};
        expires=Date.now()+30_000;
        return snapshot;
      }).finally(()=>{inFlight=null;});
    }
    return inFlight;
  }
  async function ready() {
    const result=await probe();
    return result.database.state==='ok'&&(profile!=='staging'||result.storage.state==='ok');
  }
  async function report() {
    const result=await probe();
    const counts=await queue.all();
    return {mode:demo?'demo':'configured',profile,database:db.dialect,api:{state:'ok',uptimeSeconds:Math.floor(process.uptime()),residentBytes:process.memoryUsage.rss()},
      connection:result,queue:counts,objects:mediaStorage?await assets.get():null,backup:{...noData,lastSuccessfulAt:null},
      providers:demo?{video:'simulated',payments:'simulated',email:'simulated',billing:'simulated'}
        :{video:'configured',payments:'disconnected',email:'configured',billing:'disconnected'}};
  }
  return {ready,report};
}
