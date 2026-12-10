import { descendants, parse } from './source.mjs';

const tags=new Set(('div section aside figure figcaption p h2 h3 h4 h5 h6 ul ol li dl dt dd blockquote pre code span strong b em i s del u mark small sup sub br hr table thead tbody tfoot tr th td caption a img '+
  'svg g defs symbol use rect circle ellipse path polygon polyline line text tspan title desc clipPath mask pattern linearGradient radialGradient stop').toLowerCase().split(' '));
const attributes=new Set(('id class title role lang dir alt width height loading decoding colspan rowspan scope start datetime '+
  'viewBox preserveAspectRatio x y x1 y1 x2 y2 cx cy r rx ry d points transform fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-opacity opacity text-anchor dominant-baseline font-size font-family font-weight clip-path mask gradientUnits gradientTransform offset stop-color stop-opacity xmlns').toLowerCase().split(' '));
const localImage=/^(?:\.\.\/)*\/?images\/[\w%(). -]+\.(?:png|jpe?g|gif|webp|avif)$/i;

export function checkAdvanced(original, candidate) {
  if(original===candidate) return [];
  if(candidate.length>200_000) return ['A source fragment can contain up to 200,000 characters.'];
  const before=descendants(parse(original));
  let after;
  try { after=descendants(parse(candidate,{strict:true})); }
  catch (error) {return [error.message];}
  const anchored=nodes=>nodes.map(node=>node.markup.match(/\sid\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i)?.slice(1).find(Boolean)).filter(Boolean);
  const problems=new Set();
  if (before.some(node=>/^(?:script|iframe|object|embed|style|template)$/.test(node.tag) ||
    /\s(?:on\w+|srcdoc)\s*=/i.test(node.markup))) {
    problems.add('This fragment contains protected executable content. Edit its passive children separately.');
  }
  if (!after.length || after.some(node=>node.end===node.open && !/^(?:img|br|hr)$/.test(node.tag) && !/\/\s*>$/.test(node.markup))) {
    problems.add('Use explicitly closed elements for the replacement fragment.');
  }
  const newIDs=anchored(after);
  if(anchored(before).some(id=>!newIDs.includes(id))) problems.add('Keep existing IDs so published anchors remain valid.');
  if(new Set(newIDs).size!==newIDs.length) problems.add('Each ID must be unique within the fragment.');
  const template=document.createElement('template');
  template.innerHTML=candidate;
  if (after.length!==template.content.querySelectorAll('*').length) problems.add('The browser repairs this fragment. Use valid standalone HTML or SVG.');
  for (const element of template.content.querySelectorAll('*')) {
    const tag=element.localName.toLowerCase();
    if (!tags.has(tag)) problems.add('Unsupported or executable element: '+tag);
    for (const {name,value} of [...element.attributes]) {
      const key=name.toLowerCase();
      if (key==='src' && tag==='img' && localImage.test(value) && !/%(?:2f|5c)/i.test(value)) continue;
      if (['href','xlink:href'].includes(key) && ['use','a'].includes(tag) && /^#[\w:.-]+$/.test(value)) continue;
      if (key==='xmlns' && value!=='http://www.w3.org/2000/svg') {
        problems.add('Unsupported namespace.');
        continue;
      }
      if (!(attributes.has(key) || /^aria-[a-z-]+$/.test(key)) ||
          /url\s*\(/i.test(value) && !/^url\(#[\w:.-]+\)$/.test(value)) {
        problems.add('Unsupported or active attribute: '+name);
      }
    }
  }
  return [...problems];
}

// Show a compact before/after diff with unchanged context.
export function sourceDiff(before, after) {
  if(before===after) return 'No changes.';
  const left=before.split('\n');
  const right=after.split('\n');
  let prefix=0, suffix=0;
  while(prefix<Math.min(left.length,right.length) && left[prefix]===right[prefix]) prefix++;
  while(suffix<Math.min(left.length,right.length)-prefix && left.at(-1-suffix)===right.at(-1-suffix)) suffix++;
  return [
    ...left.slice(Math.max(0,prefix-2),prefix).map(line=>'  '+line),
    ...left.slice(prefix,left.length-suffix).map(line=>'− '+line),
    ...right.slice(prefix,right.length-suffix).map(line=>'+ '+line),
    ...right.slice(right.length-suffix,right.length-suffix+2).map(line=>'  '+line)
  ].join('\n');
}

export function advancedDialog(source, apply) {
  const dialog=document.createElement('dialog');
  dialog.className='component-dialog advanced-dialog';
  const title=document.createElement('h2');
  title.textContent='Advanced component source';
  const explanation=document.createElement('p');
  explanation.textContent='Only checked HTML and SVG changes can be applied. Executable components remain protected.';
  const code=document.createElement('textarea');
  code.value=source;
  code.readOnly=!apply;
  code.spellcheck=false;
  code.setAttribute('aria-label','Component source');
  const diff=document.createElement('pre');
  diff.setAttribute('aria-label','Source changes');
  const status=document.createElement('p');
  status.setAttribute('role','status');
  const action=(name,handler)=>{
    const button=document.createElement('button');
    button.type='button';
    button.textContent=name;
    button.addEventListener('click',handler);
    return button;
  };
  let checked;
  const save=action('Apply checked changes',()=>{
    if (!apply || checked!==code.value || checkAdvanced(source,code.value).length) return;
    apply(code.value);
    dialog.close();
  });
  const check=()=>{
    checked=code.value;
    const problems=checkAdvanced(source,checked);
    diff.textContent=sourceDiff(source,checked);
    status.textContent=problems.length ? problems.join(' ') : checked===source ? 'Original source retained.' : 'Passed the component safety checks.';
    save.disabled=!apply || problems.length>0 || checked===source;
  };
  code.addEventListener('input',()=>{checked=undefined;save.disabled=true;status.textContent='Check changes to update the diff.';});
  dialog.append(title,explanation,code,action('Check changes',check),diff,status,
    action('Cancel',()=>dialog.close()),save);
  dialog.addEventListener('close',()=>dialog.remove());
  document.body.append(dialog);
  check();
  dialog.showModal();
}
