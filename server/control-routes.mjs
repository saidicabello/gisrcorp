import { billingControl } from './billing-routes.mjs';
import { paymentExportFields } from './payment-finance.mjs';
import { appTransaction } from './database.mjs';
import { objectBody, problem } from './errors.mjs';
import { jsonBody, rawBody, sessionCookie, setSessionCookie } from './http.mjs';
import { categories, pageNumber, reportFilters } from './control-ledger.mjs';
import { controlRoles } from './control-access.mjs';
import { exportControl } from './control-report.mjs';

const cleanId = /^[a-f0-9-]{36}$/;
const exportTypes={csv:'text/csv; charset=utf-8',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
const setAttachment=(res,format,filename,bytes,contentType,inline=false)=> {
  res.writeHead(200,{'Content-Type':contentType ?? exportTypes[format],
    'Content-Length':bytes.length,'Cache-Control':'private, no-store','Content-Disposition':`${inline?'inline':'attachment'}; filename="${filename}.${format}"`});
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
    const totals=await ops.bookTotals(f,false);
    return [['Ingresos reconocidos',totals.income],['Egresos efectivos',totals.expense],['Egresos estimados',totals.estimateExpense],
      ['Resultado',totals.result],['Caja neta',totals.bank],['Pasarela por liquidar',totals.bridge.clearing],['Asientos incluidos',relevant.length],
      ...grid('Asientos',fields,relevant)];
  }
  if (dataset==='recharges') {
    const orders=await ops.insights.orderReport(f);
    if (orders.length>10000) throw problem(400,'control_export','Acorta el intervalo para exportar hasta 10 000 recargas.');
    return grid('Recargas',['id','amount_minor','currency','status','created_at','transaction_id'],orders);
  }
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
    return [['Origen de costos',c.basis],['Mediciones pendientes',c.pending.length],...grid('Rentabilidad',['job_id','gpu','model','workflow','basis','seconds','currency','direct','allocated','total','per_second','margin'],c.rows)];
  }
  throw problem(404,'control_export','Reporte no disponible.');
}

