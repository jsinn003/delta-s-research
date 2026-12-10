import {mediaAccept,mediaName,mediaPicture,mediaResults,mediaSource} from './media.mjs';

const el=(tag,cls='',text='')=>Object.assign(document.createElement(tag),{className:cls,textContent:text});
const action=(label,handler,cls='')=>{
  const button=el('button',cls,label);
  button.type='button';
  button.addEventListener('click',handler);
  return button;
};

export function openMediaPicker({getMedia,initial,trigger,onSelect}) {
  const modal=el('dialog','component-dialog media-picker');
  modal.setAttribute('aria-label','Media Gallery');
  const search=el('input');
  search.type='search';
  search.placeholder='Search filenames…';
  search.setAttribute('aria-label','Search filenames');
  search.autofocus=true;
  const sort=el('select');
  sort.setAttribute('aria-label','Sort images');
  sort.add(new Option('File name','name'));
  sort.add(new Option('Recently added','recent'));
  const upload=el('input');
  upload.type='file';
  upload.accept=mediaAccept;
  upload.hidden=true;
  upload.setAttribute('aria-label','New image file');
  const uploadButton=action('Upload New Image',()=>upload.click());
  const filters=el('div','media-picker-filters');
  filters.append(search,sort,uploadButton,upload);
  const error=el('p','error');
  error.setAttribute('role','alert');
  const viewport=el('div','media-picker-scroll');
  const grid=el('div','media-picker-grid');
  grid.setAttribute('aria-label','Library images');
  viewport.append(grid);
  const previewTitle=el('strong');
  const dimensions=el('span','muted');
  dimensions.setAttribute('role','status');
  const previewPicture=el('div','media-picker-picture');
  const enlarge=action('View larger image',()=>{
    const open=modal.classList.toggle('media-picker-enlarged');
    enlarge.textContent=open?'Back to gallery':'View larger image';
    enlarge.setAttribute('aria-expanded',String(open));
    if(!open) cards.get(selected)?.focus();
  });
  enlarge.setAttribute('aria-expanded','false');
  const preview=el('aside','media-picker-preview');
  preview.append(previewPicture,previewTitle,dimensions,enlarge);
  const body=el('div','media-picker-body');
  body.append(viewport,preview);
  const footer=el('div','media-picker-footer');
  const count=el('span','muted');
  count.setAttribute('role','status');
  const confirm=action('Select Image',()=>{
    if(!selected || uploading) return;
    onSelect(selected);
    modal.close();
  },'primary');
  footer.append(count,action('Cancel',()=>modal.close()),confirm);
  modal.append(el('h2','','Media Gallery'),filters,error,body,footer);

  let selected=initial || '';
  let uploading=false;
  let cards=new Map();
  const pending=new Map();
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries) {
      if(!entry.isIntersecting) continue;
      pending.get(entry.target)?.();
      pending.delete(entry.target);
      observer.unobserve(entry.target);
    }
  },{root:viewport,rootMargin:'100px'});
  function select(path) {
    selected=path;
    confirm.disabled=!path || uploading;
    for(const [key,card] of cards) card.setAttribute('aria-pressed',String(key===path));
    preview.hidden=!path;
    if(!path) return;
    previewTitle.textContent=mediaName(path);
    dimensions.textContent='Reading dimensions…';
    mediaPicture(previewPicture,mediaSource(path,getMedia().data),{onSize:(width,height)=>{
      if(selected===path) dimensions.textContent=width?`${width} × ${height} px`:'Dimensions unavailable';
    }});
  }
  function render() {
    const {paths,data,added={}}=getMedia();
    sort.options[1].disabled=!paths.some(path=>Number.isFinite(added[path]));
    if(sort.selectedOptions[0]?.disabled) sort.value='name';
    const matches=mediaResults(paths,search.value,sort.value,added);
    observer.disconnect();
    pending.clear();
    cards=new Map();
    grid.replaceChildren();
    for(const path of matches) {
      const picture=el('span','media-picker-picture');
      const card=action('',()=>select(path),'media-picker-card');
      card.title=mediaName(path);
      card.setAttribute("aria-label",mediaName(path));

      const mark=el('span','media-picker-check','✓');
      mark.setAttribute('aria-hidden','true');
      card.append(picture,el('span','media-picker-filename',mediaName(path)),mark);
      const load=mediaPicture(picture,null,{lazy:true});
      picture.querySelector('.media-picture-state').textContent='Loading image…';
      pending.set(card,()=>load(mediaSource(path,data)));
      observer.observe(card);
      cards.set(path,card);
      grid.append(card);
    }
    if(!matches.length) grid.append(el('p','muted media-picker-empty','No images match your search.'));
    count.textContent=`${matches.length} ${matches.length===1?'image':'images'}`;
    select(paths.includes(selected)?selected:'');
  }
  grid.addEventListener('keydown',event=>{
    const buttons=[...cards.values()];
    const index=buttons.indexOf(event.target);
    if(index<0) return;
    const columns=getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns,ArrowDown:columns}[event.key];
    if(!step) return;
    event.preventDefault();
    buttons[Math.min(buttons.length-1,Math.max(0,index+step))]?.focus();
  });
  search.addEventListener('input',render);
  sort.addEventListener('change',render);
  uploadButton.hidden=!getMedia().upload;
  upload.addEventListener('change',async()=>{
    const file=upload.files[0];
    if(!file) return;
    uploading=true;
    confirm.disabled=true;
    uploadButton.disabled=true;
    error.textContent='';
    try {
      const path=await getMedia().upload(file);
      if(!modal.open) return;
      search.value='';
      sort.value='recent';
      selected=path;
      render();
      cards.get(path)?.focus();
    } catch(err) {
      error.textContent=err.message;
    } finally {
      uploading=false;
      confirm.disabled=!selected;
      uploadButton.disabled=false;
      upload.value='';
    }
  });
  modal.addEventListener('close',()=>{
    observer.disconnect();
    pending.clear();
    modal.remove();
    trigger.focus();
  },{once:true});
  document.body.append(modal);
  modal.showModal();
  render();
}
