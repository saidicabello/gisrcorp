import './style.css';

const $ = id => document.getElementById(id);
const sections = {
  summary:['Resumen general','summary'], finance:['Finanzas','ledger'], accounting:['Contabilidad','ledger'],
  clients:['Clientes','clients'], costs:['Rentabilidad','costs'], vouchers:['Comprobantes','documents'],
  tax:['Tributación','tax'], security:['Seguridad','security'], infrastructure:['Infraestructura','infra'],
  settings:['Configuración','settings'], moderation:['Moderación','moderation'],
};
const statusNames = {
  recharge:'Recarga',expense:'Gasto',income:'Ingreso directo',recognition:'Reconocimiento',fee:'Comisión',settlement:'Liquidación',
  money_refund:'Reembolso monetario',chargeback:'Contracargo',adjustment:'Ajuste',reversal:'Reversión',
  demo:'Demostración',manual:'Manual',import:'Importado',estimate:'Estimado',approved:'Aprobado',pending:'Pendiente',rejected:'Rechazado',
};
const roles = {owner:'Propietario',accountant:'Contador',technical:'Administrador técnico',support:'Soporte',moderator:'Moderador'};
const date = value => new Intl.DateTimeFormat('es-PE',{timeZone:'America/Lima',dateStyle:'short',timeStyle:'short'}).format(new Date(value));
const day = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const filters = $('filters');
const dialog = $('operation');
const state = { identity:null, page:1, version:0, view:null, search:new URLSearchParams(), submit:null };

function node(tag,text,className) {
  const item=document.createElement(tag);
  if (text!=null) item.textContent=text;
  if (className) item.className=className;
  return item;
}
function button(text,callback) {
  const item=node('button',text);
  item.type='button';
  item.addEventListener('click',callback);
  return item;
}
function link(text,href) {
  const item=node('a',text,'link'); item.href=href; return item;
}
function message(id,text='',error=false) {
  $(id).textContent=text; $(id).dataset.error=String(error);
}
function data(form) { return Object.fromEntries(new FormData(form)); }
async function api(path,body,headers={}) {
  const options={credentials:'same-origin',cache:'no-store',headers};
  if (body!==undefined) {
    options.method='POST';
    if (body instanceof Blob) options.body=body;
    else { options.headers['Content-Type']='application/json'; options.body=JSON.stringify(body); }
  }
  const response=await fetch('/api/v1/control'+path,options);
  const result=await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error?.message ?? 'No se pudo completar la solicitud.'),{status:response.status});
  return result;
}
const allow = key => state.identity?.permissions.includes(key);
const currency = () => state.search.get('currency') || 'PEN';
const money = (minor,unit=currency()) => minor==null ? 'Pendiente' : new Intl.NumberFormat('es-PE',{style:'currency',currency:unit}).format(minor/100);
const query = path => path+'?'+state.search;
const named = value => statusNames[value] ?? value;

function table(columns,rows) {
  if (!rows.length) return node('p','Sin registros para esta consulta.','empty');
  const wrap=node('div',null,'table-wrap');
  const t=node('table'), head=node('thead'), body=node('tbody'), titles=node('tr');
  for (const [label] of columns) {
    const cell=node('th',label); cell.scope='col'; titles.append(cell);
  }
  head.append(titles); t.append(head,body); wrap.append(t);
  for (const row of rows) {
    const tr=node('tr');
    for (const [,value] of columns) {
      const rendered=typeof value==='function' ? value(row) : row[value];
      const cell=node('td');
      if (rendered instanceof Node) cell.append(rendered);
      else cell.textContent=rendered ?? '—';
      tr.append(cell);
    }
    body.append(tr);
  }
  return wrap;
}
function panel(title,...children) {
  const item=node('section',null,'panel'); item.append(node('h2',title),...children); return item;
}
function actions(...children) { const item=node('div',null,'actions'); item.append(...children); return item; }
function metrics(values) {
  const item=node('div',null,'metrics');
  for (const [label,value] of values) {
    const tile=node('div',null,'metric'); tile.append(node('span',label),node('strong',value)); item.append(tile);
  }
  return item;
}
function exports(label,dataset) {
  return actions(...['csv','xlsx'].map(format=>link(label+' '+format.toUpperCase(),
    '/api/v1/control'+query('/export/'+dataset)+'&format='+format)));
}