export function controlRoutes({db,auth,access,ledger,ops,mail,paymentFinance,billing,billingReports,secure,demo,status,jobs,payments,economics}) {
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
          await access.audit(user.id,action,result?.id ?? resource);
          return result;
        });
        return send(result ?? {ok:true});
      } catch(error) {
        await access.audit(user.id,action,resource,'denied');
        throw error;
      }
    }

    if (path==='/commercial-costs' && economics) {
      if (method==='GET') return read('settings',()=>economics.report());
      if (method==='POST') {
        const data=await input();
        return write('settings','commercial_costs_saved','commercial',data,()=>economics.save(user.id,data));
      }
    }
    const product = /^\/commercial-offer\/([a-z0-9-]{1,50})$/.exec(path);
    if (product && economics) {
      if (method==='GET') return read('settings',()=>payments.packageHistory(product[1]));
      if (method==='POST') {
        const data=await input();
        return write('settings','commercial_offer_versioned',product[1],data,()=>payments.setPackagePrice(user.id,product[1],data));
      }
    }
    if (path.startsWith('/billing-')) return billingControl({path,req,res,params:url.searchParams,billing,reports:billingReports,
      read,write,input,access,user,send});
    const [section,id]=path.slice(1).split('/');
    if (method==='GET') {
      const f={...reportFilters(url.searchParams),costBasis:url.searchParams.get('basis')||'estimated'};
      const page=pageNumber(url.searchParams);
      const datasets = {
        summary:['summary', async()=>({...await ops.overview(f),alerts:(await ops.recon(f)).payments.length})],
        payments:['ledger',()=>url.searchParams.has('page')?ops.insights.orderPage(f,page):ops.payments(f)],
        'payment-engine':['ledger',()=>paymentFinance.report(f,url.searchParams,page)],
        'payment-activity':['ledger',()=>paymentFinance.activity(f,url.searchParams,page)],
        'payment-providers':['ledger',()=>paymentFinance.getProviders()],
        'finance-metrics':['ledger',()=>ops.bookTotals(f)],
        reconciliation:['ledger',()=>ops.recon(f)],
        journal:['ledger',async()=> {
          const rows=await ledger.entries(f,31,(page-1)*30);
          return {rows:rows.slice(0,30).map(safeEntry),next:rows.length>30?page+1:null};
        }],
        accounts:['ledger',()=>ledger.accounts()],
        clients:['clients',()=>url.searchParams.has('page')?ops.insights.clientList(f,url.searchParams):ops.clients()],
        members:['security',()=>url.searchParams.has('email') ? access.lookupMembers(url.searchParams.get('email')) : access.members()],
        sessions:['security',()=>auth.adminSessions(user.id,cookie)],
        audit:['security',()=>url.searchParams.has('page')?ops.insights.audit(f,page):access.events()],
        alerts:['security',async()=>demo ? (await mail.listDemo(user.id)).filter(row=>row.kind==='security_alert') : []],
        costs:['costs',()=>ops.costs(f)],
        vouchers:['documents',()=>url.searchParams.has('page')?ops.insights.voucherPage(f,page):ops.vouchers(f)],
        tax:['tax',()=>ops.tax(f)],
        moderation:['moderation',()=>ops.insights.moderation(f,page)],
        infrastructure:['infra',async()=>({...await status.report(),
          services:[
            {id:'runpod',name:'RunPod',status:'disconnected',metrics:['Pod','GPU','VRAM','Temperatura','Potencia','Costo']},
            {id:'railway',name:'Railway',status:'configured',metrics:['CPU y memoria de Railway','Cuota y costo']},
            ...[['hugging-face','Hugging Face'],['comfyui','ComfyUI'],['resend','Resend'],['payments','Pasarelas externas'],['tax','Facturación electrónica']]
              .map(([id,name])=>({id,name,status:'disconnected',metrics:[]})),
          ],
        })],
        settings:['settings',async()=>{
          const video=jobs.config();
          const pricing=(await payments.packages({includeInactive:true})).map(({id,version,credits,amountMinor,currency,creditType,plan,active})=>({
            package_id:id,version,credits,amount_minor:amountMinor,currency,creditType,plan,active,
          }));
          return {categories,roles:controlRoles,pricing,video:{...video,reference:jobs.quote(),maximumSeconds:Math.max(...video.durations)}};
        }],
      };
      if (section==='clients' && cleanId.test(id??'')) {
        return read('clients',async()=>{
          const detail=await ops.insights.clientDetail(id,f,url.searchParams);
          return jobs.commercial ? {...detail,commercial:await jobs.commercial.details(id)} : detail;
        });
      }
      if (section==='payments' && cleanId.test(id??'')) {
        return read('ledger',async()=>{
          const row=await ops.insights.orderDetail(id);
          if (!row) throw problem(404,'control_payment','No se encontró la operación.');
          return row;
        });
      }
      if (section==='export' && /^[\w-]{1,30}$/.test(id ?? '')) {
        await access.permission(user,({tax:'tax',costs:'costs'}[id] ?? 'ledger'));
        const format=url.searchParams.get('format')||'csv';
        if (!Object.hasOwn(exportTypes,format)) throw problem(400,'control_export','Formato inválido.');
        const rows=await appTransaction(db,async()=>{
          let rows;
          if (id==='payment-engine') {
            const records=await paymentFinance.report(f,url.searchParams);
            if (records.length>10000) throw problem(400,'control_export','Acorta el intervalo para exportar hasta 10 000 órdenes.');
            rows=grid('Órdenes de pago',paymentExportFields,records);
          } else rows=await reportRows(id,f,ledger,ops);
          await access.audit(user.id,'export',id);
          return rows;
        });
        return setAttachment(res,format,'gisrcorp-'+id,exportControl(format,[
          ['GISRCORP Control · Reporte interno'],['Generado UTC',new Date().toISOString()],['Período',f.from,f.to,'America/Lima'],
          ['Moneda',f.currency],['Origen',f.source||'Todos'],['Categoría',f.category||'Todas'],['Tipo',f.kind],['Estado',f.status],['Búsqueda',f.search],[],...rows,
        ]));
      }
      if (['voucher','document'].includes(section) && cleanId.test(id ?? '')) {
        await access.permission(user,'documents');
        const file= await (section==='voucher'?ops.voucherPdf(id):ops.documentPdf(id));
        if (!file) throw problem(404,'control_document','Documento no encontrado.');
        await access.audit(user.id,'download',id);
        return setAttachment(res,'pdf','gisrcorp-'+id,Buffer.from(file.pdf),'application/pdf',section==='voucher' && url.searchParams.get('view')==='inline');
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
      if (path==='/payment-fees') return write('approve','payment_fee_version','payments',data,()=>paymentFinance.addFeeRule(user.id,data));
      if (section==='payment-settlement' && cleanId.test(id??'')) {
        return write('approve','payment_settlement',id,data,()=>paymentFinance.settle(user.id,id,data));
      }
      if (section==='payment-review' && cleanId.test(id??'')) {
        return write('approve','payment_review',id,data,()=>paymentFinance.review(user.id,id,data));
      }
      if (section==='payment-dispute' && cleanId.test(id??'')) {
        return write('approve','payment_dispute',id,data,()=>paymentFinance.request(user.id,id,data,req.headers['idempotency-key'],true));
      }
      if (path==='/accounts') return write('approve','account_added','chart',data,()=>ledger.addAccount(data));
      if (path==='/journal') return write(['recognition','money_refund','chargeback','adjustment'].includes(data.kind)?'approve':'write','entry_created','journal',data,()=>ledger.manual(user.id,data,req.headers['idempotency-key']).then(safeEntry));
      if (section==='reverse' && cleanId.test(id ?? '')) return write('approve','entry_reversed',id,data,()=>ledger.reverse(user.id,id,data).then(safeEntry));
      if (path==='/imports/confirm') return write('write','bank_imported','csv',data,()=>ops.importCsv(user.id,data));
      if (path==='/tax/calendar') return write('approve','tax_calendar_added','calendar',data,()=>ops.insights.addCalendar(data));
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
