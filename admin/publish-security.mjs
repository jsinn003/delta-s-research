import { articlePath } from './github.mjs';
import { reviewedScripts } from './reviewed-scripts.mjs';

const domain='https://deltasresearch.com';
const trustedScripts=new Set(['/assets/site-nav.js','/assets/public-search.js','/assets/article-charts.js']);
const forbidden='iframe,frame,frameset,object,embed,base,form,template,foreignObject,animate,animateMotion,animateTransform,set,handler,listener';
const localAsset=/^\/(?:images\/[^/]+\.(?:png|jpe?g|gif|webp|avif)|assets\/[^/]+\.(?:css|png)|favicon\.ico)$/i;
const utf8=new TextEncoder();
const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',utf8.encode(text))),x=>x.toString(16).padStart(2,'0')).join('');

function isSafeCSS(text) {
  const css=text.replace(/\/\*[\s\S]*?\*\//g,'');
  if (/\\|expression\s*\(|(?:^|[;{])\s*behavior\s*:|-moz-binding/i.test(css)) return false;
  const imports=[...css.matchAll(/@import\s+([^;\n]+(?:;[^;\n]+)*?);(?=\s*(?:\n|$))/gi)];
  const stripped=css.replace(/@import\s+url\(['"]https:\/\/fonts\.googleapis\.com\/css2\?[^'"\n]+['"]\)\s*;/gi,'');
  if (/@import\b/i.test(stripped)) return false;
  return [...stripped.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)].every(match=>/^#[\w:.-]+$/.test(match[2])) &&
    imports.every(match=>match[1].includes('https://fonts.googleapis.com/css2?'));
}

export async function validatePublishedHTML(html,path) {
  const inert=document.createElement('template');
  inert.innerHTML=html;
  const base=new URL(path,domain+'/');
  const fail=reason=>{throw new Error('Publication blocked: '+reason+' ('+path+').');};
  const seen=new Map();
  if(inert.content.querySelector(forbidden)) fail('unsupported active markup');
  for(const element of inert.content.querySelectorAll('*')) {
    const tag=element.localName.toLowerCase();
    if(tag==='meta' && element.hasAttribute('http-equiv')) fail('HTTP-equivalent meta directive');
    if(tag==='style' && !isSafeCSS(element.textContent)) fail('unapproved CSS resource');
    if(tag==='script') {
      if(element.hasAttribute('src')) {
        const src=new URL(element.getAttribute('src'),base);
        if(src.origin!==domain || src.search || src.hash || !trustedScripts.has(src.pathname) || element.textContent.trim()) fail('unapproved script source');
      } else if(element.getAttribute('type')==='application/json' && element.id==='public-search-data' && ['research.html','market-insights.html'].includes(path)) {
        const data=JSON.parse(element.textContent.replace(/^<!-- cms:search -->|<!-- \/cms:search -->$/g,''));
        const directory=path==='research.html'?'research/':'insights/';
        if(!Array.isArray(data) || data.some(row=>!articlePath(row.path)||!row.path.startsWith(directory))) fail('unsafe search destination');
      } else {
        const hash=await digest(element.textContent);
        const allowed=(reviewedScripts[path]||[]).filter(x=>x===hash).length;
        seen.set(hash,(seen.get(hash)||0)+1);
        if(seen.get(hash)>allowed) fail('script differs from the reviewed history');
      }
    }
    if(tag==='link') {
      const rel=element.getAttribute('rel');
      const target=new URL(element.getAttribute('href')||'',base);
      const legacyFont=path==='options-guide.html' && (
        (rel==='preconnect' && ['https://fonts.googleapis.com/','https://fonts.gstatic.com/'].includes(target.href)) ||
        (rel==='stylesheet' && target.origin==='https://fonts.googleapis.com' && target.pathname==='/css2')
      );
      if(!legacyFont && (!['stylesheet','icon','apple-touch-icon'].includes(rel) || target.origin!==domain || !localAsset.test(target.pathname))) fail('unapproved link resource');
    }
    for(const {name,value} of [...element.attributes]) {
      const key=name.toLowerCase();
      if(key.startsWith('on')) {
        if(!(path==='index.html'&&tag==='button'&&element.id==='research-toggle'&&key==='onclick'&&value==='toggleResearch()')) fail('inline event handler');
      }
      if(['srcdoc','formaction','action','is'].includes(key)) fail('active attribute');
      if(key==='target' && value!=='_self') fail('a link may not open an auxiliary browsing context');
      if(key==='style' && !isSafeCSS(value)) fail('unapproved inline style');
      if(['href','xlink:href','src','poster','background','data'].includes(key)) {
        const url=new URL(value,base);
        if(!['http:','https:','mailto:'].includes(url.protocol)) fail('unsafe or local-only URL');
        if(key==='src'&&tag!=='script' && (tag!=='img'||url.origin!==domain||!localAsset.test(decodeURIComponent(url.pathname)))) fail('unapproved image source');
        if(element.namespaceURI==='http://www.w3.org/2000/svg' && ['href','xlink:href'].includes(key) && !/^#[\w:.-]+$/.test(value)) fail('external SVG reference');
      }
      if(key==='srcset') for(const candidate of value.split(',')) {
        const url=new URL(candidate.trim().split(/\s+/)[0],base);
        if(url.origin!==domain || !localAsset.test(decodeURIComponent(url.pathname))) fail('unsafe responsive image source');
      }
      if(tag!=='style' && ['fill','stroke','filter','mask','clip-path','cursor'].includes(key) && !isSafeCSS(value)) fail('unapproved SVG resource');
    }
  }
}
export async function validatePublishedFiles(files) {
  for(const [path,value] of Object.entries(files)) {
    if(typeof value!=='string') continue;
    if(path.endsWith('.html')) await validatePublishedHTML(value,path);
    if(path.startsWith('content/editor/')) {
      const source=JSON.parse(value);
      if(typeof source.html!=='string' || !source.row || path!=='content/editor/'+source.row.path+'.json') throw Error('Invalid published editing source.');
      await validatePublishedHTML(source.html,source.row.path);
    }
  }
}
