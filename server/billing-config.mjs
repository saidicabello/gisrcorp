import { randomUUID } from 'node:crypto';
import { dateField, limaDay, textField } from './control-ledger.mjs';
import { problem } from './errors.mjs';
import { isInteger, validateRule } from './billing-tax.mjs';

export const billingKinds = {receipt:'Boleta de venta',invoice:'Factura',credit_note:'Nota de crédito',debit_note:'Nota de débito'};
export const uuidPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const billingText=(v,n,optional=false)=>textField(v??'',n,optional);
export const billingDate=v=>v?dateField(v):null;
export function validRuc(ruc) {
  if (typeof ruc!=='string'||!/^(10|20)\d{9}$/.test(ruc)) return false;
  return (11-[5,4,3,2,7,6,5,4,3,2].reduce((sum,x,i)=>sum+x*Number(ruc[i]),0)%11)%10===Number(ruc[10]);
}
const purposeList=['current','planned','demo','production_candidate'];
const entities=['natural_no_business','natural_business','legal','eirl','sac','other'];
const legalEntities=['legal','eirl','sac','other'];
const systems=['pending','see_contribuyente','pse','ose','facturador','other'];
const sets=['PEN','USD'];
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function fromList(value,list) {
  if (!list.includes(value)) throw problem(400,'billing_profile','Selecciona un valor válido del catálogo interno.');
  return value;
}
function email(value) {
  const v=billingText(value,160,true);
  if (v&&!emailPattern.test(v)) throw problem(400,'billing_email','Ingresa un correo válido.');
  return v;
}
export function buyerData(input,kind) {
  if (!input||typeof input!=='object'||Array.isArray(input)) throw problem(400,'billing_buyer','Completa el perfil del adquirente.');
  const document=billingText(input.document,20,true);
  if (kind==='invoice') {
    if (!validRuc(document)) throw problem(400,'billing_buyer_ruc','La factura requiere un RUC válido.');
    return {documentType:'RUC',document,name:billingText(input.name,150),address:billingText(input.address,180,true)};
  }
  const name=billingText(input.name,150,true);
  const documentType=billingText(input.documentType,20,true);
  if (document && (!['DNI','CE','PAS'].includes(documentType) || !(documentType==='DNI'?/^\d{8}$/:/^[A-Z0-9]{4,20}$/i).test(document))) {
    throw problem(400,'billing_buyer_document','Revisa el documento opcional de la boleta.');
  }
  return {documentType:document?documentType:'',document,name,address:''};
}

function fiscalData(input) {
  const type=fromList(input.entityType,entities), ruc=billingText(input.ruc,11);
  if (!validRuc(ruc) || (legalEntities.includes(type) ? !ruc.startsWith('20') : !ruc.startsWith('10'))) {
    throw problem(400,'billing_issuer_ruc','Revisa el RUC y el tipo de contribuyente.');
  }
  const country=billingText(input.country ?? 'PE',2);
  const ubigeo=billingText(input.ubigeo,6,true);
  if (!/^[A-Z]{2}$/.test(country)||ubigeo&&!/^\d{6}$/.test(ubigeo)) throw problem(400,'billing_location','Revisa país y ubigeo.');
  const startsOn=billingDate(input.startsOn), regimeOn=billingDate(input.regimeOn);
  const currencies=Array.isArray(input.currencies)?[...new Set(input.currencies)]:[];
  return {ruc,entityType:type,fiscalName:billingText(input.fiscalName,150),tradeName:billingText(input.tradeName,120),
    address:billingText(input.address,180,true),ubigeo,country,activity:billingText(input.activity,150,true),
    secondary:billingText(input.secondary,300,true),regime:fromList(input.regime??'pending',['pending','none','rmt','general','other']),
    startsOn,regimeOn,condition:fromList(input.condition??'pending',['pending','habido','other']),
    status:fromList(input.status??'pending',['pending','active','other']),representative:billingText(input.representative,150,true),
    fiscalEmail:email(input.fiscalEmail),businessEmail:email(input.businessEmail),
    electronic:fromList(input.electronic??'pending',['pending','unverified','verified']),
    system:fromList(input.system??'pending',systems),currencies:currencies.map(unit=>fromList(unit,sets)),
    information:billingText(input.information,260,true)};
}

