import { url } from './store.mjs';

const extensions={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','image/avif':'avif'};
export const mediaAccept=Object.keys(extensions).join(',');
export const mediaName=path=>path.slice(path.lastIndexOf('/')+1);
export const mediaSource=(path,data)=>data[path] || url(path).href;

export async function stageImage(file, occupied) {
  const ext=extensions[file.type];
  if(!ext || !file.size || file.size>5_000_000) throw new Error('Choose a supported raster image up to 5 MB.');
  const name=file.name.replace(/\.[^.]+$/,'').replace(/[^a-z0-9_-]+/gi,'-') || 'image';
  let path;
  do {path='images/'+name+'-'+crypto.randomUUID().slice(0,8)+'.'+ext;}
  while(occupied.includes(path));
  const data=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error || new Error('Could not read this image.'));
    reader.readAsDataURL(file);
  });
  return {path,data};
}

export function mediaResults(paths, query, order, added) {
  const term=query.trim().toLocaleLowerCase();
  const alphabetical=(a,b)=>mediaName(a).localeCompare(mediaName(b),undefined,{numeric:true,sensitivity:'base'}) || a.localeCompare(b);
  const timestamp=path=>Number.isFinite(added[path])?added[path]:0;
  return paths.filter(path=>mediaName(path).toLocaleLowerCase().includes(term)).sort((a,b)=>
    (order==='recent'?timestamp(b)-timestamp(a):0) || alphabetical(a,b));
}

export function mediaPicture(container,src,{lazy=false,onSize=()=>{}}={}) {
  const img=new Image();
  img.alt='';
  img.decoding='async';
  if(lazy) img.loading='lazy';
  const state=document.createElement('span');
  state.className='media-picture-state';
  state.textContent='Loading image…';
  container.replaceChildren(img,state);
  img.addEventListener('load',()=>{
    state.hidden=true;
    onSize(img.naturalWidth,img.naturalHeight);
  },{once:true});
  img.addEventListener('error',()=>{
    img.hidden=true;
    state.textContent='Image unavailable';
    onSize(0,0);
  },{once:true});
  if(src) img.src=src;
  else state.textContent='Preview unavailable';
  return source=>{img.src=source;};
}