const field = (name,label,type='text',options={}) => ({name,label,type,...options});
const number = (name,label,value='0') => field(name,label,'number',{value});
const dateField = field('date','Fecha en Lima','date',{value:day()});
const totp = field('totp','Código TOTP nuevo','text',{pattern:'[0-9]{6}'});
const unit = field('currency','Moneda','select',{choices:['PEN','USD'],value:'PEN'});
function operation(title,fields,submit,{sensitive=true,label='Confirmar'}={}) {
  $('operation-title').textContent=title;
  $('operation-submit').textContent=label;
  $('operation-fields').replaceChildren(...[...fields,...(sensitive?[totp]:[])].map(f=>{
    const label=node('label',f.label);
    const input=node(f.type==='textarea'||f.type==='select'?f.type:'input');
    if (input.tagName==='INPUT') input.type=f.type;
    for (const choice of f.choices ?? []) input.append(node('option',choice));
    input.required=!f.optional;
    input.name=f.name;
    if (f.value!==undefined) input.value=f.value;
    if (f.pattern) { input.pattern=f.pattern; input.inputMode='numeric'; input.autocomplete='off'; }
    if (f.type==='file') input.accept='application/pdf';
    label.append(input); return label;
  }));
  message('operation-status');
  state.submit=submit;
  if (!dialog.open) dialog.showModal();
}
const jobKinds = ['expense','income','recognition','fee','settlement','money_refund','chargeback','adjustment'];
function manual() {
  const key=crypto.randomUUID();
  operation('Registrar un asiento',[
    field('kind','Tipo','select',{choices:allow('approve')?jobKinds:jobKinds.filter(kind=>!['recognition','money_refund','chargeback','adjustment'].includes(kind))}),dateField,unit,number('amountMinor','Importe en céntimos'),
    field('source','Origen','select',{choices:['manual','estimate']}),field('reference','Referencia'),field('description','Concepto','textarea'),
    field('category','Categoría','text',{optional:true}),field('supplier','Proveedor','text',{optional:true}),
    field('method','Medio de pago','text',{optional:true}),field('debit','Debe (solo ajuste)','text',{optional:true}),field('credit','Haber (solo ajuste)','text',{optional:true}),
    field('fxMicros','Tipo de cambio en millonésimas','number',{optional:true}),field('fxDate','Fecha del cambio','date',{optional:true}),
    field('fxOrigin','Fuente del cambio','text',{optional:true}),
  ],v=>api('/journal',{...v,amountMinor:Number(v.amountMinor),fx:v.fxMicros?{micros:Number(v.fxMicros),date:v.fxDate,origin:v.fxOrigin}:undefined},
    {'Idempotency-Key':key}));
}
function csvImport() {
  operation('Previsualizar liquidación CSV', [unit,field('csv','CSV con fecha, referencia, importe_menor','textarea')],async v=>{
    const report=await api('/imports/preview',v);
    operation('Confirmar importación',[],data=>api('/imports/confirm',{...v,totp:data.totp,digest:report.digest}));
    $('operation-fields').prepend(table([['Fecha','day'],['Referencia','reference'],['Importe',r=>money(r.amount,v.currency)]],report.rows));
    return false;
  },{sensitive:false,label:'Previsualizar'});
}
function taxRule() {
  operation('Añadir regla tributaria preliminar',[dateField,number('rate','Tasa en puntos básicos'),field('basis','Momento','select',{choices:['advance','recognition']}),
    field('classification','Clasificación','select',{choices:['taxable','exempt','other']}),field('inclusive','¿Precio incluye impuesto?','select',{choices:['Sí','No']}),
    field('reason','Justificación','textarea')],v=>api('/tax/rules',{...v,inclusive:v.inclusive==='Sí',rate:Number(v.rate)}));
}
function taxAdjustment() {
  operation('Registrar un ajuste tributario',[dateField,unit,number('amountMinor','Importe firmado en céntimos'),field('reference','Referencia'),
    field('documentEntry','ID del asiento con justificante','text',{optional:true}),field('reason','Justificación','textarea')],
    v=>api('/tax/adjustments',{...v,amountMinor:Number(v.amountMinor)}));
}
function cost(jobId) {
  const amounts=['hourlyMinor','preparationMs','inferenceMs','transferMs','idleMs','storageMinor','feeMinor','allocatedMinor','paidMinor'];
  const labels=['Tarifa por hora en céntimos','Preparación en ms','Inferencia en ms','Transferencia en ms','Inactividad en ms',
    'Almacenamiento en céntimos','Comisiones en céntimos','Asignación indirecta en céntimos','Precio pagado en céntimos'];
  operation('Registrar costo del trabajo',[field('gpu','GPU'),field('model','Modelo'),field('workflow','Workflow'),
    field('basis','Fuente','select',{choices:['estimated','measured','invoiced']}),unit,...amounts.map((key,i)=>number(key,labels[i])),
  ],v=>api('/costs',{...v,...Object.fromEntries(amounts.map(key=>[key,Number(v[key])])),jobId}));
}
function journalActions(entry) {
  const result=actions();
  if (allow('approve') && !entry.reversal_of && entry.kind!=='recharge') result.append(button('Revertir',()=>operation('Revertir asiento',[
    dateField,field('reason','Motivo','textarea')],v=>api('/reverse/'+entry.id,v))));
  if (allow('documents')) {
    result.append(link('PDF','/api/v1/control/document/'+entry.id));
    result.append(button('Adjuntar',()=>operation('Adjuntar justificante',[field('pdf','Archivo PDF','file')],
      v=>api('/document/'+entry.id,v.pdf,{'Content-Type':'application/pdf','X-Control-TOTP':v.totp}))));
  }
  return result;
}
const paymentsColumns=[['Orden','id'],['Importe',r=>money(r.amount_minor,r.currency)],['Estado',r=>named(r.status)],['Fecha',r=>date(r.created_at)],['Transacción','transaction_id']];
const journalColumns=[['Fecha',r=>date(r.occurred_at)],['Tipo',r=>named(r.kind)],['Importe',r=>money(r.amount_minor,r.currency)],['Debe','debit'],['Haber','credit'],
  ['Referencia','reference'],['Concepto','description'],['Proveedor','supplier'],['Acciones',journalActions]];
