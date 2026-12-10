import { patch, escapeHTML } from './source.mjs';

export const isList = node => ['ul','ol'].includes(node?.tag);
export const listItems = list => list.children.filter(node=>node.tag==='li' && node.end>node.open);
const change=(start,stop,text)=>({start,stop,text});
const slice=(source,node)=>source.slice(node.start,node.end);
const wrap=(tag,html)=>`<${tag}>${html}</${tag}>`;
const itemHTML=html=>wrap('li',html || '<br>');

export function addListItems(source,list,after,contents=['']) {
  const pos=after?.end ?? list.close;
  const text=contents.map(itemHTML).join('');
  return {next:patch(source,[change(pos,pos,text)]),focus:pos};
}

export function removeListItem(source,item) {
  const items=listItems(item.parent);
  const index=items.indexOf(item);
  return {next:patch(source,[change(item.start,item.end,'')]),
    focus:items[index-1]?.start ?? (items[index+1] ? items[index+1].start-(item.end-item.start) : null)};
}

export function moveListItem(source,item,other) {
  const text=slice(source,item), adjacent=slice(source,other);
  return {next:patch(source,[change(item.start,item.end,adjacent),change(other.start,other.end,text)]),
    focus:other.start+(item.start<other.start ? adjacent.length-text.length : 0)};
}

export function indentListItem(source,item,previous,kind) {
  const child=[...previous.children].reverse().find(node=>isList(node) && node.tag===kind && node.end>node.open);
  const pos=child?.close ?? previous.close;
  const prefix=child ? '' : '<'+kind+'>';
  const moving=slice(source,item);
  return {next:patch(source,[change(item.start,item.end,''),change(pos,pos,child?moving:wrap(kind,moving))]),focus:pos+prefix.length};
}

export function outdentListItem(source,item) {
  const list=item.parent;
  const owner=list.parent;
  const before=source.slice(list.open,item.start);
  const after=source.slice(item.end,list.close);
  const closing=source.slice(list.close,list.end);
  // Following siblings become children of the outdented item so document order is preserved.
  const keepWrapper=before.trim() || /\sid\s*=/i.test(list.markup);
  const remaining=keepWrapper ? list.markup+before+closing : '';
  const tail=after.trim() ? wrap(list.tag,after) : '';
  const moving=source.slice(item.start,item.close)+tail+source.slice(item.close,item.end);
  return {next:patch(source,[change(list.start,list.end,remaining),change(owner.end,owner.end,moving)]),
    focus:owner.end+remaining.length-(list.end-list.start)};
}

export function clipboardListItems(html,plain,sanitize) {
  if (html) {
    const template=document.createElement('template');
    template.innerHTML=html;
    const list=template.content.querySelector('ul,ol');
    if (list) {
      const serialize=item=>{
        let content='';
        let inline='';
        for (const child of item.childNodes) {
          if (child.nodeType===1 && ['ul','ol'].includes(child.localName)) {
            content+=sanitize(inline)+wrap(child.localName,readList(child).map(itemHTML).join(''));
            inline='';
          } else if (child.nodeType===3) inline+=escapeHTML(child.textContent);
          else if (child.nodeType===1) inline+=child.outerHTML;
        }
        return content+sanitize(inline);
      };
      const readList=element=>[...element.children].filter(item=>item.localName==='li').map(serialize);
      return {items:readList(list),structured:true};
    }
  }
  const lines=plain.replace(/\r\n?/g,'\n').split('\n');
  if(lines.length>1 && !lines.at(-1)) lines.pop();
  return lines.length>1 ? {items:lines.map(escapeHTML),structured:false} : null;
}
