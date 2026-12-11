import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { voucherAmount } from './voucher-pdf.mjs';
import { billingKinds } from './billing-config.mjs';

export const demoLegend='DOCUMENTO DE PRUEBA — SIN VALIDEZ TRIBUTARIA';
export const documentHash=bytes=>createHash('sha256').update(bytes).digest('hex');
const logoFile=new URL('../src/restored-assets/logo-oso-gisr.jpg',import.meta.url);
const money=(amount,unit)=>voucherAmount(amount,unit).replace(/\s/g,' ');
const chars={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'};
const clean=value=>String(value??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu,'').replace(/[&<>"']/g,c=>chars[c]);
const tag=(name,value)=>'<'+name+'>'+clean(value)+'</'+name+'>';

export function buildInternalXml(data) {
  const {number,kind,day,issuer,buyer,reference,reason,base,tax,total,currency,rule,classification,credits}=data;
  const group=(name,pairs)=>'<'+name+'>'+pairs.map(([k,v])=>tag(k,v)).join('')+'</'+name+'>';
  return Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<GisrcorpBillingTest schemaVersion="1" environment="demo">'+
    tag('Advertencia',demoLegend)+group('Documento',[['Tipo',kind],['Numero',number],['FechaLima',day],['Referencia',reference],['Motivo',reason]])+
    group('Emisor',[['Ruc',issuer.ruc],['Nombre',issuer.fiscalName],['Domicilio',issuer.address],['Ubigeo',issuer.ubigeo]])+
    group('Adquirente',[['TipoDocumento',buyer.documentType],['Documento',buyer.document],['Nombre',buyer.name],['Domicilio',buyer.address]])+
    group('Servicio',[['Concepto','Créditos para generación de video HD'],['Cantidad',1],['Unidad','Paquete'],['Creditos',credits],
      ['PrecioUnitarioMenor',total],['DescuentoMenor',0]])+
    group('Importes',[['Moneda',currency],['Clasificacion',classification],['BaseMenor',base],['ImpuestoMenor',tax],
      ['TotalMenor',total],['Regla',rule]])+'</GisrcorpBillingTest>\n');
}

export async function buildBillingPdf(data) {
  const doc=await PDFDocument.create();
  const page=doc.addPage([595,842]), regular=await doc.embedFont(StandardFonts.Helvetica), bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const logo=await doc.embedJpg(await readFile(logoFile));
  const ink=rgb(.06,.10,.17), turquoise=rgb(.07,.73,.65), white=rgb(1,1,1), pale=rgb(.93,.97,.98);
  const sanitise=(value,font)=>Array.from(String(value??'').replace(/\s/g,' '),c=>{
    try { font.encodeText(c); return c; } catch { return '?'; }
  }).join('');
  function text(value,x,y,size,font=regular,color=ink) {
    page.drawText(sanitise(value,font),{x,y,size,font,color,maxWidth:500-(x-48),lineHeight:size+3});
  }
  const rectangle=(x,y,width,height,color)=>page.drawRectangle({x,y,width,height,color});
  doc.setTitle(billingKinds[data.kind]+' '+data.number);
  doc.setAuthor('GISRCORP');
  doc.setSubject(demoLegend);
  doc.setCreationDate(new Date(data.issuedAt));
  doc.setModificationDate(new Date(data.issuedAt));
  rectangle(0,642,595,200,ink); rectangle(0,640,595,3,turquoise);
  page.drawImage(logo,{x:48,y:740,width:46,height:46});
  text(data.issuer.tradeName,110,764,18,bold,white);
  text(demoLegend,48,693,12,bold,turquoise);
  text(billingKinds[data.kind]+' '+data.number,48,659,21,bold,white);
  text('Fecha de emisión en Lima  '+data.day,48,611,11,bold);
  text('Emisor · '+data.issuer.fiscalName+' · RUC '+data.issuer.ruc,48,580,12,bold);
  text(data.issuer.address,48,549,10);
  text('Adquirente · '+(data.buyer.name||'Consumidor de demostración'),48,502,12,bold);
  text([data.buyer.documentType,data.buyer.document,data.buyer.address].filter(Boolean).join(' · '),48,469,10);
  rectangle(48,327,499,108,pale);
  text('Créditos para generación de video HD',62,409,13,bold);
  text('Cantidad 1  ·  Unidad paquete  ·  Créditos '+data.credits,62,382,10);
  text('Precio unitario '+money(data.total,data.currency)+'   ·   Descuento '+money(0,data.currency),62,354,10);
  text('Valor de venta y base imponible  '+money(data.base,data.currency),48,296,12);
  text('Impuesto  '+money(data.tax,data.currency),48,267,12);
  text('Total  '+money(data.total,data.currency)+'  '+data.currency,48,224,24,bold);
  if (data.reference) {
    text('Documento relacionado  '+data.reference,48,180,11,bold);
    text(data.reason,48,152,10);
  }
  text('Representación interna de demostración. Sin firma ni constancia oficial.',48,81,10);
  return Buffer.from(await doc.save());
}

// An external adapter must verify official responses and idempotency before integration.
export function mockBillingProvider() {
  return {mode:'demo',async submit({scenario}) {
    if (scenario==='reject') return {state:'simulated_rejected',code:'mock_rejected'};
    return {state:'simulated_accepted',code:'mock_accepted'};
  }};
}
