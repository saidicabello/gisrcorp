export function projectScenario({price,hourly,seconds,hours,fixed,fee,sales}) {
  // Input units are cents, seconds, hours, basis points and whole jobs.
  const gpu=(BigInt(hourly)*BigInt(seconds)+1800n)/3600n;
  const commission=(BigInt(price)*BigInt(fee)+5000n)/10000n;
  const margin=BigInt(price)-gpu-commission;
  const capacity=Math.floor(hours*3600/seconds);
  const realizable=Math.min(sales,capacity);
  const residualHours=Math.max(0,hours*3600-realizable*seconds);
  const idle=(BigInt(hourly)*BigInt(residualHours)+1800n)/3600n;
  // Break-even within the paid slot includes the entire GPU reservation.
  const overhead=BigInt(fixed)+BigInt(hourly)*BigInt(hours);
  const afterCommission=BigInt(price)-commission;
  const minimum=afterCommission>0n ? Number((overhead+afterCommission-1n)/afterCommission) : null;
  const result=BigInt(realizable)*afterCommission-overhead;
  return {gpu:Number(gpu),commission:Number(commission),margin:Number(margin),idle:Number(idle),
    result:Number(result),capacity,realizable,minimum:minimum!=null && minimum<=capacity?minimum:null};
}
