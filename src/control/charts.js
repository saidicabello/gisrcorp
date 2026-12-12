import { Chart, BarController, BarElement, CategoryScale, DoughnutController, ArcElement, Filler, Legend,
  LineController, LineElement, LinearScale, PointElement, Tooltip } from 'chart.js';

Chart.register(BarController,BarElement,CategoryScale,DoughnutController,ArcElement,Filler,Legend,
  LineController,LineElement,LinearScale,PointElement,Tooltip);
Chart.defaults.color='#a9b9c4';
Chart.defaults.font.family='"Inter Variable",system-ui,sans-serif';
Chart.defaults.animation=false;

const palette=['#63e9c9','#89b8ff','#f1cc87','#c8a4f7','#f7a6b3','#9ee6e8','#b5cad5'];
const mounted=new Set();
const element=(tag,className)=>Object.assign(document.createElement(tag),{className});
export function disposeCharts() {
  for (const chart of mounted) chart.destroy();
  mounted.clear();
}

export function chart(title,labels,series,{type='line',format=String,horizontal=false,detail=true}={}) {
  const panel=element('section','panel chart-panel');
  const heading=element('h2','chart-title');
  heading.textContent=title;
  panel.append(heading);
  if (!labels.length || !series.length || !series.some(s=>s.data.some(n=>n!==0 && n!==null))) {
    const empty=element('p','empty');
    empty.textContent='Sin valores para el período seleccionado.';
    panel.append(empty);
    return panel;
  }
  const plot=element('div',type==='doughnut'?'plot plot-ring':'plot');
  const canvas=element('canvas','');
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',title);
  plot.append(canvas);
  panel.append(plot);
  const isRing=type==='doughnut';
  const output=element('output','chart-selection');
  output.setAttribute('aria-live','polite');
  panel.append(output);
  const pretty=value=>Array.isArray(value)?value.map(format).join(' → '):format(value);
  if (detail) {
    const details=element('details','chart-values');
    const toggle=element('summary','');
    toggle.textContent='Consultar valores';
    details.append(toggle);
    details.addEventListener('toggle',()=>{
      if (!details.open || details.childElementCount>1) return;
      const list=element('ul','chart-data');
      labels.forEach((label,i)=>{
        const row=element('li','');
        row.textContent=[label,...series.map(s=>s.name+': '+pretty(s.data[i]))].join(' · ');
        list.append(row);
      });
      details.append(list);
    });
    panel.append(details);
  }
  requestAnimationFrame(()=>{
    if (!canvas.isConnected) return;
    const datasets=series.map((set,i)=> {
      const color=set.color || palette[i%palette.length];
      return {
        label:set.name,data:set.data,borderColor:isRing?'#152329':color,
        backgroundColor:isRing?labels.map((_,j)=>palette[j%palette.length]):set.colors || (type==='line'?color+'25':color+'b8'),
        fill:type==='line' && i===0,borderWidth:type==='bar'?0:2,
        borderRadius:type==='bar'?5:0,pointRadius:labels.length<3?4:2,pointHoverRadius:5,tension:.22,
        barPercentage:.66,maxBarThickness:38,
      };
    });
    const category={type:'category',grid:{color:'transparent'},ticks:{autoSkip:true,maxTicksLimit:8,maxRotation:32,font:{size:11},
      callback(value) { return this.getLabelForValue(value); }}};
    const value={type:'linear',grid:{color:'#2d434c'},ticks:{maxTicksLimit:6,callback:tick=>format(tick)}};
    const axes=horizontal?{x:value,y:category}:{x:category,y:value};
    const instance=new Chart(canvas,{
      type,data:{labels,datasets},
      options:{
        animation:false,responsive:true,maintainAspectRatio:false,indexAxis:horizontal?'y':'x',
        scales:isRing?{}:axes,cutout:isRing?'70%':undefined,
        interaction:{mode:isRing?'nearest':'index',intersect:isRing},
        onClick:(_event,selection)=>{
          const selected=selection[0];
          if (!selected) return;
          const s=series[selected.datasetIndex];
          output.textContent=labels[selected.index]+' · '+s.name+': '+pretty(s.data[selected.index]);
        },
        plugins:{
          legend:{display:isRing || series.length>1,position:'bottom',labels:{boxWidth:10,boxHeight:8,padding:12,font:{size:10},usePointStyle:true}},
          tooltip:{backgroundColor:'#263742',borderColor:'#476068',borderWidth:1,padding:9,
            callbacks:{label:context=>context.dataset.label+': '+pretty(context.raw)}},
        },
      },
    });
    mounted.add(instance);
  });
  return panel;
}

export function heatmap(title,points) {
  const panel=element('section','panel');
  const heading=element('h2',''); heading.textContent=title; panel.append(heading);
  const list=element('div','heatmap');
  const scale=Math.max(1,...points.map(row=>row.value));
  for (const row of points) {
    const tile=element('div','heat-cell');
    tile.style.setProperty('--level',String(row.value/scale));
    tile.title=row.period+': '+row.value+' eventos';
    tile.textContent=row.period+' · '+row.value;
    list.append(tile);
  }
  if (!points.length) { const empty=element('p','empty'); empty.textContent='Sin actividad en el período.'; panel.append(empty); }
  else panel.append(list);
  return panel;
}
