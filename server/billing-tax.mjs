import { problem } from './errors.mjs';

export const scenarioRule = Object.freeze({
  igvBps:1600, ipmBps:200, monthlyBps:100, higherMonthlyBps:150, highCoefficientBps:null,
  monthlyUit:300, annualUit:1700, firstUit:15, lowerBps:1000, upperBps:2950, alertBps:8500,
  basis:'payment',priceMode:'included',classification:'taxable',
});
export const classifications=['taxable','exempt','unaffected','export_review'];
export const isInteger=(n,min=0,max=1_000_000_000_000)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function validateRule(input) {
  const result={};
  for (const k of ['igvBps','ipmBps','monthlyBps','higherMonthlyBps','lowerBps','upperBps','alertBps']) {
    if (!isInteger(input[k],0,10000)) throw problem(400,'billing_rule','Completa las tasas en puntos básicos.');
    result[k]=input[k];
  }
  for (const k of ['monthlyUit','annualUit','firstUit']) {
    if (!isInteger(input[k],1,100000)) throw problem(400,'billing_rule','Completa los límites en UIT.');
    result[k]=input[k];
  }
  if (result.igvBps+result.ipmBps>10000 || result.lowerBps>result.upperBps || result.firstUit>result.monthlyUit ||
      result.monthlyUit>=result.annualUit || !['payment','service_review','manual_review'].includes(input.basis) ||
      !['included','excluded'].includes(input.priceMode) || !classifications.includes(input.classification) ||
      !(input.highCoefficientBps==null || isInteger(input.highCoefficientBps,0,10000))) {
    throw problem(400,'billing_rule','Revisa las tasas, las bases y el criterio de emisión.');
  }
  return {...result,highCoefficientBps:input.highCoefficientBps??null,basis:input.basis,
    priceMode:input.priceMode,classification:input.classification};
}

function rounded(n,d) { return (n+d/2n)/d; }
function safe(n) {
  const value=Number(n);
  if (!Number.isSafeInteger(value)) throw problem(400,'billing_amount','El importe excede el rango admitido.');
  return value;
}
const fee=(n,bps)=>rounded(BigInt(n)*BigInt(bps),10000n);
export function taxBreakdown(amount,rule,{mode=rule.priceMode,classification=rule.classification}={}) {
  if (!isInteger(amount) || !['included','excluded'].includes(mode) || !classifications.includes(classification)) {
    throw problem(400,'billing_amount','Revisa el importe en céntimos y la clasificación.');
  }
  if (classification==='export_review') return null;
  const rate=classification==='taxable'?rule.igvBps+rule.ipmBps:0;
  const n=BigInt(amount);
  const base=mode==='included'?rounded(n*10000n,10000n+BigInt(rate)):n;
  const tax=mode==='included'?n-base:fee(n,rate);
  const igv=rate?rounded(tax*BigInt(rule.igvBps),BigInt(rate)):0n;
  return {base:safe(base),tax:safe(tax),total:safe(base+tax),igv:safe(igv),ipm:safe(tax-igv)};
}

export function rmtScenario(input,rule=scenarioRule) {
  const fields=['uit','monthlyRevenue','taxableSales','annualNetIncome','deductible','nonDeductible','expenses',
    'documentedCredit','openingVatCredit','paidMonthly','paidIncome','adjustments','loss','cash','operationalReserve'];
  for (const k of fields) if (!isInteger(input[k]??0,k==='adjustments'?-1_000_000_000_000:0)) {
    throw problem(400,'billing_scenario','Ingresa importes enteros válidos en céntimos.');
  }
  const sales=taxBreakdown(input.taxableSales??0,rule,{mode:input.includesTax===false?'excluded':'included',classification:'taxable'});
  const g=k=>BigInt(input[k]??0);
  const uit=g('uit');
  const annualNet=g('annualNetIncome');
  const cutoff=uit*BigInt(rule.monthlyUit), limit=uit*BigInt(rule.annualUit), first=uit*BigInt(rule.firstUit);
  const presumed=annualNet-g('deductible')+g('adjustments')-g('loss');
  const incomeBase=presumed<0n?0n:presumed;
  const min=(x,y)=>x<y?x:y, max=(x,y)=>x>y?x:y;
  const eligible=uit>0n && annualNet<=limit;
  const bracket=eligible?min(first,incomeBase):0n;
  const annualTax=eligible?fee(bracket,rule.lowerBps)+fee(incomeBase-bracket,rule.upperBps):null;
  const exceeds=annualNet>cutoff;
  const monthlyRate=!eligible || (exceeds&&rule.highCoefficientBps===null)?null
    :exceeds?Math.max(rule.higherMonthlyBps,rule.highCoefficientBps):rule.monthlyBps;
  const monthlyTax=monthlyRate===null?null:fee(g('monthlyRevenue'),monthlyRate);
  const vat=BigInt(sales.tax)-g('documentedCredit')-g('openingVatCredit');
  const vatDue=max(0n,vat), monthlyDue=monthlyTax===null?null:max(0n,monthlyTax-g('paidMonthly'));
  const incomeBalance=annualTax===null?null:annualTax-g('paidIncome');
  const reserve=incomeBalance===null||monthlyDue===null?null:vatDue+max(monthlyDue,max(0n,incomeBalance));
  return {sales,uit:safe(uit),monthlyLimit:safe(cutoff),annualLimit:safe(limit),firstLimit:safe(first),
    eligible,nearLimit:uit>0n&&annualNet*10000n>=limit*BigInt(rule.alertBps),
    incomeBase:safe(incomeBase),activeMonthlyRate:monthlyRate,monthlyTax:monthlyTax===null?null:safe(monthlyTax),
    monthlyDue:monthlyDue===null?null:safe(monthlyDue),annualTax:annualTax===null?null:safe(annualTax),paidIncome:safe(g('paidIncome')),
    incomeBalance:incomeBalance===null?null:safe(incomeBalance),vatDue:safe(vatDue),vatCredit:safe(max(0n,-vat)),
    operationalReserve:safe(g('operationalReserve')),taxReserve:reserve===null?null:safe(reserve),
    availableCash:reserve===null?null:safe(g('cash')-g('operationalReserve')-reserve),
    afterTax:annualTax===null?null:safe(annualNet-max(g('expenses'),g('deductible')+g('nonDeductible'))-annualTax)};
}
