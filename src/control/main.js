import './style.css';
import './visual-v2.css';
import '@fortawesome/fontawesome-free/css/fontawesome.min.css';
import '@fortawesome/fontawesome-free/css/solid.min.css';
import { chart, disposeCharts, heatmap } from './charts.js';
import { projectScenario } from './scenario.js';

const $ = id => document.getElementById(id);
const sections = {
  summary:['Resumen general','summary'], finance:['Finanzas','ledger'], accounting:['Contabilidad','ledger'],
  clients:['Clientes','clients'], costs:['Rentabilidad','costs'], vouchers:['Comprobantes','documents'],
  tax:['Tributación','tax'], security:['Seguridad','security'], infrastructure:['Infraestructura','infra'],
  settings:['Configuración','settings'], moderation:['Moderación','moderation'],
};
const icons = {summary:'chart-pie',finance:'wallet',accounting:'book',clients:'users',costs:'chart-line',vouchers:'receipt',
  tax:'building-columns',security:'shield-halved',infrastructure:'server',settings:'gear',moderation:'flag'};
const accountKinds = {asset:'Activo',liability:'Pasivo',equity:'Patrimonio',income:'Ingreso',expense:'Gasto'};
const permissions = {summary:'Resumen',ledger:'Libro',write:'Registrar asientos',clients:'Clientes',costs:'Costos',documents:'Documentos',
  tax:'Tributación',security:'Seguridad',infra:'Infraestructura',settings:'Configuración',moderation:'Moderación',approve:'Aprobar operaciones'};
const statusNames = {
  recharge:'Recarga',expense:'Gasto',income:'Ingreso directo',recognition:'Reconocimiento',fee:'Comisión',settlement:'Liquidación',
  money_refund:'Reembolso monetario',chargeback:'Contracargo',adjustment:'Ajuste',reversal:'Reversión',
  demo:'Demostración',manual:'Manual',import:'Importado',estimate:'Estimado',approved:'Aprobado',pending:'Pendiente',rejected:'Rechazado',
  asset:accountKinds.asset,liability:accountKinds.liability,equity:accountKinds.equity, clearing:'Pasarelas por liquidar',credits:'Obligaciones por créditos',bank:'Caja y bancos',
  estimated:'Estimado',measured:'Medido',invoiced:'Facturado',active:'Activo',inactive:'Inactivo',completed:'Completado',
  simulated:'Simulado',queued:'En cola',sending:'Procesando',failed:'Fallido',sent:'Enviado',accepted:'Aceptado',
  delivered:'Entregado',expired:'Vencido',suppressed:'Suprimido',missing:'Sin correo',cancelled:'Cancelado',
  processing:'Procesando',validating:'Validando',in_review:'En revisión',open:'Abierto',resolved:'Resuelto',
  advance:'Anticipo', taxable:'Gravada', exempt:'Exonerada', other:'Otra', verification:'Verificación',
  registration:'Registro',grant:'Acreditación',purchase:'Recarga',reserve:'Reserva',capture:'Consumo',refund:'Devolución de créditos',
  allow:'Permitida',review:'En revisión',reject:'Rechazada',none:'Sin rol',
  access:'Acceso a datos',delete:'Eliminación de datos',correct:'Corrección de datos',local:'Local',disconnected:'Desconectado',
  ok:'Correcto',denied:'Denegado',login:'Inicio de sesión',logout:'Cierre de sesión',export:'Exportación',download:'Descarga',
  owner_bootstrap:'Alta del propietario',recovery_rotated:'Rotación de recuperación',credentials_rotated:'Rotación de credenciales',
  account_added:'Alta de cuenta',document_attached:'Justificante adjunto',entry_created:'Asiento registrado',entry_reversed:'Asiento revertido',
  bank_imported:'Extracto importado',tax_rule:'Regla tributaria',tax_adjustment:'Ajuste tributario',tax_calendar_added:'Recordatorio agregado',
  cost_registered:'Costo registrado',member_updated:'Membresía actualizada',session_revoked:'Sesión revocada',
  missing_confirmation:'Falta confirmación',missing_entry:'Falta asiento',amount_mismatch:'Importe diferente',missing_voucher:'Falta voucher',missing_credit:'Faltan créditos',
  confirmed:'Confirmado',created:'Creado',requires_authentication:'Requiere autenticación',authorized:'Autorizado',
  captured:'Capturado, falta confirmar',refund_pending:'Reembolso pendiente',partially_refunded:'Reembolso parcial',refunded:'Reembolsado',
  in_dispute:'En disputa',requires_review:'Requiere revisión',dispute:'Disputa',requested:'Solicitado',
  'demo-alternative':'Pasarela alterna demo','demo-card':'Tarjeta simulada','demo-wallet':'Billetera simulada','demo-transfer':'Transferencia simulada',
  'mercado-pago':'Mercado Pago',culqi:'Culqi',izipay:'Izipay',niubiz:'Niubiz',disabled:'Deshabilitado',approve:'Aprobar',
  webhook:'Webhook',simulator:'Simulador',checkout:'Sesión de pago',duplicate:'Duplicado',invalid:'Inválido',
  invalid_payment_signature:'Firma inválida',payment_provider_state:'Estado incompatible',payment_event_mismatch:'Importe, moneda o comercio incompatibles',
  payment_event_conflict:'Identificador repetido con datos distintos',stale_payment_event:'Firma fuera de ventana',disconnect:'Desconexión simulada',
  payment_settlement:'Liquidación simulada',payment_fee_version:'Tarifa de pasarela versionada',payment_review:'Revisión de pago',
  payment_dispute:'Incidencia de pago',payment_confirmed:'Pago confirmado',
  provider_rate_limit:'Límite del proveedor',provider_temporary:'Error temporal del proveedor',provider_rejected:'Rechazo del proveedor',
  provider_unavailable:'Proveedor no disponible',recipient_not_verified:'Destinatario sin verificar',retry_window_exhausted:'Agotó los reintentos',

};
const roles = {operator:'Operaciones de Studio',owner:'Propietario',accountant:'Contador',technical:'Administrador técnico',support:'Soporte',moderator:'Moderador'};
const limaDate = new Intl.DateTimeFormat('es-PE',{timeZone:'America/Lima',dateStyle:'short',timeStyle:'short'});
const date = value => value==null ? '—' : limaDate.format(new Date(value));
const decimal = value => new Intl.NumberFormat('es-PE',{maximumFractionDigits:2}).format(value);
const integer = value => new Intl.NumberFormat('es-PE',{maximumFractionDigits:0}).format(value??0);
const day = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const filters = $('filters');
const dialog = $('operation');
const state = { identity:null, page:1, version:0, view:null, search:new URLSearchParams(), submit:null, customer:null, paymentMode:false, paymentFilters:{} };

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
function query(path,extra={}) {
  const search=new URLSearchParams(state.search);
  for (const [key,value] of Object.entries(extra)) search.set(key,value);
  return path+'?'+search;
}
const named = value => {
  if (value==null || value==='') return '—';
  if (value.startsWith('role_changed:')) return 'Rol actualizado · '+(roles[value.slice(13)]??statusNames.none);
  return statusNames[value] ?? roles[value] ?? (value.includes('_')?'Referencia interna':value);
};

