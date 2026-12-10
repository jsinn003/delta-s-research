import { createGitHub, editorSource } from './github.mjs';
import { productionConfig } from './production-config.mjs';
import { validatePublishedFiles } from './publish-security.mjs';

export const productionMode=typeof location!=='undefined' && !(location.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(location.hostname));
let adapter;
export const production = ()=> {
  if(!adapter) throw Error('Sign in to GitHub first.');
  return adapter;
};

export async function openProduction(token, progress) {
  if(!productionConfig.enabled || location.origin!==productionConfig.origin || !productionConfig.branch) {
    throw Error('Production authentication is locked pending Owner verification.');
  }
  if(window!==window.top || window.opener || navigator.serviceWorker?.controller) {
    throw Error('Open Admin directly in a clean browser tab with no service worker before signing in.');
  }
  if(navigator.serviceWorker && (await navigator.serviceWorker.getRegistrations()).length) {
    throw Error('A service worker is registered on this origin. Production sign-in is blocked.');
  }
  const key='delta-cms-receipt:'+productionConfig.repository+':'+productionConfig.branch;
  // Recovery metadata contains only commit hashes and file count.
  const receipt={read:()=>JSON.parse(localStorage.getItem(key)||'null'),write:value=>{
    if(value) localStorage.setItem(key,JSON.stringify(value));
    else localStorage.removeItem(key);
  }};
  const next=createGitHub({...productionConfig,validate:validatePublishedFiles,progress,receipt});
  const info=await next.signIn(token);
  adapter=next;
  return info;
}
export function closeProduction() {
  adapter?.signOut();
  adapter=undefined;
}
export {editorSource};