function financialChart(values) {
  const container=node('div');
  const recent=values.slice(-31);
  const max=Math.max(1,...recent.flatMap(row=>[Math.abs(row.income),Math.abs(row.expense)]));
  for (const row of recent) {
    const line=node('div',null,'chart-row'), bars=node('div');
    for (const [label,key] of [['Ingresos','income'],['Gastos','expense']]) {
      const bar=node('div',label+' '+money(row[key]),'bar '+key);
      bar.style.width=(Math.abs(row[key])*100/max)+'%'; bars.append(bar);
    }
    line.append(node('time',row.day),bars); container.append(line);
  }
  return values.length?container:node('p','Sin movimientos en este período.','empty');
}

const views = {
  async summary() {
    const s=await api(query('/summary'));
    const tax=allow('tax') ? await api(query('/tax')) : null;
    return [metrics([['Recargas netas',money(s.confirmed)],['Ingresos reconocidos',money(s.income)],
      ['Créditos pendientes',s.credits.available+s.credits.reserved],['Gastos',money(s.expense)],['Resultado operativo',money(s.result)],
      ['Flujo de caja del período',money(s.bank)],['Impuestos estimados',tax?.rules.length?money(tax.estimate):'Pendiente'],
      ['Órdenes pendientes',s.orders.find(row=>row.status==='pending')?.count??0],['Alertas de recarga',s.alerts]]),
    panel('Evolución diaria · Hasta 31 días con movimientos',financialChart(s.chart))];
  },
  async finance() {
    const [p,r]=await Promise.all([api(query('/payments')),api(query('/reconciliation'))]);
    return [panel('Recargas y pagos de demostración',exports('Recargas','recharges'),table(paymentsColumns,p)),
      panel('Conciliación de recargas',exports('Diferencias','reconciliation'),table([['Orden','id'],['Importe',r=>money(r.amount_minor)],['Diferencia','issue']],r.payments)),
      panel('Liquidaciones bancarias',allow('write')?actions(button('Importar CSV',csvImport)):node('div'),
        table([['Fecha','movement_date'],['Referencia','reference'],['Extracto',r=>money(r.amount_minor)],
          ['Libro',r=>money(r.posted_minor)],['Diferencia',r=>money(r.difference)]],r.bank))];
  },
  async accounting() {
    const [book,accounts]=await Promise.all([api(query('/journal')+'&page='+state.page),api('/accounts')]);
    const pager=actions();
    if (state.page>1) pager.append(button('Anterior',()=>{state.page--; void load();}));
    if (book.next) pager.append(button('Siguiente',()=>{state.page=book.next; void load();}));
    return [panel('Libro de movimientos',allow('write')?actions(button('Registrar asiento',manual)):node('div'),
      ...[['Asientos','journal'],['Ingresos','income'],['Egresos','expenses'],['Comisiones','fees'],['Reembolsos y contracargos','refunds'],['Créditos','credits']].map(r=>exports(...r)),
      table(journalColumns,book.rows),pager),
      panel('Catálogo preliminar de cuentas',allow('approve')?actions(button('Añadir cuenta',()=>operation('Añadir cuenta contable',[
        field('code','Código'),field('label','Nombre'),field('kind','Clase','select',{choices:['asset','liability','income','expense','equity']}),
      ],v=>api('/accounts',v)))):node('div'),table([['Código','code'],['Nombre','label'],['Clase','kind']],accounts))];
  },
  async clients() {
    return [panel('Cuentas comerciales',table([['Cuenta','id'],['Verificado',r=>r.verified_at?'Sí':'Pendiente'],['Disponible','available'],
      ['Reservado','reserved'],['Recargas','recharges'],['Solicitudes','requests']],await api('/clients')))];
  },
  async vouchers() {
    return [panel('Vouchers internos',table([['Identificador','id'],['Fecha',r=>date(r.recorded_at)],['Importe',r=>money(r.amount_minor,r.currency)],
      ['Correo','mail_status'],['PDF',r=>link('Descargar','/api/v1/control/voucher/'+r.id)]],await api(query('/vouchers'))))];
  },
  async tax() {
    const t=await api(query('/tax'));
    return [metrics([['Base preliminar',money(t.base)],['Impuesto de ventas',money(t.output)],['Estimación neta',money(t.estimate)],['Sin regla',t.unclassified]]),
      panel('Reglas tributarias preliminares',allow('approve')?actions(button('Añadir regla',taxRule),button('Registrar ajuste',taxAdjustment)):node('div'),exports('Estimación','tax'),
        table([['Vigencia','effective_on'],['Tasa',r=>r.rate_bps/100+' %'],['Momento','basis'],['Clasificación','classification'],['Motivo','reason']],t.rules)),
      panel('Ajustes y crédito fiscal documentado',table([['Fecha','day'],['Referencia','reference'],['Importe',r=>money(r.adjustment_minor,r.currency)],['Motivo','reason']],t.adjustments))];
  },
  async costs() {
    const c=await api(query('/costs'));
    return [metrics([['Trabajos exitosos',c.totals.successful],['Costo de fallos',money(c.totals.failed)],['Costos asignados',money(c.totals.allocated)],
      ['Punto de equilibrio estimado',c.totals.breakEven ?? 'Pendiente']]),
      panel('Comparación por modelo, GPU y duración',table([['Modelo','model'],['GPU','gpu'],['Segundos','seconds'],['Fuente','basis'],
        ['Trabajos','count'],['Costo total',r=>money(r.cost)]],c.groups)),
      panel('Costo y margen por generación',exports('Rentabilidad','costs'),table([['Trabajo','job_id'],['GPU','gpu'],['Modelo','model'],['Fuente','basis'],
      ['Segundos','seconds'],['Directo',r=>money(r.direct)],['Asignado',r=>money(r.allocated)],['Por segundo',r=>money(r.per_second)],['Margen',r=>money(r.margin)]],c.rows)),
      panel('Mediciones pendientes',table([['Trabajo','id'],['Segundos','seconds'],['Proporción','aspect'],['Estado','status'],['Acciones',r=>button('Registrar costo',()=>cost(r.id))]],c.pending))];
  },
  async security() {
    const [members,sessions,audit,alerts]=await Promise.all([api('/members'),api('/sessions'),api('/audit'),api('/alerts')]);
    const revoke=id=>operation('Revocar sesiones',[],v=>api('/sessions/revoke',{...v,id}));
    return [panel('Roles',actions(button('Asignar rol',()=>operation('Asignar rol',[
      field('userId','ID del administrador'),field('role','Rol','select',{choices:['accountant','technical','support','moderator','none']})],v=>api('/members',v)))),
      table([['ID','user_id'],['Rol',r=>roles[r.role]]],members)),
      panel('Sesiones administrativas',actions(button('Revocar todas',()=>revoke(null))),table([
        ['Actual',r=>r.current?'Sí':'No'],['Expira',r=>date(r.expiresAt)],['Acciones',r=>button('Revocar',()=>revoke(r.id))]],sessions)),
      panel('Avisos de seguridad de la demo',table([['Aviso','subject'],['Estado','status'],['Fecha',r=>date(r.createdAt)]],alerts)),
      panel('Auditoría',table([['Fecha',r=>date(r.occurred_at)],['Actor','actor_id'],['Acción','action'],['Recurso','resource'],['Resultado','outcome']],audit))];
  },
  async infrastructure() {
    const items=await api('/infrastructure');
    return [panel('Infraestructura',table([['Componente','name'],['Estado','value']],Object.entries(items).map(([name,value])=>({name,value:value==='pending'?'Pendiente de conexión':value}))))];
  },
  async settings() {
    const s=await api('/settings');
    return [panel('Tarifas de recarga de prueba',table([['Paquete','package_id'],['Versión','version'],['Créditos','credits'],['Importe',r=>money(r.amount_minor,r.currency)]],s.pricing)),
      panel('Categorías iniciales',node('p',s.categories.join(' · '))),panel('Permisos configurados',table([['Rol','role'],['Áreas','areas']],
        Object.entries(s.roles).map(([role,areas])=>({role:roles[role],areas:areas.join(', ')}))))];
  },
  async moderation() {
    const m=await api('/moderation');
    return [panel('Revisión pendiente',table([['Trabajo','id'],['Estado','status'],['Fecha',r=>date(r.created_at)]],m.pending))];
  },
};

