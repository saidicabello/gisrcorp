import { appTransaction } from './database.mjs';
import { objectBody, problem } from './errors.mjs';
import { jsonBody, rawBody, sessionCookie, setSessionCookie } from './http.mjs';
import { categories, reportFilters } from './control-ledger.mjs';
import { controlRoles } from './control-access.mjs';
import { exportControl } from './control-report.mjs';

const cleanId = /^[a-f0-9-]{36}$/;
const exportTypes={csv:'text/csv; charset=utf-8',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
const setAttachment=(res,format,filename,bytes,contentType)=> {
  res.writeHead(200,{'Content-Type':contentType ?? exportTypes[format],
    'Content-Length':bytes.length,'Cache-Control':'private, no-store','Content-Disposition':`attachment; filename="${filename}.${format}"`});
  res.end(bytes);
};
const safeEntry = ({actor_id,event_key,...row}) => row;
const grid = (title, fields, rows) => [[title],fields,...rows.map(row=>fields.map(key=>row[key]))];

async function reportRows(dataset,f,ledger,ops) {
  const fields = ['occurred_at','kind','source','currency','amount_minor','debit','credit','reference','description','category','supplier','method','fx_micros','fx_date','fx_origin'];
  if (['journal','income','expenses','fees','refunds'].includes(dataset)) {
    const records=(await ledger.entries(f,10001)).map(safeEntry);
    if (records.length>10000) throw problem(400,'control_export','Acorta el intervalo para exportar hasta 10 000 asientos.');
    const accounts=new Map((await ledger.accounts()).map(r=>[r.code,r.kind]));
    const direction = (r,kind) => Number(accounts.get(r.debit)===kind)-Number(accounts.get(r.credit)===kind);
    const relevant = records.filter(r=>({
      income:()=>direction(r,'income')!==0,expenses:()=>direction(r,'expense')!==0,fees:()=>r.credit==='fees'||r.debit==='fees',
      refunds:()=>r.kind==='money_refund'||r.kind==='chargeback',
    }[dataset]?.() ?? true));
    const totals=await ops.overview(f);
    return [['Ingresos reconocidos',totals.income],['Egresos',totals.expense],['Resultado',totals.result],['Asientos incluidos',relevant.length],
      ...grid('Asientos',fields,relevant)];
  }
  if (dataset==='recharges') return grid('Recargas',['id','amount_minor','currency','status','created_at','transaction_id'],await ops.payments(f));
  if (dataset==='credits') return grid('Créditos',['kind','count','available_delta','reserved_delta'],await ops.creditMovements(f));
  if (dataset==='reconciliation') {
    const r=await ops.recon(f);
    return [...grid('Diferencias de recargas',['id','transaction_id','amount_minor','issue'],r.payments),
      ...grid('Liquidaciones',['movement_date','reference','amount_minor','posted_minor','difference'],r.bank)];
  }
  if (dataset==='tax') {
    const t=await ops.tax(f);
    return [['Estimación preliminar',t.estimate],['Base',t.base],['Impuesto estimado de ventas',t.output],['Operaciones sin regla',t.unclassified],
      ...grid('Reglas',['effective_on','rate_bps','basis','classification','inclusive'],t.rules),
      ...grid('Ajustes',['reference','day','currency','adjustment_minor','reason'],t.adjustments)];
  }
  if (dataset==='costs') {
    const c=await ops.costs(f);
    return [['Mediciones pendientes',c.pending.length],...grid('Rentabilidad',['job_id','gpu','model','workflow','basis','seconds','currency','direct','allocated','total','per_second','margin'],c.rows)];
  }
  throw problem(404,'control_export','Reporte no disponible.');
}

export function controlRoutes({db,auth,access,ledger,ops,mail,secure,demo}) {
  return async ({req,res,url,apiPath,ip,user,send}) => {
    const path=apiPath.slice('/control'.length);
    const method=req.method;
    const cookie=sessionCookie(req);
    const input=async()=>objectBody(await jsonBody(req));
    if (method==='POST' && path==='/login') {
      await auth.limit('control-login-ip',ip,15);
      let signedIn,data;
      try {
        data=await input();
        signedIn=await auth.login(data);
        const identity=await access.identity(signedIn.user);
        await access.audit(signedIn.user.id,'login','control');
        setSessionCookie(res,signedIn.session,7200,secure);
        return send({...identity,mode:demo?'demo':'configured'});
      } catch (error) {
        if (signedIn) await auth.logout(signedIn.session);
        await appTransaction(db,()=>access.failedLogin(data?.email,mail.securityAlert));
        throw error;
      }
    }
    const identity=await access.identity(user);
    if (path==='/me' && method==='GET') return send({...identity,mode:demo?'demo':'configured'});
    if (path==='/logout' && method==='POST') {
      await auth.logout(cookie);
      await access.audit(user.id,'logout','control');
      setSessionCookie(res,null,0,secure);
      return send({signedOut:true});
    }

    function read(area,get) {
      return access.permission(user,area).then(get).then(send);
    }
    async function write(area,action,resource,data,callback) {
      try {
        await access.permission(user,area);
        await auth.stepUp(user.id,data.totp);
        const result=await appTransaction(db,async()=>{
          await access.permission(await auth.current(cookie),area);
          const result=await callback();
          await access.audit(user.id,action,resource);
          return result;
        });
        return send(result ?? {ok:true});
      } catch(error) {
        await access.audit(user.id,action,resource,'denied');
        throw error;
      }
    }

    const [section,id]=path.slice(1).split('/');
    if (method==='GET') {
      const f=reportFilters(url.searchParams);
      const datasets = {
        summary:['summary', async()=>({...await ops.overview(f),alerts:(await ops.recon(f)).payments.length})],
        payments:['ledger',()=>ops.payments(f)],
        reconciliation:['ledger',()=>ops.recon(f)],
        journal:['ledger',async()=> {
          const page=Number(url.searchParams.get('page')||1);
          if (!Number.isSafeInteger(page)||page<1||page>10000) throw problem(400,'control_page','Página inválida.');
          const rows=await ledger.entries(f,31,(page-1)*30);
          return {rows:rows.slice(0,30).map(safeEntry),next:rows.length>30?page+1:null};
        }],
        accounts:['ledger',()=>ledger.accounts()],
        clients:['clients',()=>ops.clients()],
        members:['security',()=>access.members()],
        sessions:['security',()=>auth.adminSessions(user.id,cookie)],
        audit:['security',()=>access.events()],
        alerts:['security',async()=>demo ? (await mail.listDemo(user.id)).filter(row=>row.kind==='security_alert') : []],
        costs:['costs',()=>ops.costs(f)],
        vouchers:['documents',()=>ops.vouchers(f)],
        tax:['tax',()=>ops.tax(f)],
        moderation:['moderation',async()=>({pending:await db.prepare("SELECT id,status,created_at FROM generation_jobs WHERE status='in_review' ORDER BY created_at DESC LIMIT 100").all()})],
        infrastructure:['infra',async()=>({mode:demo?'demo':'configured',database:db.dialect,gpu:'pending',hosting:'pending',storage:'pending',mail:'pending'})],
        settings:['settings',async()=>({categories,roles:controlRoles,pricing:await db.prepare("SELECT package_id,version,credits,amount_minor,currency FROM payment_package_prices ORDER BY package_id,version DESC LIMIT 100").all()})],
      };
      if (section==='export' && /^[\w-]{1,30}$/.test(id ?? '')) {
        await access.permission(user,({tax:'tax',costs:'costs'}[id] ?? 'ledger'));
        const format=url.searchParams.get('format')||'csv';
        if (!Object.hasOwn(exportTypes,format)) throw problem(400,'control_export','Formato inválido.');
        const rows=await appTransaction(db,async()=>{
          const rows=await reportRows(id,f,ledger,ops);
          await access.audit(user.id,'export',id);
          return rows;
        });
        return setAttachment(res,format,'gisrcorp-'+id,exportControl(format,[
          ['GISRCORP Control · Reporte interno'],['Generado UTC',new Date().toISOString()],['Período',f.from,f.to,'America/Lima'],
          ['Moneda',f.currency],['Origen',f.source||'Todos'],['Categoría',f.category||'Todas'],[],...rows,
        ]));
      }
      if (['voucher','document'].includes(section) && cleanId.test(id ?? '')) {
        await access.permission(user,'documents');
        const file= await (section==='voucher'?ops.voucherPdf(id):ops.documentPdf(id));
        if (!file) throw problem(404,'control_document','Documento no encontrado.');
        await access.audit(user.id,'download',id);
        return setAttachment(res,'pdf','gisrcorp-'+id,Buffer.from(file.pdf),'application/pdf');
      }
      if (!id && Object.hasOwn(datasets,section)) return read(...datasets[section]);
    }
    if (method==='POST') {
      if (path==='/imports/preview') {
        await access.permission(user,'write');
        const data=await input();
        return send(ops.previewCsv(data.csv,data.currency));
      }
      if (section==='document' && cleanId.test(id ?? '')) {
        await access.permission(user,'documents');
        if (req.headers['content-type']!=='application/pdf') throw problem(415,'control_pdf','Se requiere application/pdf.');
        const data={totp:req.headers['x-control-totp']};
        const bytes=await rawBody(req,2*1024*1024);
        return write('documents','document_attached',id,data,()=>ops.attach(id,bytes));
      }
      const data=await input();
      if (path==='/accounts') return write('approve','account_added','chart',data,()=>ledger.addAccount(data));
      if (path==='/journal') return write(['recognition','money_refund','chargeback','adjustment'].includes(data.kind)?'approve':'write','entry_created','journal',data,()=>ledger.manual(user.id,data,req.headers['idempotency-key']).then(safeEntry));
      if (section==='reverse' && cleanId.test(id ?? '')) return write('approve','entry_reversed',id,data,()=>ledger.reverse(user.id,id,data).then(safeEntry));
      if (path==='/imports/confirm') return write('write','bank_imported','csv',data,()=>ops.importCsv(user.id,data));
      if (path==='/tax/rules') return write('approve','tax_rule','tax',data,()=>ops.taxRule(data));
      if (path==='/tax/adjustments') return write('approve','tax_adjustment','tax',data,()=>ops.taxAdjustment(data));
      if (path==='/costs') return write('costs','cost_registered','generation',data,()=>ops.cost(data));
      if (path==='/members' && cleanId.test(data.userId ?? '')) {
        return write('security','member_updated',data.userId,data,()=>access.changeRole(user.id,data.userId,data.role));
      }
      if (path==='/sessions/revoke' && (!data.id || /^[a-f0-9]{64}$/.test(data.id))) {
        return write('security','session_revoked',data.id?'single':'all',data,async()=>{
          await auth.revokeAdminSessions(user.id,data.id);
          if (!data.id) setSessionCookie(res,null,0,secure);
        });
      }
    }
    throw problem(404,'control_route','Operación no disponible.');
  };
}
