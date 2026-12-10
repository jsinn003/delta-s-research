const symbols={
  Dashboard:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  'All Content':'M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h8',
  Research:'M4 19V5 M4 19h16 M7 15l4-5 3 2 5-6',
  'Weekly Insights':'M3 12h4l3-7 4 14 3-7h4',
  Education:'M3 5c4-1 7 0 9 2 2-2 5-3 9-2v13c-4-1-7 0-9 2-2-2-5-3-9-2z M12 7v13',
  Announcements:'M4 10v5h4l8 4V6l-8 4z M19 10l2-2 M19 15l2 2 M7 15l2 5',
  Drafts:'M4 7h6l2 2h8v11H4z M4 7V4h7l2 2h7v3',
  'Media Library':'M3 4h18v16H3z M3 17l5-5 4 4 3-3 6 6 M15 9h.01',
  'Version History':'M4 11a8 8 0 1 1 2 6 M4 5v6h6 M12 8v5l3 2',
  Settings:'M4 7h16 M4 17h16 M8 4v6 M16 14v6',
  'Create article':'M12 5v14 M5 12h14',
  Preview:'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  Edit:'M4 20h4l12-12-4-4L4 16z M14 6l4 4'
};
export function icon(name) {
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  svg.classList.add('ui-icon');
  const path=document.createElementNS(ns,'path');
  path.setAttribute('d',symbols[name] || symbols['All Content']);
  svg.append(path);
  return svg;
}

export function confirmAction(message, label='Confirm', danger=false) {
  const modal=document.createElement('dialog');
  modal.className='component-dialog confirm-dialog';
  const form=document.createElement('form');
  form.method='dialog';
  const title=document.createElement('h2');
  title.textContent=label;
  const text=document.createElement('p');
  text.textContent=message;
  const actions=document.createElement('div');
  actions.className='actions';
  const cancel=document.createElement('button');
  cancel.textContent='Cancel';
  cancel.type='button';
  cancel.addEventListener('click',()=>modal.close('cancel'));
  cancel.autofocus=true;
  const submit=document.createElement('button');
  submit.textContent=label;
  submit.type='button';
  submit.addEventListener('click',()=>modal.close('confirm'));
  submit.className=danger?'danger-solid':'primary';
  modal.setAttribute('aria-label',label);
  actions.append(cancel, submit);
  form.append(title,text,actions);
  modal.append(form);
  document.body.append(modal);
  return new Promise(resolve=>{
    modal.addEventListener('close',()=>{
      resolve(modal.returnValue==='confirm');
      modal.remove();
    },{once:true});
    modal.showModal();
  });
}