async function load() {
  const version=++state.version;
  $('content').replaceChildren();
  message('status','Cargando…');
  try {
    const content=await views[state.view]();
    if (state.version===version) { $('content').replaceChildren(...content); message('status'); }
  } catch (error) {
    if (state.version!==version) return;
    if (error.status===401) return setIdentity(null);
    message('status',error.message,true);
  }
}

function route() {
  if (!state.identity) return;
  const key=location.hash.slice(1);
  const available=Object.keys(sections).filter(section=>allow(sections[section][1]));
  state.view=available.includes(key)?key:available[0];
  state.page=1;
  $('title').textContent=sections[state.view][0];
  $('filters').hidden=['clients','security','infrastructure','settings','moderation'].includes(state.view);
  for (const item of $('navigation').children) item.setAttribute('aria-current',item.hash==='#'+state.view?'page':'false');
  void load();
}

function setIdentity(identity) {
  state.identity=identity;
  document.querySelector('.environment').textContent=identity?.mode==='demo'?'Demostración · Datos sintéticos':'Control interno';
  $('workspace').hidden=!identity; $('login-view').hidden=Boolean(identity);
  if (!identity) { state.version++; $('content').replaceChildren(); dialog.close(); return; }
  $('navigation').replaceChildren(...Object.entries(sections).filter(([,value])=>allow(value[1])).map(([key,[label]])=>{
    const a=node('a',label); a.href='#'+key; return a;
  }));
  route();
}

$('login').addEventListener('submit',async event=>{
  event.preventDefault();
  const values=data(event.currentTarget);
  event.currentTarget.reset();
  try { message('login-error'); setIdentity(await api('/login',values)); }
  catch(error) { message('login-error',error.message,true); }
});
$('logout').addEventListener('click',async()=>{
  try { await api('/logout',{}); setIdentity(null); }
  catch(error) { message('status',error.message,true); }
});
$('reload').addEventListener('click',()=>void load());
filters.addEventListener('submit',event=>{
  event.preventDefault(); state.search=new URLSearchParams(data(filters)); state.page=1; void load();
});
filters.elements.period.addEventListener('change',()=>{
  if (filters.elements.period.value!=='custom') { filters.elements.from.value=''; filters.elements.to.value=''; }
});
$('operation-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const submit=$('operation-submit'); submit.disabled=true;
  try {
    const result=await state.submit(data(event.currentTarget));
    if (result!==false) { dialog.close(); await load(); }
  } catch(error) { message('operation-status',error.message,true); }
  finally { submit.disabled=false; }
});
window.addEventListener('hashchange',route);
api('/me').then(setIdentity,()=>setIdentity(null));
