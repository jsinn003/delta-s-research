import { escapeHTML } from './source.mjs';
import { url } from './store.mjs';

const unsafe = 'script,iframe,frame,frameset,object,embed,base,form,input,button,select,textarea,meta,link,template,foreignObject,animate,animateMotion,animateTransform,set,audio,video,source,track';
const rasterData = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=]+$/i;
export const previewSandbox = 'allow-scripts';

export function previewDocument(source, path, media={}) {
  // A template is inert even during parsing: it cannot fetch a hostile image or frame.
  const fragment=document.createElement('template');
  fragment.innerHTML=source;
  fragment.content.querySelectorAll(unsafe).forEach(node=>node.remove());
  const base=url(path);
  for (const element of fragment.content.querySelectorAll('*')) {
    for (const attr of [...element.attributes]) {
      const name=attr.name.toLowerCase();
      if (name.startsWith('on') || ['srcdoc','action','formaction','srcset','ping','autofocus','target','is'].includes(name)) element.removeAttribute(attr.name);
      if (['href','xlink:href'].includes(name) && !/^#[\w:.-]+$/.test(attr.value)) element.removeAttribute(attr.name);
      if (name==='src' || name==='poster') {
        element.removeAttribute(attr.name);
        if (name!=='src' || element.localName!=='img') continue;
        try {
          const resolved=new URL(attr.value,base);
          const asset=decodeURIComponent(resolved.pathname.slice(1));
          if (resolved.origin!==location.origin || !/^images\/[^/]+\.(?:png|jpe?g|webp|gif|avif)$/i.test(asset)) continue;
          if (Object.hasOwn(media,asset) && rasterData.test(media[asset])) element.setAttribute(name,media[asset]);
          else element.setAttribute(name,resolved.href);
        } catch { /* Invalid paths are not loaded. */ }
      }
    }
  }
  for (const style of fragment.content.querySelectorAll('style')) style.textContent=style.textContent.replace(/^\s*@import[^\n]*$/gmi,'');
  const styleURL=url('assets/site-responsive.css');
  const chartURL=url('assets/article-charts.js');
  const navURL=url('assets/site-nav.js');
  const policy=`default-src 'none'; img-src ${location.origin}/images/ data:; style-src 'unsafe-inline' ${styleURL}; script-src ${chartURL} ${navURL}; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
  const styles='<style>.cms-chart canvas{display:block;max-width:100%}.data-table-wrap{overflow:auto}.reveal{opacity:1!important;transform:none!important}svg,img{max-width:100%}</style>';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${escapeHTML(policy)}"><link rel="stylesheet" href="${styleURL}">${styles}</head><body>${fragment.innerHTML}<script src="${navURL}"><\/script><script src="${chartURL}"><\/script></body></html>`;
}