export function billingConfiguration(db,box,clock) {
  const now=()=>new Date(clock()).toISOString();
  const issuer=db.prepare('SELECT * FROM billing_issuers WHERE id=?');
  const version=db.prepare(`SELECT v.*,i.purpose,i.closed_at FROM billing_issuer_versions v JOIN billing_issuers i ON i.id=v.issuer_id
    WHERE v.issuer_id=? AND (?=0 OR v.version=?) ORDER BY v.version DESC LIMIT 1`);
  const currentSeries=db.prepare(`SELECT * FROM billing_series WHERE issuer_id=? AND kind=? AND environment='demo' AND active=1`);
  async function readProfile(id,no=0) {
    const v=await version.get(id,no,no);
    return v&&{id,version:v.version,purpose:v.purpose,closedAt:v.closed_at,createdAt:v.created_at,
      ...JSON.parse(box.open('issuer:'+id+':'+v.version,v.profile_box))};
  }
  async function save(actor,data) {
    const purpose=fromList(data.purpose,purposeList);
    const id=data.id??randomUUID();
    const existing=await issuer.get(id);
    if (data.id&&!existing || existing?.closed_at || existing&&existing.purpose!==purpose) {
      throw problem(409,'billing_issuer','El perfil no existe, está cerrado o necesita una identidad nueva.');
    }
    const profile=fiscalData(data);
    const last=existing?await readProfile(id):null;
    if (last&&(last.ruc!==profile.ruc || last.entityType!==profile.entityType)) throw problem(409,'billing_issuer_identity','Un cambio de RUC o entidad requiere un perfil independiente.');
    if (!existing) {
      await db.prepare('INSERT INTO billing_issuers VALUES (?,?,?,NULL)').run(id,purpose,now());
    }
    const no=(last?.version??0)+1;
    await db.prepare('INSERT INTO billing_issuer_versions VALUES (?,?,?,?,?)').run(id,no,box.seal('issuer:'+id+':'+no,JSON.stringify(profile)),actor,now());
    return {id,version:no};
  }
  async function close(id) {
    const result=await db.prepare('UPDATE billing_issuers SET closed_at=? WHERE id=? AND closed_at IS NULL').run(now(),id);
    if (!result.changes) throw problem(409,'billing_issuer','El perfil no existe o ya está cerrado.');
    return {id};
  }
  async function series(data) {
    const profile=await issuer.get(data.issuerId);
    if (!profile||profile.closed_at||!['demo','production_candidate'].includes(profile.purpose)||
      !Object.hasOwn(billingKinds,data.kind)||!/^[-A-Z0-9]{2,10}$/.test(data.establishment??'')||!/^[A-Z0-9]{2,8}$/.test(data.series??'')) {
      throw problem(400,'billing_series','Revisa el emisor, establecimiento, tipo y serie.');
    }
    const env=profile.purpose==='demo'?'demo':'production';
    const id=randomUUID();
    const inserted=await db.prepare(`INSERT INTO billing_series(id,issuer_id,kind,establishment,environment,series,active)
      VALUES (?,?,?,?,?,?,0) ON CONFLICT(issuer_id,kind,establishment,environment,series) DO NOTHING`)
      .run(id,data.issuerId,data.kind,data.establishment,env,data.series);
    if (!inserted.changes) throw problem(409,'billing_series','La serie histórica no puede reutilizarse.');
    await db.prepare('UPDATE billing_series SET active=0 WHERE issuer_id=? AND kind=? AND environment=? AND active=1').run(data.issuerId,data.kind,env);
    await db.prepare('UPDATE billing_series SET active=1 WHERE id=?').run(id);
    return {id};
  }
  async function addRule(actor,input) {
    if (!await issuer.get(input.issuerId)) throw problem(404,'billing_issuer','No se encontró el emisor.');
    const body=validateRule(input);
    const evidence=billingText(input.source,300);
    const id=randomUUID();
    const changes=await db.prepare('INSERT INTO billing_rules VALUES (?,?,?,?,?) ON CONFLICT(issuer_id,effective_on) DO NOTHING')
      .run(id,input.issuerId,dateField(input.effectiveOn),JSON.stringify({...body,source:evidence,verified:false}),actor);
    if (!changes.changes) throw problem(409,'billing_rule','Ya existe una regla para esa vigencia.');
    return {id};
  }
  async function addUit(actor,input) {
    const {exercise,amountMinor}=input;
    if (!isInteger(exercise,2000,2099)||!isInteger(amountMinor,1,100_000_000)||
        exercise>Number(limaDay(new Date(clock())).slice(0,4))) throw problem(400,'billing_uit','Indica un ejercicio vigente o histórico y la UIT en céntimos.');
    const effectiveFrom=dateField(input.effectiveFrom??exercise+'-01-01');
    const effectiveTo=dateField(input.effectiveTo??exercise+'-12-31');
    if (effectiveFrom.slice(0,4)!==String(exercise)||effectiveTo.slice(0,4)!==String(exercise)||effectiveFrom>effectiveTo) {
      throw problem(400,'billing_uit','Verifica las fechas dentro del ejercicio.');
    }
    const result=await db.prepare('INSERT INTO billing_uit VALUES (?,?,?,?,?,?) ON CONFLICT(exercise) DO NOTHING')
      .run(exercise,amountMinor,effectiveFrom,effectiveTo,billingText(input.source,300),actor);
    if (!result.changes) throw problem(409,'billing_uit','El ejercicio ya tiene una UIT registrada.');
    return {id:String(exercise)};
  }
  async function rule(issuerId,day) {
    const row=await db.prepare('SELECT id,effective_on,body FROM billing_rules WHERE issuer_id=? AND effective_on<=? ORDER BY effective_on DESC LIMIT 1').get(issuerId,day);
    return row&&{id:row.id,effectiveOn:row.effective_on,...JSON.parse(row.body)};
  }
  async function config(full=false) {
    const raw=await db.prepare('SELECT id,purpose,opened_at,closed_at FROM billing_issuers ORDER BY opened_at DESC,id LIMIT 100').all();
    const profiles=[];
    for (const item of raw) {
      profiles.push(full?await readProfile(item.id):{id:item.id,purpose:item.purpose,closedAt:item.closed_at});
    }
    const catalog=await db.prepare('SELECT exercise,amount_minor,effective_from,effective_to,source FROM billing_uit ORDER BY exercise DESC').all();
    const series=await db.prepare('SELECT id,issuer_id,kind,establishment,series,environment,last_number,active FROM billing_series ORDER BY issuer_id,kind,series').all();
    const rules=(await db.prepare('SELECT id,issuer_id,effective_on,body FROM billing_rules ORDER BY effective_on DESC LIMIT 200').all())
      .map(({body,...row})=>({...row,...JSON.parse(body)}));
    const candidate=full&&profiles.find(p=>p.purpose==='production_candidate'&&!p.closedAt);
    return {profiles,catalog,series,rules,activation:{enabled:false,
      checklist:{profile:Boolean(candidate?.address&&candidate?.ubigeo&&candidate?.currencies?.length),
        taxpayerVerified:false,activityVerified:false,regimeVerified:false,startDate:Boolean(candidate?.startsOn),
        electronicAuthorized:false,accountingPolicyVerified:false,providerVerified:false,certificateVerified:false,
        credentialsVerified:false,seriesVerified:false,storageVerified:false,backupVerified:false,
        adminMfa:true,integrationVerified:false,ownerAuthorization:false}}};
  }
  async function auditVersions(id) {
    const rows=await db.prepare('SELECT version FROM billing_issuer_versions WHERE issuer_id=? ORDER BY version DESC LIMIT 100').all(id);
    const versions=[];
    for (const row of rows) versions.push(await readProfile(id,row.version));
    return {versions};
  }
  const latestDemo=()=>db.prepare("SELECT id FROM billing_issuers WHERE purpose='demo' AND closed_at IS NULL ORDER BY opened_at DESC,id DESC LIMIT 1").get();
  async function checkoutIssuer() {
    const row=await latestDemo();
    return row&&await readProfile(row.id);
  }
  return {readProfile,issuer:id=>issuer.get(id),save,close,series,addRule,addUit,config,auditVersions,rule,checkoutIssuer,latestDemo,
    currentSeries:(id,kind)=>currentSeries.get(id,kind)};
}
