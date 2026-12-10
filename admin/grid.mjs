import { parseRows } from './components.mjs';

export function cellGrid(initial, changed) {
  const wrapper=document.createElement('div');
  wrapper.className='grid-editor';
  const scroll=document.createElement('div');
  scroll.className='editable-table';
  const table=document.createElement('table');
  scroll.append(table);
  wrapper.append(scroll);
  let rows=initial.map(values=>values.map(value=>String(value ?? '')));
  const action=(label,handler)=>{
    const button=document.createElement('button');
    button.type='button';
    button.textContent=label;
    button.addEventListener('click',handler);
    return button;
  };
  const tools=document.createElement('div');
  tools.className='actions';
  const redraw=()=>{
    table.replaceChildren();
    rows.forEach((values,i)=>{
      const row=table.insertRow();
      values.forEach((value,j)=>{
        const input=document.createElement('input');
        input.value=value;
        input.setAttribute('aria-label',i===0?`Header ${j+1}`:`Row ${i}, column ${j+1}`);
        input.addEventListener('input',()=>{rows[i][j]=input.value;changed();});
        row.insertCell().append(input);
      });
    });
    changed();
  };
  const attempt=operation=>{
    try { operation();error.textContent='';redraw(); }
    catch (e) {error.textContent=e.message;}
  };
  tools.append(action('Add row',()=>attempt(()=>{
    if (rows.length>=301) throw new Error('Use up to 300 data rows.');
    rows.push(rows[0].map(()=>''));
  })),action('Remove last row',()=>attempt(()=>{
    if (rows.length>2) rows.pop();
  })),action('Add column',()=>attempt(()=>{
    if (rows[0].length>=24) throw new Error('Use up to 24 columns.');
    rows.forEach(row=>row.push(''));
  })),action('Remove last column',()=>attempt(()=>{
    if (rows[0].length>2) rows.forEach(row=>row.pop());
  })));
  const details=document.createElement('details');
  const summary=document.createElement('summary');
  summary.textContent='Bulk import';
  const input=document.createElement('textarea');
  input.setAttribute('aria-label','Bulk data');
  input.placeholder='Paste pipe- or tab-separated rows, including the header';
  const error=document.createElement('p');
  error.className='error';
  error.setAttribute('role','status');
  details.append(summary,input,action('Import into grid',()=>attempt(()=>{
    const imported=input.value.includes('\t') ? input.value.trimEnd().split(/\r?\n/).map(line=>line.split('\t')) : parseRows(input.value);
    if (imported.length<2 || imported.length>301 || imported[0].length<1 || imported[0].length>24 ||
        imported.some(row=>row.length!==imported[0].length)) throw new Error('Use a header and at least one data row with matching column counts.');
    rows=imported;
  })));
  wrapper.append(tools,details,error);
  redraw();
  return {element:wrapper, rows:()=>rows};
}
