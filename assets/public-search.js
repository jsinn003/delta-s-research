(() => {
  const input=document.querySelector('#search');
  const data=document.querySelector('#public-search-data');
  if (!input || !data) return;
  const entries=JSON.parse(data.textContent.replace(/^<!-- cms:search -->|<!-- \/cms:search -->$/g,''));
  const popup=document.createElement('div');
  const results=document.createElement('div');
  const empty=document.createElement('p');
  popup.className='public-search-popup';
  results.id='public-search-options';
  results.setAttribute('role','listbox');
  empty.className='public-search-empty';
  empty.setAttribute('role','status');
  empty.textContent='No results found';
  popup.append(results,empty);
  popup.hidden=true;
  input.after(popup);
  if(!input.labels?.length) input.setAttribute('aria-label','Search research');
  input.setAttribute('role','combobox');
  input.setAttribute('aria-autocomplete','list');
  input.setAttribute('aria-controls',results.id);
  input.setAttribute('aria-expanded','false');
  let options=[], index=-1;
  const lower=value=>String(value||'').toLowerCase();
  const close=()=>{
    popup.hidden=true;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
    index=-1;
  };
  function select(next) {
    index=next;
    options.forEach((option,i)=>option.setAttribute('aria-selected',String(i===index)));
    const current=options[index];
    if(!current) return;
    input.setAttribute('aria-activedescendant',current.id);
    current.scrollIntoView({block:'nearest'});
  }
  function render() {
    const query=lower(input.value.trim());
    if(!query) {close();return;}
    const scored=entries.map(row=>{
      const fields=[row.title,row.tags.join(' '),row.summary,row.date,row.date.replaceAll('-','.'),row.group,row.weekly?'week of '+row.date:''].map(lower);
      const score=query.split(/\s+/).reduce((total,word)=>{
        const position=fields.findIndex(value=>value.includes(word));
        return position<0 || total<0 ? -1 : total+[32,16,8,4,4,2,2][position];
      },0);
      return {row,score:score < 0 ? score : score+(lower(row.title).startsWith(query)?16:0)};
    }).filter(item=>item.score>=0).sort((a,b)=>b.score-a.score);
    options=scored.map(({row},i)=>{
      const anchor=document.createElement('a');
      anchor.href=row.path;
      anchor.id='public-search-option-'+i;
      anchor.className='public-search-option';
      anchor.tabIndex=-1;
      anchor.setAttribute('role','option');
      anchor.setAttribute('aria-selected','false');
      const title=document.createElement('span');
      const start=lower(row.title).indexOf(query);
      if(start>=0) {
        const mark=document.createElement('mark');
        mark.textContent=row.title.slice(start,start+query.length);
        title.append(row.title.slice(0,start),mark,row.title.slice(start+query.length));
      } else title.textContent=row.title;
      const arrow=document.createElement('span');
      arrow.textContent='↗';
      arrow.setAttribute('aria-hidden','true');
      const meta=document.createElement('small');
      meta.textContent=[row.weekly && row.date ? 'Week of '+row.date : row.date,row.group].filter(Boolean).join(' · ');
      anchor.append(title,arrow,meta);
      return anchor;
    });
    index=-1;
    input.removeAttribute('aria-activedescendant');
    results.replaceChildren(...options);
    empty.hidden=options.length>0;
    popup.hidden=false;
    input.setAttribute('aria-expanded','true');
  }
  input.addEventListener('input',render);
  input.addEventListener('focus',render);
  input.addEventListener('keydown',event=>{
    if(event.key==='Escape' || event.key==='Tab') {close();return;}
    if(['ArrowUp','ArrowDown'].includes(event.key)) {
      if(popup.hidden && input.value.trim()) render();
      if(!options.length || popup.hidden) return;
      event.preventDefault();
      select(index===-1 ? (event.key==='ArrowDown'?0:options.length-1) :
        (index+(event.key==='ArrowDown'?1:-1)+options.length)%options.length);
    }
    if(event.key==='Enter' && !popup.hidden && index>=0) options[index].click();
  });
  document.addEventListener('click',event=>{if(event.target!==input && !popup.contains(event.target)) close();});
})();