function table(columns,rows) {
  if (!rows.length) return node('p','Sin registros para esta consulta.','empty');
  const wrap=node('div',null,'table-wrap');
  wrap.tabIndex=0; wrap.setAttribute('aria-label','Tabla de datos desplazable');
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
function icon(name) {
  const item=node('i',null,'fa-solid fa-'+name);
  item.setAttribute('aria-hidden','true');
  return item;
}
function panel(title,...children) {
  const item=node('section',null,'panel'); item.append(node('h2',title),...children.filter(Boolean)); return item;
}
function split(left,right,even=false) {
  const item=node('div',null,even?'split even':'split'); item.append(left,right); return item;
}
function actions(...children) { const item=node('div',null,'actions'); item.append(...children.filter(Boolean)); return item; }
function notice(value) { return node('p',value,'notice'); }
function fold(title,...children) {
  const options=children.at(-1) instanceof Node ? {} : children.pop();
  const item=node('details',null,'fold');
  item.open=options?.open===true;
  item.append(node('summary',title),...children.filter(Boolean));
  return item;
}
function pill(label,tone) {
  const item=node('span',label,'status-pill');
  if (tone) item.dataset.tone=tone;
  return item;
}
function status(value) {
  const tone=['active','approved','sent','simulated','ok','completed','local','resolved'].includes(value)?'good'
    : ['failed','rejected','denied'].includes(value)?'bad':'warn';
  return pill(named(value),tone);
}
function showRecord(title,fields,extra=null) {
  $('record-title').textContent=title;
  const grid=node('div',null,'record-layout');
  for (const [label,value] of fields) {
    const item=node('div'), result=node('strong');
    if (value instanceof Node) result.append(value);
    else result.textContent=value??'—';
    item.append(node('span',label),result); grid.append(item);
  }
  $('record-body').replaceChildren(grid,...(extra?[extra]:[]));
  if (!$('record').open) $('record').showModal();
}
function identifier(value) {
  if (!value) return '—';
  const id=String(value), content=node('span',null,'row-id');
  const copy=button(id.slice(0,11)+'…',async()=>{
    try { await navigator.clipboard.writeText(id); message('status','Identificador copiado.'); copy.textContent='Copiado'; }
    catch { showRecord('Identificador',[['Valor',id]]); }
  });
  copy.title='Copiar identificador';
  copy.setAttribute('aria-label','Copiar identificador '+id);
  content.append(copy);
  return content;
}
function compact(value) { return value==null?'—':String(value).length>28?identifier(value):value; }
function change(current,prior) {
  if (!prior) return current?'Sin base comparable':'Sin variación';
  const ratio=(current-prior)*100/Math.abs(prior);
  return (ratio>0?'↑ ':ratio<0?'↓ ':'')+decimal(ratio)+' % · período anterior';
}
function metrics(values) {
  const item=node('div',null,'metrics');
  for (const [label,value,detail,mark] of values) {
    const tile=node('div',null,'metric');
    tile.append(node('span',label),node('strong',String(value??'—')));
    if (mark) { const visual=icon(mark); visual.classList.add('value-icon'); tile.append(visual); }
    if (detail) tile.append(node('small',detail,detail.startsWith('↑')?'delta-up':detail.startsWith('↓')?'delta-down':''));
    item.append(tile);
  }
  return item;
}
function reportMenu(entries,extra={}) {
  const menu=node('details',null,'report-menu'), body=node('div',null,'report-links');
  menu.append(node('summary','Exportar reportes'),body);
  for (const [label,dataset] of entries) {
    const row=node('div',null,'report-row'); row.append(node('span',label));
    for (const format of ['csv','xlsx']) {
      const item=link(format.toUpperCase(),'/api/v1/control'+query('/export/'+dataset,{...extra,format}));
      item.setAttribute('aria-label',label+' '+format.toUpperCase()); row.append(item);
    }
    body.append(row);
  }
  return menu;
}
function matrix(rolesMap) {
  return table([['Capacidad','label'],...Object.entries(roles).map(([key,label])=>[label,row=>rolesMap[key]?.includes(row.key)?'Sí':'—'])],
    Object.entries(permissions).map(([key,label])=>({key,label})));
}

const field = (name,label,type='text',options={}) => ({name,label,type,...options});
const number = (name,label,value='0') => field(name,label,'number',{value});
const moneyField = (name,label,minor=0) => field(name,label,'text',{value:(minor/100).toFixed(2),inputMode:'decimal'});
function monetaryMinor(value) {
  const normalized = String(value).trim().replace(/^(?:S\/|US\$|\$)\s*/, '').replace(',', '.');
  if (!/^-?\d{1,10}(?:\.\d{1,2})?$/.test(normalized)) throw new Error('Escribe un importe con hasta dos decimales.');
  const negative = normalized.startsWith('-');
  const [units,fraction=''] = normalized.replace(/^-/,'').split('.');
  return (negative?-1:1)*(Number(units)*100+Number(fraction.padEnd(2,'0')));
}
const dateField = field('date','Fecha en Lima','date',{value:day()});
const totp = field('totp','Código TOTP nuevo','text',{pattern:'[0-9]{6}'});
const unit = field('currency','Moneda','select',{choices:['PEN','USD'],value:'PEN'});
function operation(title,fields,submit,{sensitive=true,label='Confirmar'}={}) {
  $('record').close();
  $('operation-title').textContent=title;
  $('operation-submit').textContent=label;
  $('operation-fields').replaceChildren(...[...fields,...(sensitive?[totp]:[])].map(f=>{
    const label=node('label',f.label);
    const input=node(f.type==='textarea'||f.type==='select'?f.type:'input');
    if (input.tagName==='INPUT') input.type=f.type;
    for (const choice of f.choices ?? []) {
      const option=node('option',named(choice));option.value=choice;input.append(option);
    }
    input.required=!f.optional;
    input.name=f.name;
    if (f.value!==undefined) input.value=f.value;
    if (f.pattern) { input.pattern=f.pattern; input.inputMode='numeric'; input.autocomplete='off'; }
    if (f.inputMode) input.inputMode=f.inputMode;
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
    field('kind','Tipo','select',{choices:allow('approve')?jobKinds:jobKinds.filter(kind=>!['recognition','money_refund','chargeback','adjustment'].includes(kind))}),dateField,unit,moneyField('amountMinor','Importe'),
    field('source','Origen','select',{choices:['manual','estimate']}),field('reference','Referencia'),field('description','Concepto','textarea'),
    field('category','Categoría','text',{optional:true}),field('supplier','Proveedor','text',{optional:true}),
    field('method','Medio de pago','text',{optional:true}),field('debit','Debe (solo ajuste)','text',{optional:true}),field('credit','Haber (solo ajuste)','text',{optional:true}),
    field('fxMicros','Tipo de cambio en millonésimas','number',{optional:true}),field('fxDate','Fecha del cambio','date',{optional:true}),
    field('fxOrigin','Fuente del cambio','text',{optional:true}),
  ],v=>api('/journal',{...v,amountMinor:monetaryMinor(v.amountMinor),fx:v.fxMicros?{micros:Number(v.fxMicros),date:v.fxDate,origin:v.fxOrigin}:undefined},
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
  operation('Registrar un ajuste tributario',[dateField,unit,moneyField('amountMinor','Importe con signo'),field('reference','Referencia'),
    field('documentEntry','ID del asiento con justificante','text',{optional:true}),field('reason','Justificación','textarea')],
    v=>api('/tax/adjustments',{...v,amountMinor:monetaryMinor(v.amountMinor)}));
}
function cost(jobId) {
  const amounts=['hourlyMinor','preparationMs','inferenceMs','transferMs','idleMs','storageMinor','feeMinor','allocatedMinor','paidMinor'];
  const labels=['Tarifa por hora en céntimos','Preparación en ms','Inferencia en ms','Transferencia en ms','Inactividad en ms',
    'Almacenamiento en céntimos','Comisiones en céntimos','Asignación indirecta en céntimos','Precio pagado en céntimos'];
  operation('Registrar costo del trabajo',[field('gpu','GPU'),field('model','Modelo'),field('workflow','Workflow'),
    field('basis','Fuente','select',{choices:['estimated','measured','invoiced']}),unit,...amounts.map((key,i)=>key==='paidMinor'?field(key,labels[i],'number',{optional:true}):number(key,labels[i])),
  ],v=>api('/costs',{...v,...Object.fromEntries(amounts.map(key=>[key,key==='paidMinor' && v[key]===''?null:Number(v[key])])),jobId}));
}
function journalActions(entry) {
  const result=actions();
  if (allow('approve') && !entry.reversal_of && !entry.reversed_by && entry.kind!=='recharge') result.append(button('Revertir',()=>operation('Revertir asiento',[
    dateField,field('reason','Motivo','textarea')],v=>api('/reverse/'+entry.id,v))));
  if (allow('documents')) {
    if (entry.has_document) result.append(link('Descargar justificante','/api/v1/control/document/'+entry.id));
    else result.append(button('Adjuntar justificante',()=>operation('Adjuntar justificante',[field('pdf','Archivo PDF','file')],
      v=>api('/document/'+entry.id,v.pdf,{'Content-Type':'application/pdf','X-Control-TOTP':v.totp}))));
  }
  return result;
}
const orderColumns=[['Orden',r=>identifier(r.id)],['Importe',r=>money(r.amount_minor,r.currency)],['Estado',r=>status(r.status)],
  ['Fecha',r=>date(r.created_at)],['Detalle',r=>button('Ver operación',()=>void openPayment(r.id))]];
const journalColumns=[['Fecha',r=>date(r.occurred_at)],['Tipo',r=>named(r.kind)],['Importe',r=>money(r.amount_minor,r.currency)],
  ['Debe','debit_label'],['Haber','credit_label'],['Referencia',r=>compact(r.reference)],['Detalle',r=>button('Ver asiento',()=>openEntry(r))]];
const showPage=(current,next,total)=>actions(
  ...(current>1?[button('Anterior',()=>setPage(current-1))]:[]),
  node('small',total==null?'Página '+current:'Página '+current+' de '+total),
  ...(next?[button('Siguiente',()=>setPage(typeof next==='number'?next:current+1))]:[]),
);
function setPage(page) { state.page=page; void load(); }
function openEntry(r) {
  showRecord('Detalle del asiento',[
    ['Identificador',identifier(r.id)],['Fecha en Lima',date(r.occurred_at)],['Tipo',named(r.kind)],['Origen',named(r.source)],
    ['Importe',money(r.amount_minor,r.currency)],['Debe',r.debit_label],['Haber',r.credit_label],['Concepto',r.description],
    ['Referencia',compact(r.reference)],['Categoría',r.category],['Proveedor',r.supplier],['Medio de pago',named(r.method)],
    ...(r.fx_micros?[['Cambio proporcionado',decimal(r.fx_micros/1e6)],['Fecha del cambio',r.fx_date],['Fuente',r.fx_origin]]:[]),
    ...(r.reversal_of?[['Revierte a',identifier(r.reversal_of)]]:[]),
    ...(r.reversed_by?[['Revertido por',identifier(r.reversed_by)]]:[]),
  ],journalActions(r));
}
async function openPayment(id) {
  const scope=state.version;
  try {
    const r=await api('/payments/'+id);
    if (scope!==state.version) return;
    showRecord('Detalle de la operación',[
      ['Orden',identifier(r.id)],['Estado',status(r.status)],['Importe',money(r.amount_minor,r.currency)],
      ['Créditos',r.credits],['Fecha de orden',date(r.created_at)],['Confirmación',date(r.recorded_at)],
      ['Transacción',compact(r.transaction_id)],['Proveedor',named(r.provider)],
    ],r.voucher_id&&allow('documents')?voucherActions(r.voucher_id):null);
  } catch (error) { if (scope===state.version) message('status',error.message,true); }
}
function voucherActions(id) {
  const base='/api/v1/control/voucher/'+encodeURIComponent(id);
  const preview=link('Vista PDF',base+'?view=inline');
  preview.target='_blank'; preview.rel='noopener';
  return actions(preview,link('Descargar PDF',base));
}
function incomeTrend(chartData) {
  return chart('Evolución financiera',chartData.map(r=>r.period),[
    {name:'Ingresos reconocidos',data:chartData.map(r=>r.income)},
    {name:'Gastos efectivos',data:chartData.map(r=>r.expense),color:'#efab73'},
    {name:'Flujo de caja',data:chartData.map(r=>r.bank),color:'#79aaff'},
    {name:'Gastos estimados',data:chartData.map(r=>r.estimateExpense),color:'#c8a1ff'},
  ],{format:money});
}
function distribution(title,rows,format=integer) {
  const visible=rows.filter(r=>r.value!==0);
  const top=visible.slice(0,6);
  if (visible.length>6) top.push({label:'Otros',value:visible.slice(6).reduce((sum,r)=>sum+r.value,0)});
  const negative=top.some(r=>r.value<0);
  return chart(title,top.map(r=>r.label),[{name:title,data:top.map(r=>r.value)}],
    {type:negative?'bar':'doughnut',horizontal:negative,format});
}
function bridgeChart(b) {
  let running=b.gross;
  const deductions=[b.fees,b.refunds,b.chargebacks].map(amount=>{ const start=running; running-=amount; return [start,running]; });
  return chart('Del cobro bruto a la liquidación',[
    'Cobro bruto','Comisión','Reembolsos','Contracargos','Neto esperado','Abono registrado',
  ],[{name:'Importe acumulado',data:[[0,b.gross],...deductions,[0,b.expected],[0,b.settlements]],
    colors:['#4ce6bd','#f3a879','#f3a879','#f3a879','#75adf9','#c597ff']}],{type:'bar',format:money});
}
const countBy=(rows,key,status)=>rows.find(row=>row[key]===status)?.count??0;
const paging = path => query(path,{page:state.page});

const payStates=['created','pending','requires_authentication','authorized','captured','confirmed','rejected','cancelled','expired',
  'refund_pending','partially_refunded','refunded','in_dispute','chargeback','requires_review'];
function financeTabs() {
  return actions(...[['Libro y conciliación',false],['Motor de pagos',true]].map(([label,selected])=>{
    const item=button(label,()=>{state.paymentMode=selected;setPage(1);});
    item.setAttribute('aria-pressed',String(state.paymentMode===selected));
    if (state.paymentMode===selected) item.classList.add('primary');
    return item;
  }));
}
function paymentFilterForm(config) {
  const form=node('form',null,'payments-filters');
  const fields=[['provider','Proveedor',['',...config.providers.map(p=>p.id)]],
    ['method','Método',['',...Object.keys(config.methods)]],['status','Estado',['',...payStates]],['client','ID del cliente',null]];
  for (const [key,label,options] of fields) {
    const wrap=node('label',label), input=node(options?'select':'input');
    input.name=key;
    if (options) {
      for (const choice of options) {
        const option=node('option',choice?named(choice):'Todos');
        option.value=choice; input.append(option);
      }
    } else input.maxLength=36;
    input.value=state.paymentFilters[key]??'';
    wrap.append(input); form.append(wrap);
  }
  const submit=node('button','Aplicar filtros de pagos');submit.type='submit';
  form.append(submit);
  form.addEventListener('submit',event=>{event.preventDefault();state.paymentFilters=data(form);setPage(1);});
  return form;
}
function paymentAdjustment(row) {
  const key=crypto.randomUUID();
  operation('Registrar incidencia simulada',[
    field('kind','Tipo','select',{choices:['dispute','chargeback']}),moneyField('amountMinor','Importe',row.amount_minor),
    field('reason','Motivo','textarea'),field('evidenceId','ID de justificante PDF','text',{optional:true}),
  ],d=>api('/payment-dispute/'+row.id,{...d,amountMinor:monetaryMinor(d.amountMinor)},{'Idempotency-Key':key}));
}
function paymentReview(row,decision) {
  operation(decision==='approve'?'Aprobar operación simulada':'Cerrar solicitud sin movimiento',[
    field('reason','Decisión y motivo','textarea'),field('evidenceId','ID de justificante PDF','text',{optional:true}),
  ],d=>api('/payment-review/'+row.id,{...d,decision}));
}
function paymentSettle(row) {
  operation('Registrar liquidación simulada',[{...dateField,value:day()},field('reference','Referencia bancaria'),
    number('feeMinor','Comisión efectivamente cobrada en céntimos',row.estimated_fee??0),
    number('bankMinor','Abono bancario en céntimos',Math.max(0,row.expected_net))],
  d=>api('/payment-settlement/'+row.id,{...d,feeMinor:Number(d.feeMinor),bankMinor:Number(d.bankMinor)}));
}
function paymentFee() {
  operation('Añadir versión de comisión simulada',[
    field('method','Método','select',{choices:['demo-card','demo-wallet','demo-transfer']}),{...dateField,name:'effectiveOn',value:day()},
    number('rateBps','Comisión porcentual en puntos básicos'),number('fixedMinor','Comisión fija en céntimos'),
    number('taxBps','Impuesto en puntos básicos'),number('additionalMinor','Cargos adicionales en céntimos'),
  ],d=>api('/payment-fees',{...d,currency:'PEN',provider:d.method==='demo-transfer'?'demo-alternative':'demo',
    rateBps:Number(d.rateBps),fixedMinor:Number(d.fixedMinor),taxBps:Number(d.taxBps),additionalMinor:Number(d.additionalMinor)}));
}
function showPaymentEngine(row) {
  showRecord('Detalle de GISRCORP Payments',[
    ['Orden',identifier(row.id)],['Cliente',identifier(row.client)],['Paquete',row.package_id+' · v'+row.package_version],
    ['Fecha',date(row.created_at)],['Importe',money(row.amount_minor,row.currency)],['Créditos',row.credits],['Estado',status(row.state)],
    ['Transacción',compact(row.transaction_id)],['Método',named(row.method)],['Pasarela',named(row.adapter)],
    ['Comisión estimada',money(row.estimated_fee)],['Comisión efectiva',money(row.actual_fee)],['Neto esperado',money(row.expected_net)],
    ['Liquidación',row.settlement_ref],['Fecha de liquidación',row.settled_on],['Abono',money(row.bank_minor)],['Diferencia de pasarela',money(row.difference)],
    ['Diferencia contra extracto',money(row.bank_difference)],['Devoluciones',money(row.refunded)],['Contracargos',money(row.chargeback)],
  ],actions(row.voucher_id&&allow('documents')?voucherActions(row.voucher_id):null,
    allow('approve')&&state.identity.mode==='demo'&&row.base_status==='approved'&&!row.settlement_ref?button('Registrar liquidación',()=>paymentSettle(row)):null,
    allow('approve')&&state.identity.mode==='demo'&&row.base_status==='approved'?button('Registrar disputa o contracargo',()=>paymentAdjustment(row)):null));
}
async function paymentDashboard() {
  const scope={status:'',...state.paymentFilters,page:state.page};
  const [p,a,c]=await Promise.all([api(query('/payment-engine',scope)),api(query('/payment-activity',scope)),api('/payment-providers')]);
  const t=p.totals, decided=t.approved+t.rejected;
  const ratio=decided?decimal(t.approved/decided*100)+' %':'—';
  const providerParts=p.providers.map(row=>({label:named(row.label),value:row.count}));
  const methodParts=p.methods.map(row=>({label:named(row.label),value:row.count}));
  return [financeTabs(),paymentFilterForm(c),
    metrics([['Volumen confirmado',money(t.volume)],['Aprobados',integer(t.approved)],['Rechazados',integer(t.rejected)],
      ['Pendientes',integer(t.pending)],['Tasa de aprobación',ratio],['Comisiones estimadas',money(t.estimatedFees)],
      ['Comisiones efectivas',money(t.actualFees)],['Pendiente de liquidación',money(t.awaiting)],['Abonado al banco',money(t.bank)],
      ['Reembolsado',money(t.refunds)],['Contracargos',money(t.chargebacks)],['Diferencias',integer(t.differences)]]),
    t.differences?notice('Hay diferencias que requieren revisión contable.'):null,
    chart('Evolución de cobros y abonos',p.history.map(row=>row.period),[
      {name:'Volumen confirmado',data:p.history.map(row=>row.volume)}, {name:'Abono',data:p.history.map(row=>row.bank)}],{format:money}),
    split(distribution('Órdenes por proveedor',providerParts),distribution('Órdenes por método',methodParts),true),
    panel('Órdenes comerciales',reportMenu([['Órdenes de pago','payment-engine']],scope),
      fold('Consultar órdenes',table([['Orden',r=>identifier(r.id)],['Fecha',r=>date(r.created_at)],['Estado',r=>status(r.state)],
        ['Importe',r=>money(r.amount_minor)],['Proveedor',r=>named(r.adapter)],['Método',r=>named(r.method)],['Diferencia',r=>money(r.difference)],
        ['Detalle',r=>button('Ver orden',()=>showPaymentEngine(r))]],p.rows),{open:true}),
      showPage(state.page,p.next??a.next)),
    panel('Eventos y revisión',
      fold('Historial de webhooks y simulación',table([['Fecha',r=>date(r.received_at)],['Origen',r=>named(r.channel)],
        ['Proveedor',r=>named(r.adapter)],['Estado',r=>status(r.state)],['Orden',r=>identifier(r.order_id)],
        ['Resultado',r=>named(r.code)]],a.events)),
      fold('Devoluciones, disputas y contracargos',table([['Orden',r=>identifier(r.order_id)],['Tipo',r=>named(r.kind==='refund'?'money_refund':r.kind)],
        ['Estado',r=>status(r.state)],['Importe',r=>money(r.amount_minor)],['Motivo','reason'],['Créditos retirados','credits_removed'],
        ['Evidencia',r=>r.evidence_id&&allow('documents')?link('Vista PDF','/api/v1/control/document/'+r.evidence_id+'?view=inline'):null],
        ['Decisión',r=>allow('approve')&&state.identity.mode==='demo'&&['requested','requires_review'].includes(r.state)
          ?actions(r.kind!=='dispute'?button('Aprobar',()=>paymentReview(r,'approve')):null,button('Cerrar sin cargo',()=>paymentReview(r,'reject'))):r.decision]],a.reviews))),
    panel('Pasarelas y comisiones',actions(allow('approve')&&state.identity.mode==='demo'?button('Versionar tarifa simulada',paymentFee):null),
      ...c.providers.map(provider=>fold(provider.name+' · '+(provider.connected?'Simulada':'Desconectada'),
        metrics([['Modo',provider.mode==='demo'?'Demostración':'Deshabilitado'],
          ['Credenciales',provider.connected?'Locales':'Sin configurar'],['Verificación comercial',provider.mode==='demo'?'No aplica':'Pendiente'],
          ['Métodos',provider.methods.map(named).join(', ')||'Pendiente'],['Monedas',provider.currencies.join(', ')||'Pendiente'],
          ['Devoluciones',provider.mode==='demo'?'Simuladas':'Sin verificar'],
          ['Último webhook',provider.last?date(provider.last.received_at):'Sin eventos'],
          ['Estado del webhook',provider.last?named(provider.last.state):'Pendiente'],['Resultado reciente',provider.last?named(provider.last.code):'—']]),
        table([['Vigente desde','effective_on'],['Método',r=>named(r.method)],['Porcentaje',r=>decimal(r.rate_bps/100)+' %'],
          ['Cargo fijo',r=>money(r.fixed_minor,r.currency)],['Impuesto',r=>decimal(r.tax_bps/100)+' %'],['Adicional',r=>money(r.additional_minor,r.currency)]],provider.rules)))),
  ].filter(Boolean);
}

const billKind={receipt:'Boleta',invoice:'Factura',credit_note:'Nota de crédito',debit_note:'Nota de débito'};
const billLabel={...billKind,current:'Perfil actual',planned:'Empresa prevista',demo:'Emisor ficticio',production_candidate:'Candidato a producción',
  natural_no_business:'Persona natural sin negocio',natural_business:'Persona natural con negocio',legal:'Persona jurídica',eirl:'E.I.R.L.',sac:'S.A.C.',other:'Otra',
  none:'Sin régimen empresarial',rmt:'RMT',general:'Régimen general',habido:'Habido',active:'Activo',pending:'Pendiente',unverified:'Sin verificar',verified:'Declarado en ficha',
  see_contribuyente:'SEE del contribuyente',pse:'PSE',ose:'OSE',facturador:'Facturador SUNAT',demo_test:'Simulador',
  simulated_accepted:'Aceptado en simulación',simulated_rejected:'Rechazado en simulación',prepared:'Preparado',technical_error:'Error técnico',
  requires_review:'Requiere revisión',taxable:'Gravada',exempt:'Exonerada',unaffected:'Inafecta',export_review:'Exportación por validar',
  payment:'Al cobro, supuesto de prueba',service_review:'Prestación por validar',manual_review:'Revisión manual',
  included:'IGV incluido',excluded:'IGV excluido',paid:'Pagado',accrued:'Devengado',estimated:'Estimado',business:'Empresarial',personal:'Personal',
  local:'Local',foreign:'Extranjero',deductible:'Deducible preliminar',non_deductible:'No deducible',asset:'Activo',unclassified:'Sin clasificar',
  net_income:'Ingreso neto tributario',advance_paid:'Pago a cuenta realizado',vat_paid:'IGV pagado',vat_opening_credit:'Saldo inicial de IGV',
  rmt_adjustment:'Ajuste de renta',loss_validated:'Pérdida sustentada',cash_operating_reserve:'Provisión de gastos',
  mock_accepted:'Respuesta de prueba favorable',mock_rejected:'Respuesta de prueba rechazada',technical_failure:'Fallo técnico',policy_review:'Criterio pendiente',
  retry_exhausted:'Reintentos agotados',manual_retry:'Reintento autorizado',
  billing_profile_version:'Versión de perfil fiscal',billing_issuer_closed:'Cierre de perfil fiscal',billing_series:'Serie registrada',
  billing_rule:'Regla de Billing versionada',billing_uit:'UIT registrada',billing_expense:'Gasto clasificado',billing_movement:'Referencia tributaria registrada',
  billing_obligation:'Obligación registrada',billing_obligation_closed:'Obligación revisada',billing_note:'Nota de prueba registrada',
  billing_review:'Corrección revisada',billing_retry:'Reintento de Billing',billing_export:'Informe de Billing exportado',
};
Object.assign(statusNames,billLabel);
const fiscalFields=[
  ['ruc','RUC'],['entityType','Tipo de contribuyente',['natural_no_business','natural_business','legal','eirl','sac','other']],
  ['fiscalName','Nombre fiscal'],['tradeName','Nombre comercial'],['address','Domicilio'],['ubigeo','Ubigeo'],['country','País ISO'],
  ['activity','Actividad principal / CIIU por validar'],['secondary','Actividades secundarias'],['regime','Régimen',['pending','none','rmt','general','other']],
  ['startsOn','Inicio efectivo','date'],['regimeOn','Acogimiento efectivo','date'],['condition','Condición',['pending','habido','other']],
  ['status','Estado',['pending','active','other']],['representative','Representante legal'],
  ['fiscalEmail','Correo fiscal','email'],['businessEmail','Correo comercial','email'],['electronic','Emisión electrónica',['pending','unverified','verified']],
  ['system','Sistema seleccionado',['pending','see_contribuyente','pse','ose','facturador','other']],
  ['currencies','Monedas separadas por coma'],['information','Información complementaria'],
];
const billScope=()=>({issuer:state.billingIssuer||'',status:''});
const billQuery=(path,extra={})=>query(path,{...billScope(),...extra});
function billingExports(entries) {
  const row=node('details',null,'report-menu');
  const body=node('div',null,'report-links');
  row.append(node('summary','Exportar informes internos'),body);
  for (const [name,id] of entries) {
    body.append(actions(node('span',name),...['csv','xlsx'].map(format=>{
      const item=link(format.toUpperCase(),'/api/v1/control'+billQuery('/billing-export/'+id,{format}));
      item.setAttribute('aria-label',name+' '+format.toUpperCase());
      return item;
    })));
  }
  return row;
}
function billProfile(profile={}) {
  const fields=fiscalFields.map(([key,label,format],i)=>{
    const value=key==='currencies'?(profile[key]??['PEN']).join(','):profile[key]??(key==='country'?'PE':undefined);
    return field(key,label,Array.isArray(format)?'select':format??'text',
      {value,optional:i>3&&!Array.isArray(format)&&key!=='country',choices:Array.isArray(format)?format:undefined});
  });
  if (!profile.id) fields.unshift(field('purpose','Finalidad','select',{choices:['current','planned','demo','production_candidate'],value:'demo'}));
  operation(profile.id?'Guardar nueva versión del perfil':'Crear perfil fiscal',fields,
    data=>api('/billing-config',{...data,id:profile.id,purpose:profile.purpose??data.purpose,
      currencies:data.currencies.split(',').map(x=>x.trim().toUpperCase()).filter(Boolean)}));
}
function billSeries(profile) {
  operation('Configurar serie independiente',[field('kind','Tipo','select',{choices:Object.keys(billKind)}),
    field('establishment','Establecimiento','text',{value:'DEMO'}),field('series','Serie')],d=>api('/billing-series',{...d,issuerId:profile.id}));
}
const ruleValues={igvBps:['IGV en puntos básicos',1600],ipmBps:['IPM en puntos básicos',200],monthlyBps:['Pago mensual inferior en puntos básicos',100],
  higherMonthlyBps:['Pago mensual superior en puntos básicos',150],highCoefficientBps:['Coeficiente verificado en puntos básicos',''],
  monthlyUit:['Umbral mensual en UIT',300],annualUit:['Límite anual en UIT',1700],firstUit:['Primer tramo anual en UIT',15],
  lowerBps:['Tasa primer tramo en puntos básicos',1000],upperBps:['Tasa excedente en puntos básicos',2950],alertBps:['Umbral de alerta en puntos básicos',8500]};
function billRule(profile) {
  operation('Registrar regla preliminar',[{...dateField,name:'effectiveOn',value:day()},field('source','Fuente o supuesto documentado'),
    field('basis','Momento de emisión','select',{choices:['payment','service_review','manual_review']}),
    field('priceMode','Precio','select',{choices:['included','excluded']}),
    field('classification','Clasificación','select',{choices:['taxable','exempt','unaffected','export_review']}),
    ...Object.entries(ruleValues).map(([k,[label,value]])=>({...number(k,label,value),optional:k==='highCoefficientBps'}))],d=>{
      const numeric=Object.fromEntries(Object.keys(ruleValues).map(k=>[k,d[k]===''?null:Number(d[k])]));
      return api('/billing-rule',{...d,...numeric,issuerId:profile.id});
    });
}
function billUit() {
  operation('Registrar UIT por ejercicio',[number('exercise','Ejercicio',day().slice(0,4)),moneyField('amountMinor','Valor en soles'),
    field('source','Fuente normativa o supuesto de demo'),field('effectiveFrom','Desde','date',{optional:true}),
    field('effectiveTo','Hasta','date',{optional:true})],d=>api('/billing-uit',{...d,exercise:Number(d.exercise),
      amountMinor:monetaryMinor(d.amountMinor),effectiveFrom:d.effectiveFrom||undefined,effectiveTo:d.effectiveTo||undefined}));
}
function billConfig(data) {
  const tableSeries=table([['Emisor',r=>identifier(r.issuer_id)],['Tipo',r=>billKind[r.kind]],['Serie','series'],['Establecimiento','establishment'],
    ['Entorno','environment'],['Último correlativo','last_number']],data.series);
  return panel('Configuración fiscal privada',notice('Perfiles independientes · Los registros de demostración usan datos ficticios.'),
    actions(button('Crear perfil fiscal',()=>billProfile()),button('Registrar UIT',billUit)),
    ...data.profiles.map(profile=>fold(billLabel[profile.purpose]+' · '+profile.tradeName+(profile.closedAt?' · Cerrado':''),
      metrics([['Versión',profile.version],['Tipo',billLabel[profile.entityType]],['Régimen',billLabel[profile.regime]],['Inicio',profile.startsOn??'Pendiente']]),
      actions(!profile.closedAt?button('Editar perfil',()=>billProfile(profile)):null,
        !profile.closedAt&&['demo','production_candidate'].includes(profile.purpose)?button('Configurar serie',()=>billSeries(profile)):null,
        !profile.closedAt?button('Versionar regla',()=>billRule(profile)):null,
        !profile.closedAt?button('Cerrar emisor',()=>operation('Cerrar emisor para nuevas operaciones',[],
          d=>api('/billing-close/'+profile.id,d))):null,
        button('Ver versiones',async()=>{
          try {
            const history=await api('/billing-config/'+profile.id);
            showRecord('Historial del emisor',history.versions.map(row=>['Versión '+row.version,
              [row.fiscalName,row.ruc,row.address,billLabel[row.regime],row.startsOn,billLabel[row.electronic]].filter(Boolean).join(' · ')]));
          } catch (error) { message('status',error.message,true); }
        })))),
    fold('Series y correlativos',tableSeries),
    fold('UIT por ejercicio',table([['Ejercicio','exercise'],['UIT',r=>money(r.amount_minor,'PEN')],['Fuente','source']],data.catalog)),
    fold('Reglas fiscales preliminares',table([['Vigencia','effective_on'],['Momento',r=>billLabel[r.basis]],['IGV conjunto',r=>decimal((r.igvBps+r.ipmBps)/100)+' %'],['Fuente','source']],data.rules)),
    fold('Activación de producción',notice('Producción deshabilitada. Requisitos sin validar.'),
      table([['Comprobación','label'],['Estado','value']],Object.entries(data.activation.checklist).map(([key,value])=>({
        label:({profile:'Ficha completa',taxpayerVerified:'Estado y condición',activityVerified:'Actividad económica',regimeVerified:'Régimen',
          startDate:'Inicio efectivo',electronicAuthorized:'Habilitación electrónica',accountingPolicyVerified:'Política contable',
          providerVerified:'Sistema o proveedor',certificateVerified:'Certificado',credentialsVerified:'Credenciales',seriesVerified:'Series',
          storageVerified:'Persistencia',backupVerified:'Copias',adminMfa:'MFA administrativo',integrationVerified:'Integración',
          ownerAuthorization:'Autorización expresa'})[key],value:value?'Preparado':'Pendiente',
      })))));
}
function billingNotes(row,requestId='',amount=row.amount_minor) {
  const key=crypto.randomUUID();
  operation('Registrar nota de prueba',[field('kind','Tipo','select',{choices:['credit_note','debit_note']}),
    moneyField('amountMinor','Importe',amount),field('reason','Motivo','textarea')],
    d=>api('/billing-note/'+row.id,{...d,amountMinor:monetaryMinor(d.amountMinor),requestId},{'Idempotency-Key':key}));
}
async function billingOpen(row) {
  try {
    const r=await api('/billing-document/'+row.id);
    const base='/api/v1/control/billing-document/'+row.id;
    const files=['simulated_accepted','simulated_rejected'].includes(row.state);
    const previews=files?link('Vista PDF',base+'/pdf?view=inline'):null;
    if (previews) {previews.target='_blank';previews.rel='noopener';}
    const canNote=r.state==='simulated_accepted'&&['receipt','invoice'].includes(row.kind)&&allow('approve');
    showRecord(billKind[r.kind]+' de prueba',[
      ['Estado',named(r.state)],['Identificador',identifier(r.id)],['Orden',identifier(r.order_id)],['Fecha en Lima',r.document_day],
      ['Serie y correlativo',r.sequence_no?r.series+'-'+String(r.sequence_no).padStart(8,'0'):'Pendiente'],
      ['Base',money(r.base_minor,r.currency)],['Impuesto',money(r.tax_minor,r.currency)],['Total',money(r.amount_minor,r.currency)],
      ['Resultado',named(r.result)],['Historial',r.events.map(e=>[named(e.state),date(e.created_at)].join(' · ')).join(' / ')],
      ...r.requests.map(request=>['Solicitud',actions(node('span',request.reason??(request.state==='pending'?'Pendiente':'Revisada')),
        canNote&&request.state==='pending'?button('Evaluar nota',()=>billingNotes(row,request.id,request.amount_minor??row.amount_minor)):null,
        allow('approve')&&request.state==='pending'?button('Cerrar revisión',()=>operation('Cerrar revisión tributaria',[],
          v=>api('/billing-correction-close/'+request.id,v))):null)]),
    ],actions(previews,files?link('Descargar PDF',base+'/pdf'):null,files?link('XML de prueba',base+'/xml'):null,
      canNote?button('Registrar nota',()=>billingNotes(row)):null,allow('approve')&&r.state==='technical_error'
        ?button('Reintentar',()=>operation('Reintentar emisión de prueba',[],v=>api('/billing-retry/'+row.id,v))):null));
  } catch(error) { message('status',error.message,true); }
}
function billIssuerPicker(profiles,defaultId,onChange) {
  const picker=node('label','Emisor fiscal');
  const select=node('select');
  for (const item of profiles) {
    const option=node('option',billLabel[item.purpose]+' · '+item.id.slice(0,8)+(item.closedAt?' · Cerrado':''));
    option.value=item.id; select.append(option);
  }
  select.value=defaultId;
  select.addEventListener('change',()=>onChange(select.value));
  picker.append(select); return picker;
}
async function billDocuments() {
  const [list,context]=await Promise.all([api(billQuery('/billing-documents',{page:state.page})),api('/billing-context')]);
  return panel('Comprobantes fiscales de prueba',notice('DOCUMENTO DE PRUEBA — SIN VALIDEZ TRIBUTARIA.'),
    context.profiles.length?billIssuerPicker(context.profiles,state.billingIssuer||context.profiles.find(p=>p.purpose==='demo'&&!p.closedAt)?.id,
      id=>{state.billingIssuer=id;setPage(1);}):null,
    billingExports([['Ventas','sales']]),
    fold('Boletas, facturas y notas',table([['Fecha','document_day'],['Tipo',r=>billKind[r.kind]],['Estado',r=>named(r.state)],
      ['Importe',r=>money(r.amount_minor,r.currency)],['Asiento',r=>identifier(r.journal_id)],['Detalle',r=>button('Ver comprobante',()=>void billingOpen(r))]],
    list.rows),{open:true}),showPage(state.page,list.next));
}
const billInputNames={monthlyRevenue:'Ingreso neto del mes',taxableSales:'Ventas gravadas',annualNetIncome:'Ingreso neto anual',
  expenses:'Gastos empresariales',deductible:'Gasto deducible',nonDeductible:'Gasto no deducible',documentedCredit:'Crédito fiscal sustentado',
  paidIncome:'Pagos a cuenta acumulados',uit:'UIT del ejercicio',adjustments:'Ajustes de renta',loss:'Pérdida sustentada',cash:'Caja',
  operationalReserve:'Provisión operativa'};
function billCalculator(report) {
  const form=node('form',null,'payments-filters');
  for (const [name,label] of Object.entries(billInputNames)) {
    const container=node('label',label+' (céntimos)'), value=node('input');
    value.type='number';value.step='1';if (name!=='adjustments') value.min='0';value.name=name;
    value.value=({uit:report.uit?.amount_minor,annualNetIncome:report.annualNet,deductible:report.deductible,cash:Math.max(0,report.cash)})[name]||0;
    container.append(value);form.append(container);
  }
  const included=node('label','Importes con IGV'), toggle=node('input');toggle.type='checkbox';toggle.checked=true;included.append(toggle);
  const submit=node('button','Calcular escenario');submit.type='submit';form.append(included,submit);
  const output=node('div');output.setAttribute('aria-live','polite');
  form.addEventListener('submit',async event=>{
    event.preventDefault();submit.disabled=true;
    try {
      const numbers=Object.fromEntries(Object.entries(data(form)).map(([key,v])=>[key,Number(v)]));
      const r=await api('/billing-calculate',{...numbers,issuerId:report.issuerId,day:report.exercise+'-12-31',includesTax:toggle.checked});
      output.replaceChildren(metrics([['Base',money(r.sales.base,'PEN')],['IGV',money(r.vatDue,'PEN')],['Pago a cuenta',money(r.monthlyTax,'PEN')],
        ['Renta neta preliminar',money(r.incomeBase,'PEN')],['Impuesto anual',money(r.annualTax,'PEN')],['Pagos acumulados',money(r.paidIncome,'PEN')],
        ['Saldo por regularizar',money(r.incomeBalance,'PEN')],['Resultado después de impuesto',money(r.afterTax,'PEN')],['Caja estimada después de reserva',money(r.availableCash,'PEN')]]));
    } catch(error) {output.replaceChildren(notice(error.message));} finally {submit.disabled=false;}
  });
  return panel('Calculadora de escenarios RMT',notice('Supuestos preliminares · Importes en céntimos de PEN.'),form,output);
}
function billActions(r) {
  const numeric=(obj,keys)=>Object.fromEntries(keys.map(k=>[k,k==='exercise'?Number(obj[k]):monetaryMinor(obj[k])]));
  const dated={...dateField,name:'day',value:day()};
  const action=(label,fields,path,nums=[])=>button(label,()=>operation(label,fields,d=>api('/billing-'+path,
    {...d,...numeric(d,nums),issuerId:r.issuerId})));
  return actions(
    action('Clasificar gasto',[dated,unit,field('category','Categoría','select',{choices:r.expenseCategories}),
      field('basis','Estado','select',{choices:['paid','accrued','estimated']}),field('scope','Ámbito','select',{choices:['business','personal']}),
      field('origin','Origen','select',{choices:['local','foreign']}),field('treatment','Tratamiento','select',{choices:['unclassified','deductible','non_deductible','asset']}),
      moneyField('amountMinor','Importe'),moneyField('fiscalCreditMinor','Crédito fiscal'),field('entryId','ID de asiento','text',{optional:true}),
      field('evidenceId','ID de justificante privado','text',{optional:true}),field('note','Nota','textarea',{optional:true})],
      'expenses',['amountMinor','fiscalCreditMinor']),
    action('Registrar referencia tributaria',[dated,field('kind','Tipo','select',{choices:r.taxMovementKinds}),
      moneyField('amountMinor','Importe'),field('reference','Referencia interna')],'movements',['amountMinor']),
    action('Registrar obligación',[number('exercise','Ejercicio',r.exercise),field('digit','Último dígito del RUC','text',{optional:true}),
      field('label','Obligación'),field('dueOn','Vencimiento','date',{optional:true}),field('source','Fuente oficial o nota de prueba','text',{optional:true})],
      'obligations',['exercise']));
}
async function billingTaxView() {
  const [r,expenses,context]=await Promise.all([api(billQuery('/billing-tax')),api(billQuery('/billing-expenses',{page:state.page})),api('/billing-context')]);
  const q=r.scenario;
  const sidebar=context.profiles.length?billIssuerPicker(context.profiles,r.issuerId,id=>{state.billingIssuer=id;setPage(1);}):null;
  return [notice('Billing · Cálculos preliminares y documentos de prueba. El régimen y las fechas oficiales requieren validación.'),sidebar,
    metrics([['Ventas gravadas',money(r.total.taxed)],['Ventas exoneradas',money(r.total.exempt)],['Ventas inafectas',money(r.total.unaffected)],
      ['IGV de ventas',money(r.total.vat)],['Crédito fiscal del mes',money(r.vatCredit)],['IGV mensual preliminar',money(r.assessedVat)],
      ['Ingresos netos tributarios',money(r.annualNet,'PEN')],['Gastos deducibles preliminares',money(r.deductible)],
      ['Renta neta imponible',money(q?.incomeBase,'PEN')],['Pago a cuenta preliminar',money(q?.monthlyTax,'PEN')],
      ['Impuesto anual estimado',money(q?.annualTax,'PEN')],['Saldo por regularizar',money(q?.incomeBalance,'PEN')]]),
    r.issuerId?split(chart('Ventas e IGV por mes',r.periods.map(x=>x.period),[
      {name:'Ventas gravadas',data:r.periods.map(x=>x.taxed)},{name:'IGV de ventas',data:r.periods.map(x=>x.vat)},
      {name:'IGV pagado',data:r.periods.map(x=>x.vAtPaid)},{name:'Gastos',data:r.periods.map(x=>x.expense)}],{type:'line',format:money}),
      distribution('Gasto deducible por categoría',r.byCategory,money),true):null,
    r.issuerId?chart('Ventas gravadas por ejercicio',[
      ...r.lastPeriods.map(x=>x.period),...r.periods.map(x=>x.period)],
      [{name:'Volumen por mes',data:[...r.lastPeriods,...r.periods].map(x=>x.taxed)}],{type:'bar',format:money}):null,
    panel('Reserva tributaria informativa',
      metrics([['Caja registrada',money(r.cash)],['Pasarelas por liquidar',money(r.clearing)],['Movimiento neto de obligaciones por créditos',money(r.outstandingCredits)],
        ['Reserva estimada',money(r.reserve)],['Disponibilidad estimada',money(r.available)],['Límite anual RMT',money(q?.annualLimit,'PEN')],
        ['Uso del límite',q?.annualLimit?decimal(r.annualNet/q.annualLimit*100)+' %':'Pendiente']]),
      ...(q?.nearLimit?[notice('El ingreso registrado se aproxima al límite del régimen.')]:[])),
    panel('Obligaciones y registro interno',r.issuerId&&allow('approve')?billActions(r):null,
      billingExports([['Ventas','sales'],['Compras','purchases'],['Tributación','tax'],['Balance','balances']]),
      fold('Calendario tributario',table([['Obligación','label'],['Vencimiento',x=>x.due_on??'Pendiente de verificación'],['RUC','ruc_digit'],
        ['Fuente','source'],['Estado',x=>x.done_at?'Cerrada':x.due_on&&x.due_on<=day()?'Revisar ahora':'Pendiente'],
        ['Acción',x=>!x.done_at&&allow('approve')?button('Marcar revisada',()=>operation('Cerrar obligación interna',[],
          d=>api('/billing-obligation-close/'+x.id,d))):null]],r.obligations),{open:true}),
      fold('Compras y gastos',table([['Fecha','day'],['Categoría','category'],['Estado',x=>billLabel[x.basis]],['Origen',x=>billLabel[x.origin]],
        ['Tratamiento',x=>billLabel[x.treatment]],['Importe',x=>money(x.amount_minor,x.currency)],
        ['Justificante',x=>x.evidence_id?link('PDF','/api/v1/control/document/'+x.evidence_id+'?view=inline'):null]],expenses.rows),showPage(state.page,expenses.next))),
    billCalculator(r),
  ].filter(Boolean);
}

const clientColumns={
  payments:[['Fecha',r=>date(r.created_at)],['Orden',r=>identifier(r.id)],['Estado',r=>status(r.status)],['Importe',r=>money(r.amount_minor,r.currency)],['Créditos','credits']],
  credits:[['Fecha',r=>date(r.created_at)],['Movimiento',r=>named(r.kind)],['Disponibles ±','available_delta'],['Reserva ±','reserved_delta'],
    ['Saldo disponible','available_after'],['Saldo reservado','reserved_after']],
  jobs:[['Fecha',r=>date(r.created_at)],['Trabajo',r=>identifier(r.id)],['Estado',r=>status(r.status)],['Segundos','seconds'],
    ['Formato',r=>r.aspect+' · '+r.width+'×'+r.height],['Créditos','credits']],
  requests:[['Fecha',r=>date(r.created_at)],['Solicitud',r=>named(r.action)]],
};
async function customerCard() {
  const {id,tab}=state.customer;
  const [c,fiscal]=await Promise.all([api(query('/clients/'+id,{page:state.page,tab})),
    allow('documents')?api('/billing-customer/'+id):null]);
  const setTab=value=>{state.customer={id,tab:value};setPage(1);};
  const tabs=actions(...Object.entries({payments:'Recargas',credits:'Créditos',jobs:'Generaciones',requests:'Solicitudes'}).map(([key,label])=>{
    const item=button(label,()=>setTab(key));
    item.setAttribute('aria-pressed',String(tab===key));
    return item;
  }));
  const creditFlows=c.usage.map(row=>({label:named(row.kind),value:row.available_delta}));
  const balances=c.commercial?.types;
  const available=balances?balances.standard.available+balances.priority.available:c.account.available;
  const reserved=c.account.reserved;

  return [panel('Ficha del cliente',actions(button('Volver a clientes',()=>{state.customer=null;setPage(1);}),identifier(id)),
    metrics([['Registro',date(c.account.created_at)],['Verificación',c.account.verified_at?'Verificada':'Pendiente'],
      ['Créditos disponibles',integer(available)],['Créditos reservados',integer(reserved)]])),
    split(chart('Movimientos de saldo disponible',creditFlows.map(r=>r.label),[{name:'Créditos',data:creditFlows.map(r=>r.value)}],{type:'bar',format:integer}),
      distribution('Saldo actual', [{label:'Disponible',value:available},{label:'Reservado',value:reserved}])),
    ...(balances?[panel('Billetera comercial',table([['Tipo','label'],['Disponibles','available'],['Reservados','reserved'],['Futuros','future'],['Vencidos','expired']],
      [{label:'Standard',...balances.standard},{label:'Priority',...balances.priority}]),c.commercial.membership?fold('Calendario de membresía',table([
        ['Día','day'],['Inicio',r=>date(r.start)],['Standard',r=>r.credits.standard?.available],['Priority',r=>r.credits.priority?.available],
      ],c.commercial.membership.calendar)):null)]:[]),
    panel('Historial del cliente',tabs,table(clientColumns[tab],c.rows),showPage(c.page,c.page<c.pages,c.pages)),
    ...(fiscal?.length?[panel('Comprobantes de prueba del cliente',fold('Consultar comprobantes',table([
      ['Fecha','document_day'],['Tipo',r=>billKind[r.kind]],['Estado',r=>named(r.state)],['Detalle',r=>button('Ver comprobante',()=>void billingOpen(r))]],fiscal)))]:[])];
}

function scenario() {
  const panelEl=panel('Calculadora de escenarios',node('p','Simulación local en PEN. Capacidad teórica con una GPU, sin métricas de RunPod.','muted'));
  const inputs=node('form',null,'scenarios');
  const definitions=[
    ['price','Precio del video (S/)','2','0.01','0','100000'],['hourly','GPU por hora (S/)','2.10','0.01','0','10000'],
    ['seconds','Inferencia (s)','60','1','1','86400'],['hours','Horas al mes','120','1','0','744'],
    ['fixed','Gastos mensuales (S/)','150','0.01','0','1000000'],['fee','Comisión (%)','5','0.01','0','100'],['sales','Videos vendidos','250','1','0','1000000'],
  ];
  for (const [name,label,value,step,min,max] of definitions) {
    const field=node('label',label), item=node('input');
    Object.assign(item,{name,value,step,min,max,type:'number',required:true}); field.append(item); inputs.append(field);
  }
  const result=node('output');
  result.setAttribute('aria-live','polite');
  function calculate() {
    if (!inputs.checkValidity()) { result.textContent='Revisa los límites de la simulación.'; return; }
    const values=data(inputs);
    const p=projectScenario(Object.fromEntries(definitions.map(([key])=>[key,
      ['price','hourly','fixed','fee'].includes(key)?Math.round(Number(values[key])*100):Number(values[key])])));
    result.replaceChildren(metrics([['Costo GPU por video',money(p.gpu,'PEN')],['Comisión por video',money(p.commission,'PEN')],
      ['Margen por video',money(p.margin,'PEN')],['GPU ociosa',money(p.idle,'PEN')],['Capacidad teórica',integer(p.capacity)],
      ['Ventas realizables',integer(p.realizable)],['Punto de equilibrio',p.minimum===null?'Fuera de la capacidad':integer(p.minimum)],
      ['Resultado simulado',money(p.result,'PEN')]]));
  }
  inputs.addEventListener('input',calculate);
  inputs.addEventListener('submit',event=>{event.preventDefault(); calculate();});
  panelEl.append(inputs,result);
  calculate();
  return panelEl;
}

function memberSearch(members) {
  const form=node('form',null,'control-inline');
  const label=node('label','Buscar por correo');
  const input=node('input'); input.type='search'; input.required=true; input.minLength=3;
  label.append(input);
  const submit=node('button','Buscar'); submit.type='submit';
  const output=node('div');
  const fields=[['Correo','email'],['Rol',row=>roles[row.role??row.state]??'Sin rol'],['Acción',row=>
    row.role==='owner'?null:button('Cambiar acceso',()=>operation('Cambiar acceso de '+row.email,[
      field('role','Rol','select',{choices:['accountant','technical','support','moderator','operator','none'],value:row.role??row.state??'none'}),
    ],v=>api('/members',{...v,userId:row.id??row.user_id})))]];
  form.append(label,submit);
  output.replaceChildren(table(fields,members));
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    submit.disabled=true;
    try { output.replaceChildren(table(fields,await api('/members?email='+encodeURIComponent(input.value.trim())))); }
    catch(error) { output.replaceChildren(node('p',error.message,'muted')); }
    finally { submit.disabled=false; }
  });
  const section=node('div'); section.append(form,output);
  return section;
}

function commercialOffer(record) {
  const id=record.package_id, plan=record.plan;
  const label=plan?'Membresía '+plan.id:record.creditType==='priority'?'GISR Priority':'GISR Standard';
  const item=node('article',null,'package');
  item.append(node('h2',label),node('strong',money(record.amount_minor,record.currency)),
    node('p',`${integer(record.credits)} créditos · versión ${record.version}`),
    pill(record.active?'Disponible en simulación':'Pausada en simulación'));
  const fields=[moneyField('amountMinor','Precio en soles',record.amount_minor)];
  const names={standard:'Standard por día',priority:'Priority por día',retentionDays:'Retención en días',pendingLimit:'Solicitudes pendientes',discountBps:'Descuento máximo en puntos básicos'};
  if (plan) {
    for (const [key,name] of Object.entries(names)) fields.push(number(key,name,plan[key]));
    fields.push(field('preferredSupport','Soporte preferencial','select',{choices:['sí','no'],value:plan.preferredSupport?'sí':'no'}));
  } else fields.push(number('credits','Créditos',record.credits));
  fields.push(field('active','Disponibilidad en simulación','select',{choices:['activa','pausada'],value:record.active?'activa':'pausada'}),field('reason','Motivo','textarea'));
  item.append(actions(button('Editar oferta',()=>operation('Editar '+label,fields,d=>api('/commercial-offer/'+id,{
    totp:d.totp,amountMinor:monetaryMinor(d.amountMinor),reason:d.reason,active:d.active==='activa',credits:plan?undefined:Number(d.credits),
    plan:plan?{...Object.fromEntries(Object.keys(names).map(key=>[key,Number(d[key])])),preferredSupport:d.preferredSupport==='sí'}:undefined,
  }))),button('Historial',async()=>{
    try {
      const history=await api('/commercial-offer/'+id);
      showRecord(label,[['Producto',id]],table([['Versión','version'],['Importe',r=>money(r.amount_minor)],
        ['Créditos','credits'],['Estado',r=>r.active?'Activa':'Pausada'],['Motivo','reason'],['Fecha',r=>date(r.created_at)]],history));
    } catch(error) { message('status',error.message); }
  })));
  return item;
}

function commercialCosts(report,video) {
  const current=report.costs;
  const monetary={gpuUsdMinorPerHour:'GPU por hora (USD)',storageMinorPerJob:'Almacenamiento por trabajo (PEN)',
    transferMinorPerJob:'Transferencia por trabajo (PEN)',processingMinorPerJob:'Procesamiento por trabajo (PEN)',
    overheadMinorPerJob:'Infraestructura por trabajo (PEN)',priorityMinorPerJob:'Costo Priority por trabajo (PEN)',
    supportMinorPerSale:'Soporte por venta (PEN)',benefitsMinorPerDay:'Beneficios por día (PEN)',fixedFeeMinor:'Comisión fija (PEN)'};
  const rates={utilizationBps:'Utilización útil (%)',failureBps:'Reintentos y fallos (%)',feeBps:'Comisión (%)',taxBps:'Impuesto incluido (%)',
    chargebackBps:'Reembolsos y contracargos (%)',contingencyBps:'Contingencia (%)',marginBps:'Margen mínimo (%)'};
  const rows=current?.scenarios??video.aspects.flatMap(aspect=>video.durations.flatMap(seconds=>['generation','extension'].map(kind=>({aspect,seconds,kind,runSeconds:0,preparationSeconds:0}))));
  const edit=button('Registrar costos',()=>operation('Versionar costos de simulación',[
    field('basis','Origen de la medición','select',{choices:['estimated','measured'],value:current?.basis??'estimated'}),
    field('source','Fuente'),field('fx','Soles por USD','text',{inputMode:'decimal',value:current?current.fxMicros/1e6:''}),
    number('gpuCount','GPU consideradas',current?.gpuCount??1),number('availableSecondsPerGpu','Segundos disponibles por GPU en 30 días',current?.availableSecondsPerGpu??0),
    ...Object.entries(monetary).map(([key,label])=>moneyField(key,label,current?.[key]??0)),
    ...Object.entries(rates).map(([key,label])=>moneyField(key,label,current?.[key]??(key==='marginBps'?3000:0))),
    field('scenarios','Tiempos por formato, duración y operación (segundos)','textarea',{value:rows.map(x=>[x.aspect,x.seconds,x.kind,x.runSeconds,x.preparationSeconds].join(',')).join('\n')}),
  ],d=>{
    const fx=String(d.fx).replace(',','.');
    if (!/^\d{1,2}(?:\.\d{1,6})?$/.test(fx)) throw new Error('Escribe el tipo de cambio con hasta seis decimales.');
    const [whole,decimals='']=fx.split('.');
    const scenarios=String(d.scenarios).trim().split(/\r?\n/).filter(Boolean).map(line=>{
      const [aspect,seconds,kind,runSeconds,preparationSeconds]=line.split(',').map(part=>part.trim());
      return {aspect,seconds:Number(seconds),kind,runSeconds:Number(runSeconds),preparationSeconds:Number(preparationSeconds)};
    });
    return api('/commercial-costs',{totp:d.totp,basis:d.basis,source:d.source,fxMicros:Number(whole)*1e6+Number(decimals.padEnd(6,'0')),
      gpuCount:Number(d.gpuCount),availableSecondsPerGpu:Number(d.availableSecondsPerGpu),scenarios,
      ...Object.fromEntries([...Object.keys(monetary),...Object.keys(rates)].map(key=>[key,monetaryMinor(d[key])])),
    });
  }));
  const chartRows=report.assessments.filter(row=>row.revenueNetMinor!=null);
  const compactChart=chartRows.length?chart('Ingresos netos y costos por oferta',chartRows.map(row=>row.id),[
    {name:'Ingreso neto',data:chartRows.map(row=>row.revenueNetMinor)},{name:'Costo conservador',data:chartRows.map(row=>row.conservativeCostMinor)},
  ],{type:'bar',format:money}):null;
  const cell=value=>value==null?'Pendiente':money(value);
  return panel('Rentabilidad comercial · simulación',actions(edit,pill('Ventas reales deshabilitadas','warn')),
    metrics([['Créditos comprometidos',integer(report.capacity.obligations)],
      ['Horas comprometidas',report.capacity.committedSeconds==null?'Pendiente':decimal(report.capacity.committedSeconds/3600)],
      ['Horas disponibles en 30 días',report.capacity.supply==null?'Pendiente':decimal(report.capacity.supply/3600)],
      ['Última evaluación',report.evaluatedAt?date(report.evaluatedAt):'Pendiente']]),compactChart,
    fold('Créditos y membresías',metrics([['Membresías activas',integer(report.memberships.active)],
      ['Períodos iniciados',integer(report.memberships.total)],['Renovaciones anticipadas',integer(report.memberships.early_renewals)]]),
      table([['Tipo','type'],['Vendidos','sold'],['Consumos','consumed'],['Reservas','reserved'],['Vencidos','expired'],['Pendientes','outstanding']],report.byType)),
    fold('Evaluación por producto',table([['Producto','id'],['Precio',r=>money(r.amountMinor)],['Ingreso neto',r=>cell(r.revenueNetMinor)],
      ['Costo',r=>cell(r.conservativeCostMinor)],['Margen',r=>r.marginBps==null?'Pendiente':decimal(r.marginBps/100)+' %'],
      ['Precio mínimo',r=>cell(r.minimumPriceMinor)],['Descuento máximo',r=>r.maximumDiscountBps==null?'Pendiente':decimal(r.maximumDiscountBps/100)+' %'],
      ['Estado',r=>r.approved?'Evaluación favorable':r.reasons.join(' ')]],report.assessments)),
    fold('Tarifas de generación HD',table([['Duración',r=>r.seconds+' s'],['Créditos','credits'],['Valor Standard',r=>money(r.credits*video.creditTypes.standard)],
      ['Valor Priority',r=>money(r.credits*video.creditTypes.priority)]],video.durations.map(seconds=>({seconds,credits:video.creditRates[seconds]})))));
}

const views = {
  async summary() {
    const [s,tax,bill]=await Promise.all([api(query('/summary')),allow('tax')?api(query('/tax')):null,api(billQuery('/billing-status'))]);
    const active=s.customers.active||0;
    const credits=s.credits.available+s.credits.reserved;
    return [
      metrics([['Recargas netas',money(s.confirmed),change(s.confirmed,s.previous.confirmed),'wallet'],
        ['Ingresos reconocidos',money(s.income),change(s.income,s.previous.income),'chart-line'],
        ['Gastos efectivos',money(s.expense),change(s.expense,s.previous.expense),'arrow-trend-down'],
        ['Resultado operativo',money(s.result),change(s.result,s.previous.result),'scale-balanced']]),
      split(incomeTrend(s.chart),distribution('Ingresos por categoría',s.incomeDistribution,money)),
      metrics([['Caja neta',money(s.bank),change(s.bank,s.previous.bank),'building-columns'],['Gastos estimados',money(s.estimateExpense),null,'calculator'],
        ['Obligación por créditos',money(s.moneyPending),'Movimiento neto del período','coins'],
        ['Créditos pendientes',integer(credits),'Disponibles y reservados','layer-group'],
        ['Tributos preliminares',tax?.rules.length?money(tax.estimate):'Pendiente',null,'file-invoice'],
        ['Clientes activos',integer(active)+' / '+integer(s.customers.total),'Actividad del período','users'],
        ['Generaciones exitosas',integer(countBy(s.generations,'status','completed')),null,'film'],
        ['Generaciones fallidas',integer(countBy(s.generations,'status','failed')),null,'triangle-exclamation'],
        ['Solicitudes registradas',integer(s.requests),'Solicitudes de privacidad sin cierre en este registro','clipboard-list'],
        ['Órdenes pendientes',integer(countBy(s.orders,'status','pending')),null,'clock']]),
      split(distribution('Gastos por proveedor',s.expenseDistribution,money),
        distribution('Distribución de créditos',[{label:'Disponibles',value:s.credits.available},{label:'Reservados',value:s.credits.reserved}]),true),
      ...(s.alerts?[notice(integer(s.alerts)+' recargas con diferencias. Consulta Finanzas.')]:[]),
      ...(bill.length?[panel('Documentos de Billing',metrics([['Confirmados en simulación',integer(countBy(bill,'state','simulated_accepted'))],
        ['En cola o revisión',integer(['pending','prepared','requires_review'].reduce((n,k)=>n+countBy(bill,'state',k),0))],
        ['Rechazados o con error',integer(countBy(bill,'state','simulated_rejected')+countBy(bill,'state','technical_error'))]]),
        allow('documents')?link('Consultar comprobantes','#vouchers'):null)]:[]),
    ];
  },
  async finance() {
    if (state.paymentMode) return paymentDashboard();
    const [p,r,s]=await Promise.all([api(paging('/payments')),api(query('/reconciliation')),api(query('/finance-metrics'))]);
    const b=s.bridge;
    const matched=r.bank.filter(x=>x.difference===0).length;
    return [
      financeTabs(),
      metrics([['Cobros brutos',money(b.gross),null,'wallet'],['Neto de pasarela esperado',money(b.expected),null,'scale-balanced'],
        ['Abono bancario registrado',money(b.settlements),null,'building-columns'],['Pasarelas por liquidar',money(b.clearing),null,'arrows-rotate'],
        ['Entradas de caja',money(b.cashIn)],['Salidas de caja',money(b.cashOut)],['Comisiones',money(b.fees)],
        ['Reembolsos monetarios',money(b.refunds)],['Contracargos',money(b.chargebacks)]]),
      split(bridgeChart(b),distribution('Recargas por método',s.methods.map(r=>({...r,label:named(r.label)})),money)),
      split(chart('Recargas por período',s.chart.map(x=>x.period),[{name:'Cobro bruto',data:s.chart.map(x=>x.recharges)}],{type:'bar',format:money}),
        distribution('Conciliación bancaria',[{label:'Coinciden',value:matched},{label:'Diferencia',value:r.bank.length-matched}]),true),
      ...(b.clearing!==0?[notice('El saldo de pasarela requiere conciliación. El flujo de caja se calcula con los movimientos en banco.')]:[]),
      panel('Recargas y pagos',allow('tax')?link('Ver reserva tributaria','#tax'):null,reportMenu([['Recargas','recharges'],['Diferencias','reconciliation']]),
        fold('Consultar operaciones',table(orderColumns,p.rows),showPage(p.page,p.page<p.pages,p.pages)),
        fold('Diferencias de recarga',table([['Orden',r=>identifier(r.id)],['Importe',r=>money(r.amount_minor)],['Diferencia',r=>named(r.issue)]],r.payments))),
      panel('Liquidaciones bancarias',allow('write')?actions(button('Importar CSV',csvImport)):null,
        fold('Consultar extracto',table([['Fecha','movement_date'],['Referencia',r=>compact(r.reference)],['Extracto',r=>money(r.amount_minor)],
          ['Libro',r=>money(r.posted_minor)],['Diferencia',r=>money(r.difference)]],r.bank))),
    ];
  },
  async accounting() {
    const [book,accounts,s]=await Promise.all([api(paging('/journal')),api('/accounts'),api(query('/finance-metrics'))]);
    const debit=s.accounts.reduce((v,x)=>v+x.debit,0), credit=s.accounts.reduce((v,x)=>v+x.credit,0);
    const values=['asset','liability','equity','income','expense'].map(key=>({
      label:accountKinds[key],value:s.accounts.filter(r=>r.kind===key).reduce((total,r)=>total+r.debit+r.credit,0),
    }));
    return [
      metrics([['Total al debe',money(debit),null,'arrow-down'],['Total al haber',money(credit),null,'arrow-up'],
        ['Diferencia',money(debit-credit),null,'scale-balanced']]),
      split(distribution('Movimientos por clase contable',values,money),distribution('Gastos por proveedor o categoría',s.expenseDistribution,money)),
      chart('Cargos y abonos por cuenta',s.accounts.map(r=>r.label),[{name:'Debe',data:s.accounts.map(r=>r.debit)},
        {name:'Haber',data:s.accounts.map(r=>r.credit)}],{type:'bar',format:money}),
      chart('Evolución del gasto por categoría',s.chart.map(row=>row.period),s.expenseTrends.map(row=>({name:row.label,data:row.data})),{format:money}),
      panel('Libro de movimientos',billingExports([['Balance interno','balances']]),
        allow('write')?actions(button('Registrar asiento',manual)):null,
        reportMenu([['Asientos','journal'],['Ingresos','income'],['Gastos','expenses'],['Comisiones','fees'],['Reembolsos','refunds'],['Créditos','credits']]),
        fold('Consultar asientos',table(journalColumns,book.rows),showPage(state.page,book.next),{open:true})),
      panel('Catálogo preliminar de cuentas',allow('approve')?actions(button('Añadir cuenta',()=>operation('Añadir cuenta contable',[
        field('code','Código'),field('label','Nombre'),field('kind','Clase','select',{choices:Object.keys(accountKinds)}),
      ],v=>api('/accounts',v)))):null,fold('Consultar catálogo',table([['Código','code'],['Nombre','label'],['Clase',r=>accountKinds[r.kind]]],accounts))),
    ];
  },
  async clients() {
    if (state.customer) return customerCard();
    const c=await api(paging('/clients')), s=c.stats;
    return [
      metrics([['Registrados',integer(s.total),null,'users'],['Activos',integer(s.active),null,'bolt'],['Inactivos',integer(s.total-s.active)],
        ['Verificados',integer(s.verified),null,'user-check'],['Nuevos',integer(s.new)],['Con recargas',integer(s.topped_up)],['Generaciones del período',integer(s.uses)]]),
      split(chart('Nuevos clientes',c.series.map(r=>r.period),[{name:'Cuentas',data:c.series.map(r=>r.count)}],{type:'bar',format:integer}),
        distribution('Distribución de créditos',[{label:'Disponibles',value:s.available},{label:'Reservados',value:s.reserved}])),
      panel('Cuentas comerciales',table([['Cuenta',r=>identifier(r.id)],['Estado',r=>status(r.active?'active':'inactive')],
        ['Registro',r=>date(r.created_at)],['Verificación',r=>r.verified_at?'Sí':'Pendiente'],['Disponible','available'],
        ['Recargas','recharges'],['Generaciones','uses'],['Ficha',r=>button('Abrir ficha',()=>{state.customer={id:r.id,tab:'payments'};setPage(1);})]],c.rows),
        showPage(c.page,c.page<c.pages,c.pages)),
    ];
  },
  async vouchers() {
    const fiscal=await billDocuments();
    const v=await api(paging('/vouchers'));
    const amount=v.groups.reduce((sum,row)=>sum+row.amount,0);
    return [fiscal,
      metrics([['Vouchers emitidos',integer(v.count),null,'receipt'],['Importe acumulado',money(amount)],['Pendientes de emisión',integer(v.missing)],
        ['Errores de correo',integer(countBy(v.groups,'status','failed')),null,'envelope']]),
      split(chart('Evolución de emisión',v.series.map(r=>r.period),[{name:'Vouchers',data:v.series.map(r=>r.count)}],{type:'bar',format:integer}),
        distribution('Estado del correo',v.groups.map(r=>({label:named(r.status),value:r.count})))),
      panel('Vouchers internos',node('p','Documentos internos sin validez tributaria.','muted'),
        table([['Identificador',r=>identifier('GISR-'+r.id.toUpperCase())],['Fecha en Lima',r=>date(r.recorded_at)],
          ['Importe',r=>money(r.amount_minor,r.currency)],['Correo',r=>status(r.mail_status)],['Último error',r=>r.last_error?named(r.last_error):'—'],
          ['Archivos',r=>voucherActions(r.id)]],v.rows),showPage(v.page,v.page<v.pages,v.pages)),
    ];
  },
  async tax() {
    const taxes=await billingTaxView();
    const [t,s]=await Promise.all([api(query('/tax')),api(query('/summary'))]);
    const calendar=()=>operation('Añadir recordatorio interno',[dateField,field('title','Recordatorio'),field('note','Nota','textarea',{optional:true})],v=>api('/tax/calendar',v));
    return [...taxes,
      metrics([['Base imponible preliminar',money(t.base)],['Impuesto de ventas estimado',money(t.output)],['Crédito fiscal documentado',money(t.documentedCredit)],
        ['Estimación neta',money(t.estimate)],['Sin clasificación',integer(t.unclassified)]]),
      notice('Estimación preliminar. El contador debe validar el criterio, las tasas y los vencimientos.'),
      split(chart('Estimación mensual',t.monthly.map(r=>r.period),[{name:'Tributo estimado',data:t.monthly.map(r=>r.value)}],{type:'line',format:money}),
        chart('Cobros, reconocimiento y tributo',['Recargas','Ingresos reconocidos','Tributo'],[{name:'Período',data:[s.bridge.gross,s.income,t.estimate]}],{type:'bar',format:money}),true),
      panel('Calendario tributario interno',allow('approve')?actions(button('Añadir recordatorio',calendar)):null,
        table([['Fecha','due_on'],['Recordatorio','title'],['Nota','note']],t.calendar)),
      panel('Reglas tributarias preliminares',allow('approve')?actions(button('Añadir regla',taxRule),button('Registrar ajuste',taxAdjustment)):null,reportMenu([['Estimación','tax']]),
        fold('Consultar reglas versionadas',table([['Vigencia','effective_on'],['Tasa',r=>decimal(r.rate_bps/100)+' %'],['Momento',r=>named(r.basis)],
          ['Clasificación',r=>named(r.classification)],['Motivo','reason']],t.rules)),
        fold('Ajustes y crédito fiscal documentado',table([['Fecha','day'],['Referencia',r=>compact(r.reference)],
          ['Importe',r=>money(r.adjustment_minor,r.currency)],['Motivo','reason']],t.adjustments))),
    ];
  },
  async costs() {
    const c=await api(query('/costs'));
    const basis=named(c.basis), selected=c.groups.slice(0,9);
    return [
      metrics([['Fuente de datos',basis],['Trabajos exitosos',integer(c.totals.successful)],['Costo de fallos',money(c.totals.failed)],
        ['Costos asignados',money(c.totals.allocated)],['Punto de equilibrio',c.totals.breakEven??'Pendiente'],['Sin medición',integer(c.pending.length)]]),
      ...(c.basis==='estimated'?[notice('Costos estimados. Las métricas de la NVIDIA A40 están pendientes de conexión.')]:[]),
      split(chart('Costo por GPU, modelo y duración',selected.map(r=>r.gpu+' · '+r.model+' · '+r.seconds+' s'),
        [{name:'Costo total',data:selected.map(r=>r.cost)}],{type:'bar',horizontal:true,format:money}),
        panel('Utilización de registros '+basis.toLowerCase(),
          ...(c.utilization===null?[node('p','Pendiente de medición.','empty')]:[
            node('strong',decimal(c.utilization/100)+' %','headline-number'),
            distribution('Tiempo registrado',[{label:'Activo',value:c.utilization/100},{label:'Inactivo',value:100-c.utilization/100}],v=>decimal(v)+' %')]))),
      scenario(),
      panel('Costo y margen por generación',reportMenu([['Rentabilidad','costs']]),
        fold('Comparación por resolución',table([['Modelo','model'],['GPU','gpu'],['Segundos','seconds'],['Resolución','resolution'],
          ['Trabajos','count'],['Costo total',r=>money(r.cost)]],c.groups)),
        fold('Consultar registros',table([['Trabajo',r=>identifier(r.job_id)],['GPU','gpu'],['Modelo','model'],['Directo',r=>money(r.direct)],
          ['Por segundo',r=>money(r.per_second)],['Precio pagado',r=>money(r.paid_minor)],['Margen',r=>money(r.margin)]],c.rows)),
        fold('Trabajos pendientes de medición',table([['Trabajo',r=>identifier(r.id)],['Segundos','seconds'],['Proporción','aspect'],
          ['Estado',r=>status(r.status)],['Acciones',r=>button('Registrar costo',()=>cost(r.id))]],c.pending))),
    ];
  },
  async security() {
    const [members,sessions,audit,alerts,settings]=await Promise.all([api('/members'),api('/sessions'),api(paging('/audit')),api('/alerts'),api('/settings')]);
    const revoke=id=>operation('Revocar sesiones',[],v=>api('/sessions/revoke',{...v,id}));
    const counts=new Map();
    for (const row of audit.series) counts.set(row.period,(counts.get(row.period)??0)+row.count);
    return [
      metrics([['Sesiones activas',integer(sessions.length),null,'shield-halved'],['Accesos exitosos',integer(countBy(audit.logins,'outcome','ok'))],
        ['Accesos rechazados',integer(countBy(audit.logins,'outcome','denied'))],['Avisos de seguridad',integer(alerts.length)]]),
      split(heatmap('Mapa de actividad por período',[...counts].map(([period,value])=>({period,value}))),
        distribution('Eventos administrativos',audit.distribution.map(r=>({label:named(r.action),value:r.count}))),true),
      panel('Sesiones administrativas',actions(button('Revocar todas',()=>revoke(null))),table([
        ['Actual',r=>r.current?'Sí':'No'],['Expira',r=>date(r.expiresAt)],['Acciones',r=>button('Revocar',()=>revoke(r.id))]],sessions)),
      panel('Personal y permisos',memberSearch(members),fold('Capacidades por rol',matrix(settings.roles))),
      panel('Alertas y línea temporal',fold('Avisos de seguridad',table([['Aviso','subject'],['Estado',r=>status(r.status)],
        ['Fecha',r=>date(r.createdAt)]],alerts)),fold('Consultar auditoría',table([['Fecha',r=>date(r.occurred_at)],
        ['Actor',r=>identifier(r.actor_id)],['Acción',r=>named(r.action)],['Recurso',r=>compact(r.resource)],['Resultado',r=>status(r.outcome)]],audit.rows),
        showPage(state.page,audit.next),{open:true})),
    ];
  },
  async infrastructure() {
    const items=await api('/infrastructure');
    const formatBytes=value=>value==null?'No disponible':decimal(value/1048576)+' MiB';
    const measurement=result=>result.state==='ok'?'Medido · '+decimal(result.latencyMs)+' ms'
      :({local:'Local',configured:'Configurado',unavailable:'Sin conexión'})[result.state]??'No disponible';
    const cards=node('div',null,'services');
    for (const service of items.services) {
      const card=node('article',null,'service-card'), head=node('header');
      head.append(node('h2',service.name),pill(service.status==='configured'?'Métricas del proveedor no disponibles':'Desconectado','warn'));
      card.append(head);
      if (service.metrics.length) card.append(fold('Métricas previstas',table([['Indicador','label'],['Estado',()=> 'No disponible']],
        service.metrics.map(label=>({label})))));
      cards.append(card);
    }
    const pg=items.database==='postgres';
    const {database,storage,checkedAt}=items.connection;
    return [
      metrics([['API interna','Disponible'],['Proceso Node.js · memoria RSS',formatBytes(items.api.residentBytes),'Medición del proceso'],
        [pg?'PostgreSQL':'SQLite',measurement(database),database.version],
        ['Migraciones PostgreSQL',pg&&database.migrations!=null?integer(database.migrations)+' aplicadas':'No disponible'],
        ['Bucket de videos',measurement(storage)],
        ['Objetos con tamaño verificado',items.objects?formatBytes(items.objects.bytes):'No disponible',items.objects
          ?integer(items.objects.measured_count)+' de '+integer(items.objects.count)+' registrados · excluye cuota del Bucket':null],
        ['Última copia verificada',items.backup.lastSuccessfulAt?date(items.backup.lastSuccessfulAt):'No disponible'],
        ['Trabajos en cola',integer(countBy(items.queue,'status','queued'))],
        ['Procesando',integer(countBy(items.queue,'status','processing')+countBy(items.queue,'status','validating'))],
        ['Fallos registrados',integer(countBy(items.queue,'status','failed'))]]),
      panel('Proveedores de plataforma',metrics(Object.entries({video:'Video',payments:'Pagos',email:'Correo',billing:'Facturación'}).map(([key,label])=>
        [label,({simulated:'Simulado',configured:'Configurado',disconnected:'Desconectado'})[items.providers[key]]])),
        node('p','Conexiones verificadas '+date(checkedAt),'muted')),
      panel('Servicios e infraestructura',cards),
    ];
  },
  async settings() {
    const [s,billing]=await Promise.all([api('/settings'),api('/billing-config')]);
    const cards=node('div',null,'package-grid');
    for (const record of s.pricing) {
      if (s.video.simulated) cards.append(commercialOffer(record));
      else {
        const item=node('article',null,'package');
        item.append(node('h2',money(record.amount_minor,record.currency)),node('p',integer(record.credits)+' créditos · versión '+record.version));
        cards.append(item);
      }
    }
    const economics=s.video.simulated?await api('/commercial-costs'):null;
    return [billConfig(billing),metrics([['Referencia de video HD',money(s.video.reference.amountMinor,s.video.reference.currency)],['Duración inicial',s.video.reference.seconds+' s'],
      ['Duración máxima habilitada',s.video.maximumSeconds+' s'],['Monedas','PEN y USD']]),
      panel('Formatos de generación',actions(...s.video.aspects.map(key=>pill(key+' · '+s.video.dimensions[key].join('×'))))),
      economics?commercialCosts(economics,s.video):null,
      panel(s.video.simulated?'Ofertas de simulación':'Paquetes de créditos vigentes en la demo',cards),
      panel('Categorías financieras',actions(...s.categories.map(label=>pill(label)))),
      panel('Permisos por rol',matrix(s.roles))];
  },
  async moderation() {
    const m=await api(paging('/moderation'));
    return [
      metrics([['Esperando revisión',integer(m.total)],['Casos revisados',integer(m.reviewed)],['Solicitudes rechazadas',integer(countBy(m.results,'decision','reject'))],
        ['Reportes abiertos',integer(countBy(m.stats,'status','open'))],['Reportes resueltos',integer(countBy(m.stats,'status','resolved'))],
        ['Tiempo medio de cierre',m.averageMs===null?'Pendiente':decimal(m.averageMs/60000)+' min']]),
      split(distribution('Decisiones de moderación',m.results.map(r=>({label:named(r.decision),value:r.count}))),
        distribution('Reportes de usuarios',m.stats.map(r=>({label:named(r.status),value:r.count}))),true),
      panel('Revisión pendiente',table([['Trabajo',r=>identifier(r.id)],['Estado',r=>status(r.status)],['Fecha',r=>date(r.created_at)]],m.pending),
        showPage(state.page,m.next)),
    ];
  },
};

async function load() {
  const version=++state.version;
  disposeCharts();
  const contentPanel=$('content');
  contentPanel.replaceChildren($('control-loading').content.cloneNode(true));
  contentPanel.setAttribute('aria-busy','true');
  message('status','Cargando…');
  try {
    const content=await views[state.view]();
    if (state.version===version) { contentPanel.replaceChildren(...content); message('status'); }
  } catch (error) {
    if (state.version!==version) return;
    contentPanel.replaceChildren();
    if (error.status===401) return setIdentity(null);
    message('status',error.message,true);
  } finally {
    if (state.version===version) contentPanel.removeAttribute('aria-busy');
  }
}

function route() {
  if (!state.identity) return;
  const key=location.hash.slice(1);
  const available=Object.keys(sections).filter(section=>allow(sections[section][1]));
  state.view=available.includes(key)?key:available[0];
  state.page=1;
  state.customer=null;
  state.paymentMode=false;
  state.paymentFilters={};
  state.billingIssuer='';
  $('record').close();
  $('title').textContent=sections[state.view][0];
  $('filters').hidden=['infrastructure','settings'].includes(state.view);
  for (const item of filters.querySelectorAll('[data-only]')) {
    item.hidden=!item.dataset.only.split(' ').includes(state.view);
    for (const input of item.querySelectorAll('select,input')) {
      input.disabled=item.hidden;
      if (item.hidden) { input.value=input.name==='basis'?'estimated':''; }
    }
  }
  state.search=new URLSearchParams(data(filters));
  for (const item of $('navigation').children) item.setAttribute('aria-current',item.hash==='#'+state.view?'page':'false');
  void load();
}

function setIdentity(identity) {
  state.identity=identity;
  document.querySelector('.environment').textContent=identity?.mode==='demo'?'Demostración · Datos sintéticos':'Control interno';
  $('workspace').hidden=!identity; $('login-view').hidden=Boolean(identity);
  if (!identity) { state.version++; disposeCharts(); $('content').replaceChildren(); dialog.close(); $('record').close(); return; }
  $('navigation').replaceChildren(...Object.entries(sections).filter(([,value])=>allow(value[1])).map(([key,[label]])=>{
    const a=node('a'); a.href='#'+key; a.title=label; a.append(icon(icons[key]),node('span',label)); return a;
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
$('nav-toggle').addEventListener('click',()=>{
  const closed=$('workspace').classList.toggle('is-collapsed');
  $('nav-toggle').setAttribute('aria-expanded',String(!closed));
  $('nav-toggle').setAttribute('aria-label',closed?'Expandir navegación':'Plegar navegación');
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
