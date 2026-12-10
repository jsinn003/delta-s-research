import { descendants, parse, escapeHTML } from './source.mjs';

const tags = new Set('b strong i em u s strike del ins br a span mark code sub sup small abbr kbd cite q time'.split(' '));
export const inlineTag = tag => tags.has(tag);

export const safeLink = value =>
  /^(?:https?:\/\/|mailto:)[^\s\u0000-\u001f]+$/i.test(value) ||
  /^(?!\/\/)[^:\\\s\u0000-\u001f]+$/.test(value);

export function inlineEditor(original) {
  const saved = new Map();
  const originalComments=new Set([...original.matchAll(/<!--([\s\S]*?)-->/g)].map(match=>match[1]));
  const make = html=>{
    const template=document.createElement('template');
    template.innerHTML=html;
    return template;
  };
  const initial=make(original);
  const lexical=descendants(parse(original));
  const existing=[...initial.content.querySelectorAll('*')];
  if (lexical.length===existing.length && lexical.every((node,i)=>node.tag===existing[i].localName && inlineTag(node.tag))) {
    for (const [index, element] of existing.entries()) {
      const node=lexical[index];
      const id=String(index);
      saved.set(id,{tag:node.tag, open:node.markup, close:original.slice(node.close,node.end), href:element.getAttribute('href')});
      // Keep display formatting without exposing arbitrary historical attributes in the Admin DOM.
      for (const attr of [...element.attributes]) {
        if (attr.name==='href' && safeLink(attr.value)) continue;
        if (attr.name==='class' && /^(?:inline-highlight|strikethrough)$/.test(attr.value)) continue;
        element.removeAttribute(attr.name);
      }
      element.dataset.editorInline=id;
    }
  }
  function serialize(parent, preserve, used) {
    let html='';
    for (const node of parent.childNodes) {
      if (node.nodeType===Node.TEXT_NODE) {html+=escapeHTML(node.data);continue;}
      if (node.nodeType===Node.COMMENT_NODE && preserve && originalComments.has(node.data)) html+='<!--'+node.data+'-->';
      if (node.nodeType!==Node.ELEMENT_NODE) continue;
      const tag=node.localName;
      if (['script','style','iframe','object','svg','math','template'].includes(tag)) continue;
      const inner=serialize(node,preserve,used);
      if (!inlineTag(tag)) {
        if (['div','p'].includes(tag) && html) html+='<br>';
        html+=inner;continue;
      }
      const id=node.dataset.editorInline;
      const previous=preserve && !used.has(id) ? saved.get(id) : null;
      const href=node.getAttribute('href');
      if (previous?.tag===tag && previous.href===href) {
        used.add(id);
        html+=previous.open+inner+previous.close;
      } else if (tag==='br') html+='<br>';
      else {
        const attrs=tag==='a' && href && safeLink(href) ? ' href="'+escapeHTML(href)+'"' : '';
        const cls=['inline-highlight','strikethrough'].includes(node.className) ? ' class="'+node.className+'"' : '';
        html+='<'+tag+attrs+cls+'>'+inner+'</'+tag+'>';
      }
    }
    return html;
  }
  const shown=saved.size || !existing.length ? initial.innerHTML : serialize(initial.content,false,new Set());
  return {
    shown,
    paste: html=>serialize(make(html).content,false,new Set()),
    save: html=>html===shown ? original : serialize(make(html).content,true,new Set())
  };
}
