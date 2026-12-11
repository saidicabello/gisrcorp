import { reportFilters, pageNumber } from './control-ledger.mjs';
import { uuidPattern } from './billing-config.mjs';
import { exportControl } from './control-report.mjs';
import { problem } from './errors.mjs';

export function billingFile(res,file,ext,{inline=false,head=false}={}) {
  res.writeHead(200,{
    'Content-Type':ext==='pdf'?'application/pdf':'application/xml; charset=utf-8',
    'Content-Disposition':(inline&&ext==='pdf'?'inline':'attachment')+'; filename="'+file.name+'"',
    'Cache-Control':'private, no-store','Content-Length':file.bytes.length,'ETag':'"'+file.hash+'"',
    'X-Content-Type-Options':'nosniff',
  });
  return res.end(head?undefined:file.bytes);
}

export async function billingControl({path,req,res,params,billing,reports,read,write,input,access,user,send}) {
  const [,section,id,ext]=path.split('/');
  const method=req.method;
  if (method==='GET'||method==='HEAD') {
    if (section==='billing-config') {
      return read('settings',()=>id&&uuidPattern.test(id)?billing.config.auditVersions(id):billing.config.config(true));
    }
    if (section==='billing-document'&&uuidPattern.test(id??'')) {
      if (!ext) return read('documents',async()=>billing.detail(id,(await access.identity(user)).role==='owner'));
      await access.permission(user,'documents');
      return billingFile(res,await billing.file(id,ext),ext,{inline:params.get('view')==='inline',head:method==='HEAD'});
    }
    if (section==='billing-context') return read('tax',async()=>({profiles:(await billing.config.config(false)).profiles}));
    const filtered=()=>reports.filters(reportFilters(params),params);
    if (section==='billing-status') return read('summary',async()=>reports.statusCounts(await filtered()));
    if (section==='billing-customer'&&uuidPattern.test(id??'')) return read('documents',()=>billing.list(id));
    if (section==='billing-tax') return read('tax',async()=>reports.report(await filtered()));
    if (section==='billing-documents') return read('documents',async()=>reports.documents(await filtered(),pageNumber(params)));
    if (section==='billing-expenses') return read('tax',async()=>reports.expenses(await filtered(),pageNumber(params)));
    if (section==='billing-export') {
      const format=params.get('format')??'csv';
      if (!['csv','xlsx'].includes(format)||!['sales','purchases','tax','balances'].includes(id)) throw problem(400,'billing_export','Exportación inválida.');
      await access.permission(user,id==='sales'?'documents':id==='balances'?'ledger':'tax');
      const f=await filtered();
      const data=await reports.exportRows('billing-'+id,f);
      await access.audit(user.id,'billing_export',id);
      const buffer=exportControl(format,[['GISRCORP Billing · Uso interno'],['Emisor',f.issuerId],['Período',f.from,f.to,f.currency],...data]);
      res.writeHead(200,{
        'Content-Type':format==='csv'?'text/csv; charset=utf-8':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition':'attachment; filename="gisrcorp-billing-'+id+'.'+format+'"',
        'Cache-Control':'private, no-store','Content-Length':buffer.length,
      });
      return res.end(buffer);
    }
  }
  if (method==='POST') {
    if (path==='/billing-calculate') {
      await access.permission(user,'tax');
      const data=await input();
      const rule=data.issuerId&&await billing.config.rule(data.issuerId,data.day??'');
      return send(reports.calculate(data,rule||undefined));
    }
    await access.permission(user,'approve');
    const data=await input();
    const handle=(action,callback)=>write('approve',action,id??'billing',data,callback);
    const validId=uuidPattern.test(id??'');
    if (path==='/billing-config') return handle('billing_profile_version',()=>billing.config.save(user.id,data));
    if (section==='billing-close'&&validId) return handle('billing_issuer_closed',()=>billing.config.close(id));
    if (path==='/billing-series') return handle('billing_series',()=>billing.config.series(data));
    if (path==='/billing-rule') return handle('billing_rule',()=>billing.config.addRule(user.id,data));
    if (path==='/billing-uit') return handle('billing_uit',()=>billing.config.addUit(user.id,data));
    if (path==='/billing-expenses') return handle('billing_expense',()=>reports.expense(user.id,data));
    if (path==='/billing-movements') return handle('billing_movement',()=>reports.movement(user.id,data));
    if (path==='/billing-obligations') return handle('billing_obligation',()=>reports.obligation(user.id,data));
    if (section==='billing-obligation-close'&&validId) return handle('billing_obligation_closed',()=>reports.done(id));
    if (section==='billing-note'&&validId) return handle('billing_note',()=>billing.note(id,data,req.headers['idempotency-key']));
    if (section==='billing-retry'&&validId) return handle('billing_retry',()=>billing.retry(id));
    if (section==='billing-correction-close'&&validId) return handle('billing_review',()=>billing.closeRequest(id));
  }
  throw problem(404,'billing_route','Operación de Billing no disponible.');
}
