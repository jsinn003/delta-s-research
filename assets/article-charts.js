(() => {
  const palette = ['#ddd','#a7bbc4','#d1ad83','#9aada0'];
  function renderChart(block) {
    const data = JSON.parse(block.dataset.chart);
    const canvas = block.querySelector('canvas');
    const output = block.querySelector('output');
    const ctx = canvas?.getContext('2d');
    if (!ctx || !output || !data.labels?.length || !Array.isArray(data.series)) return ()=>{};
    const listeners = new AbortController();
    const {signal} = listeners;
    const values = data.series.flatMap(series=>series.values).filter(Number.isFinite);
    const lo = values.reduce((min,value)=>Math.min(min,value),0);
    const hi = values.reduce((max,value)=>Math.max(max,value),0) || (lo === 0 ? 1 : 0);
    let width, height, selected = -1;
    const position = index => 44+(width-65)*(index+0.5)/data.labels.length;
    const ordinate = value => 12+(height-42)*(hi-value)/(hi-lo || 1);
    function draw() {
      width = block.clientWidth;
      height = Math.max(180,Math.min(width*.48,320));
      const dpr = devicePixelRatio || 1;
      canvas.style.width = width+'px'; canvas.style.height=height+'px';
      canvas.width = width*dpr; canvas.height=height*dpr;
      ctx.scale(dpr,dpr);
      if (width<66) return;
      ctx.font='10px sans-serif'; ctx.fillStyle='#aaa'; ctx.strokeStyle='#444';
      for (let i=0;i<=4;i++) {
        const value=lo+(hi-lo)*i/4;
        const y=ordinate(value);
        ctx.fillText(Number(value.toPrecision(3)),0,y+3,40);
        ctx.beginPath(); ctx.moveTo(43,y); ctx.lineTo(width-12,y); ctx.stroke();
      }
      data.labels.forEach((label,i)=>{
        if (i % Math.ceil(data.labels.length / Math.max(1,Math.floor(width/80)))===0)
          ctx.fillText(label,position(i)-10,height-8,66);
      });
      data.series.forEach((series,j)=>{
        ctx.strokeStyle=ctx.fillStyle=palette[j%palette.length];
        const barWidth=Math.min(22,(width-65)/data.labels.length/(data.series.length+1));
        let first=0, last=0, started=false;
        const endSegment=()=>{
          if (!started) return;
          ctx.stroke();
          if (data.type==='area') {
            ctx.lineTo(last,ordinate(0)); ctx.lineTo(first,ordinate(0)); ctx.closePath();
            ctx.globalAlpha=.17; ctx.fill(); ctx.globalAlpha=1;
          }
          started=false;
        };
        series.values.forEach((value,i)=>{
          if (value===null) { endSegment(); return; }
          const x=position(i), y=ordinate(value);
          if (data.type==='bar') ctx.fillRect(x+j*barWidth-data.series.length*barWidth/2,y,barWidth-1,ordinate(0)-y);
          else {
            if (!started) {ctx.beginPath();ctx.moveTo(x,y);first=x;started=true;}
            else ctx.lineTo(x,y);
            last=x;
          }
        });
        endSegment();
        if (selected>=0 && series.values[selected]!==null) {
          ctx.beginPath();ctx.arc(position(selected),ordinate(series.values[selected]),3,0,Math.PI*2);ctx.fill();
        }
      });
      output.textContent = selected<0 ? data.series.map(s=>s.name).join(' · ') :
        data.labels[selected]+' · '+data.series.map(s=>s.name+': '+(s.values[selected] ?? '—')).join(' · ');
    }
    canvas.tabIndex=0;
    canvas.addEventListener('pointermove',event=>{
      selected=Math.max(0,Math.min(data.labels.length-1,Math.floor((event.offsetX-44)*data.labels.length/Math.max(width-65,1))));
      draw();
    },{signal});
    canvas.addEventListener('keydown',event=>{
      if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      selected=Math.max(0,Math.min(data.labels.length-1,selected+(event.key==='ArrowLeft'?-1:1)));
      draw();
    },{signal});
    const observer=new ResizeObserver(draw);
    observer.observe(block.querySelector('.chart-canvas-wrap') || block);
    draw();
    return ()=>{observer.disconnect();listeners.abort();};
  }
  window.renderDeltaChart=renderChart;
  for (const block of document.querySelectorAll('.cms-chart[data-chart]')) {
    try { renderChart(block); } catch { /* One malformed block must not stop other charts. */ }
  }
})();
