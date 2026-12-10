import { production, productionMode } from './production.mjs';
const root = new URL('../', import.meta.url);
export const url = path => new URL(String(path).split('/').map(encodeURIComponent).join('/'), root);
export async function read(path, json = false) {
  if(productionMode) {
    if(path==='local-cms/baseline-education') return production().read('education.html',false);
    return production().read(path,json);
  }
  const response = await fetch(url(path), { cache: 'no-store' });
  if (!response.ok) throw new Error(`Cannot read ${path} (${response.status})`);
  return json ? response.json() : response.text();
}
export const state = () => productionMode ? production().state() : read('local-cms/state', true);
export async function commit(payload) {
  if(productionMode) return production().commit(payload);
  const response = await fetch(url('local-cms/commit'), {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Local simulation failed');
  return result;
}

const database = () => new Promise((resolve, reject) => {
  const request = indexedDB.open('delta-s-local-cms', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('drafts', {keyPath:'path'});
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
export async function drafts(method='getAll', value) {
  const db = await database();
  try {
    return await new Promise((resolve,reject) => {
      const transaction = db.transaction('drafts', method === 'getAll' ? 'readonly' : 'readwrite');
      const request = transaction.objectStore('drafts')[method](...(value === undefined ? [] : [value]));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

export async function gitHistory(path,sha) {
  if(productionMode) return production().gitHistory(path,sha);
  const target=url(sha?'local-cms/git-version':'local-cms/git-history');
  target.searchParams.set('path',path);
  if (sha) target.searchParams.set('sha',sha);
  const response=await fetch(target);
  if (!response.ok) throw new Error('This file is not present in that historical revision.');
  return sha?response.text():response.json();
}

export async function mediaUsage(path) {
  if(productionMode) {
    const catalog=await read('content/catalog.json',true);
    const refs=[];
    const paths=['index.html','research.html','market-insights.html','education.html','announcements/index.html',...catalog.map(row=>row.path)];
    for(let i=0;i<paths.length;i+=6) {
      const batch=paths.slice(i,i+6);
      const docs=await Promise.all(batch.map(documentPath=>read(documentPath)));
      docs.forEach((html,index)=>{if(mentionsImage(html,path)) refs.push({path:batch[index],kind:'current'});});
    }
    return {available:true,references:refs,historyUnverified:true};
  }
  const target=url('local-cms/media');
  target.searchParams.set('path',path);
  const response=await fetch(target);
  const result=await response.json();
  if (!response.ok) throw new Error(result.error || 'Cannot check image usage');
  return result;
}

export async function withMediaLock(operation) {
  return navigator.locks ? navigator.locks.request('delta-cms-media', operation) : operation();
}

export function mentionsImage(source, path) {
  const template=document.createElement('template');
  let text=source;
  for (let i=0;i<2;i++) {
    template.innerHTML=text.replaceAll('<','&lt;');
    text=template.content.textContent.replace(/(?:%[a-f0-9]{2})+/gi, match=>{
      try {return decodeURIComponent(match);} catch {return match;}
    });
  }
  text=text.replace(/\\([a-f0-9]{1,6})\s?/gi,(_match,hex)=>{
    const number=parseInt(hex,16);
    return number<=0x10ffff ? String.fromCodePoint(number) : '';
  });
  const filename=path.slice(path.lastIndexOf('/')+1).normalize('NFC').toLowerCase();
  const safe=filename.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  return new RegExp('(?<![\\p{L}\\p{N}_.%+\\-])'+safe+'(?![\\p{L}\\p{N}_.%+\\-])','u').test(text.normalize('NFC').toLowerCase());
}
