import { regions, descendants, hasClass, patch, escapeHTML, attribute, imageAttributes, replaceSlot } from './source.mjs';
import { componentTypes, presets, table, chart, snapshot, figure, relativeImagePath } from './components.mjs';
import { url } from './store.mjs';
import { inlineEditor, inlineTag, safeLink } from './inline.mjs';
import { cellGrid } from './grid.mjs';
import { advancedDialog } from './advanced.mjs';
import { openMediaPicker } from './media-picker.mjs';
import { mediaName, mediaPicture, mediaSource } from './media.mjs';
import { isList, listItems, addListItems, removeListItem, moveListItem, indentListItem, outdentListItem, clipboardListItems } from './lists.mjs';

const textual = new Set(['p','h2','h3','h4','h5','li','th','td','figcaption','dt','dd','blockquote']);
const atomic = new Set(['svg','script','style','iframe','object','embed','canvas','input','select','button','form','math','video','audio','template']);
const dangerous = node => atomic.has(node.tag) || node.tag.includes('-') || hasClass(node,'embed-block') || /\s(?:on\w+|srcdoc)\s*=/i.test(node.markup || '');
const protectedWithin = node => dangerous(node) || node.children.some(protectedWithin);
const inlineOnly = node => inlineTag(node.tag) && !dangerous(node) && node.children.every(inlineOnly);
const htmlOf = (source,node) => source.slice(node.start,node.end);
const inside = (source,node) => source.slice(node.open,node.close);
const button = (label, action) => {
  const element=document.createElement('button');
  element.type='button'; element.textContent=label; element.addEventListener('click',action);
  return element;
};
const div = (cls, text='') => Object.assign(document.createElement('div'),{className:cls,textContent:text});

function validatedImageField(key,value) {
  if (['width','height'].includes(key) && !/^[1-9]\d{0,4}$/.test(value)) throw new Error('Width and height must be positive whole numbers.');
  if (key==='loading' && !['lazy','eager'].includes(value)) throw new Error('Loading must be lazy or eager.');
  if (key==='decoding' && !['sync','async','auto'].includes(value)) throw new Error('Decoding must be sync, async or auto.');
  if (key==='srcset' && value.split(',').some(candidate=>
    !/^(?:\.\.\/)*\/?images\/[^\s:,?#]+(?:\s+(?:[1-9]\d*w|(?:\d+(?:\.\d+)?|\.\d+)x))?$/.test(candidate.trim()))) {
    throw new Error('Use local images and optional w/x descriptors in responsive sources.');
  }
  return value;
}

function originalChartData(node) {
  const decoder=document.createElement('template');
  decoder.innerHTML='<span data-value="'+(attribute(node,'data-chart') || '').replaceAll('"','&quot;')+'"></span>';
  return decoder.content.firstElementChild.dataset.value;
}

function replaceCellText(markup, value) {
  const template=document.createElement('template');
  template.innerHTML=markup;
  const walker=document.createTreeWalker(template.content,NodeFilter.SHOW_TEXT);
  const text=template.content.textContent;
  let start=0,end=0;
  while(start<Math.min(text.length,value.length) && text[start]===value[start]) start++;
  while(end<Math.min(text.length,value.length)-start && text.at(-1-end)===value.at(-1-end)) end++;
  const insertion=value.slice(start,value.length-end);
  const stop=text.length-end;
  let offset=0;
  let inserted=false;
  for (let node=walker.nextNode();node;node=walker.nextNode()) {
    const from=offset;
    offset+=node.length;
    if (offset<start || from>stop) continue;
    const a=Math.max(0,start-from);
    const b=Math.min(node.length,stop-from);
    node.data=node.data.slice(0,a)+(inserted?'':insertion)+node.data.slice(b);
    inserted=true;
  }
  if (!inserted) template.content.append(document.createTextNode(insertion));
  return template.innerHTML;
}

function tableMarkup(source,node,initial,rows) {
  const generated=table(rows);
  if (!node) return generated;
  const records=descendants(node).filter(item=>item.tag==='tr');
  const edits=[];
  const formattedCell=(value,tag)=>`<${tag}>${escapeHTML(value)}</${tag}>`;
  for (const [i, row] of records.entries()) {
    if (i>=rows.length) {
      edits.push({start:row.start,stop:row.end,text:''});
      continue;
    }
    const cells=row.children.filter(cell=>['th','td'].includes(cell.tag));
    for (const [j,cell] of cells.entries()) {
      if (j>=rows[i].length) edits.push({start:cell.start,stop:cell.end,text:''});
      else if (rows[i][j]!==initial[i][j]) {
        edits.push({start:cell.open,stop:cell.close,text:replaceCellText(inside(source,cell),rows[i][j])});
      }
    }
    if (rows[i].length>cells.length) {
      const tag=cells.at(-1)?.tag ?? (i===0?'th':'td');
      edits.push({start:row.close,stop:row.close,text:rows[i].slice(cells.length).map(value=>formattedCell(value,tag)).join('')});
    }
  }
  if (rows.length>records.length) {
    const last=records.at(-1);
    const tail=rows.slice(records.length).map(row=>'<tr>'+row.map(value=>formattedCell(value,'td')).join('')+'</tr>').join('\n');
    const inHead=last?.parent.tag==='thead';
    const at=inHead ? last.parent.end : last?.end ?? node.close;
    edits.push({start:at,stop:at,text:inHead?'<tbody>'+tail+'</tbody>':'\n'+tail});
  }
  const offset=node.start;
  return patch(htmlOf(source,node),edits.map(({start,stop,text})=>({start:start-offset,stop:stop-offset,text})));
}

function editable(node) {
  return textual.has(node.tag) || /\b(?:callout-label|watch-item-asset|watch-item-name|watch-item-note|stat-value|stat-label|snapshot-asset|snapshot-value|snapshot-change|extended-quote-body|extended-quote-attr)\b/.test(node.markup);
}

export function visualEditor(host, model, dirty, getMedia) {
  let source=model.html;
  let currentRegions;
  let slots=[];
  let renderedItems=[];
  let chartViews=[];
  let flush=()=>{};
  model.flush=()=>flush();
  const dispose=()=>chartViews.splice(0).forEach(close=>close());
  model.disposeEditor=dispose;
  function showChart(container,html) {
    container.innerHTML=html;
    const block=container.querySelector('.cms-chart');
    return block && window.renderDeltaChart ? window.renderDeltaChart(block) : ()=>{};
  }
  const past=[], future=[];
  function remember(focus) {
    past.push({source,focus});
    future.length=0;
  }
  function focusItem(position) {
    if (position==null) return;
    const element=host.querySelector(`[data-list-item="${position}"] > .editable`);
    if (!element) return;
    element.focus();
    const selection=window.getSelection();
    selection.selectAllChildren(element);
    selection.collapseToEnd();
  }
  function set(next,focus=null,previousFocus=null) {
    if (next===source) return;
    remember(previousFocus);
    source=next; model.html=next; dirty(); render(); focusItem(focus);
  }
  function history(undo) {
    const lastFocus=Number(document.activeElement?.parentElement?.dataset.listItem);
    flush();
    const from=undo?past:future, to=undo?future:past;
    if (!from.length) return;
    const saved=from.pop();
    to.push({source,focus:Number.isFinite(lastFocus)?lastFocus:null});
    source=saved.source;model.html=source;dirty();render();focusItem(saved.focus);
  }
  function listChange(operation,previousFocus,combineTyping=false) {
    const before=source;
    const length=past.length;
    flush();
    const {next,focus}=operation();
    const originalFocus=typeof previousFocus==='function'?previousFocus():previousFocus;
    set(next,focus,originalFocus);
    if (combineTyping && before!==source) past.splice(length,past.length-length,{source:before,focus:originalFocus});
  }
  function makeText(node,parent,start=node.open,stop=node.close,listControls=null) {
    const slot={owner:node,start,stop};
    slots.push(slot);
    const element=document.createElement(textual.has(node.tag) && !['li','th','td','dt','dd','figcaption'].includes(node.tag) ? node.tag : 'div');
    element.className='editable';
    element.contentEditable='true';
    element.setAttribute('aria-label',listControls?'Edit list item':`Edit ${node.tag}`);
    if(listControls) element.setAttribute('aria-describedby','list-keyboard-help');
    let original=source.slice(start,stop);
    const rich=inlineEditor(original);
    element.innerHTML=rich.shown;
    let edited=false;
    const commit=()=>{
      if (!edited) return;
      edited=false;
      const next=rich.save(element.innerHTML);
      if (next===original) return;
      remember(listControls?node.start:null);
      source=replaceSlot(source,slot,next,currentRegions.nodes,slots);
      model.html=source;
      for (const [element,item] of renderedItems) element.dataset.listItem=item.start;
      original=next;
      dirty();
    };
    element.addEventListener('paste', event=>{
      event.preventDefault();
      const html=event.clipboardData.getData('text/html');
      const plain=event.clipboardData.getData('text/plain');
      const list=listControls && clipboardListItems(html,plain,rich.paste);
      if (list?.items.length) {
        const items=[...list.items];
        if (!list.structured) {
          document.execCommand('insertHTML',false,items.shift());
          if (!items.length) return;
        } else if (!node.children.some(child=>!inlineOnly(child)) && !element.textContent.trim()) {
          const [first,...rest]=items;
          commit();
          const firstClose=source.slice(node.close,node.end);
          const restMarkup=rest.map(item=>'<li>'+item+'</li>').join('');
          set(patch(source,[{start:node.open,stop:node.end,text:first+firstClose+restMarkup}]),
            rest.length?node.open+first.length+firstClose.length:node.start,node.start);
          return;
        }
        listControls.add(items,!list.structured);
        return;
      }
      document.execCommand('insertHTML',false,rich.paste(html || escapeHTML(plain).replaceAll('\n','<br>')));
    });
    if(listControls) element.addEventListener('keydown',event=>{
      const shortcut=(event.ctrlKey || event.metaKey) && !event.altKey;
      if (shortcut && ['z','y'].includes(event.key.toLowerCase())) {
        event.preventDefault();history(event.key.toLowerCase()==='z'&&!event.shiftKey);return;
      }
      if (event.key==='Escape') {
        event.preventDefault();listControls.leave();return;
      }
      if (event.key==='Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (!listControls.nest(event.shiftKey)) listControls.leave();
        return;
      }
      if (event.key!=='Enter' || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      const selection=window.getSelection();
      if (!event.shiftKey && selection.isCollapsed && element.contains(selection.anchorNode)) {
        const remaining=selection.getRangeAt(0).cloneRange();
        remaining.setEnd(element,element.childNodes.length);
        if (!remaining.toString().trim()) {listControls.add();return;}
      }
      document.execCommand('insertLineBreak');
    });
    element.addEventListener('drop',event=>event.preventDefault());
    const updateToolbar=()=>{
      for (const control of host.querySelectorAll('[data-command]')) {
        control.setAttribute('aria-pressed',String(document.queryCommandState(control.dataset.command)));
      }
    };
    element.addEventListener('focus',()=>{flush=commit;updateToolbar();});
    element.addEventListener('keyup',updateToolbar);
    element.addEventListener('pointerup',updateToolbar);
    element.addEventListener('input',()=>{edited=true;dirty();});
    element.addEventListener('blur',commit);
    parent.append(element);
  }

  function renderInlineWithBlocks(node,parent,listControls=null) {
    const children=node.children.filter(child=>!inlineOnly(child));
    if (!children.length) {makeText(node,parent,node.open,node.close,listControls);return;}
    let start=node.open;
    if(listControls && !source.slice(start,children[0].start).trim()) makeText(node,parent,start,start,listControls);
    for (const child of children) {
      if (source.slice(start,child.start).trim()) makeText(node,parent,start,child.start,listControls);
      block(child,parent,null);
      start=child.end;
    }
    if (source.slice(start,node.close).trim()) makeText(node,parent,start,node.close,listControls);
  }

  function properties(kind,node,target) {
    const overlay=document.createElement('dialog');
    overlay.className='component-dialog';
    if (kind==='Chart') overlay.classList.add('chart-dialog');
    const form=document.createElement('form');
    form.method='dialog';
    overlay.append(form);
    form.append(div('dialog-title',kind));
    const field=(name, element, value='')=>{
      const label=document.createElement('label');
      label.textContent=name; label.append(element); element.value=value; form.append(label);
      return element;
    };
    const original=document.createElement('template');
    if (node) original.innerHTML=htmlOf(source,node);
    let produce;
    let stopChart=()=>{};
    let scheduled=0;
    if (kind==='Image') {
      const img=original.content.querySelector('img');
      const raw=node?.tag==='img' ? node : node?.children.find(child=>child.tag==='img');
      let selected='';
      let current='';
      try {
        const asset=new URL(img?.getAttribute('src') || '',url(model.path));
        const path=decodeURIComponent(asset.pathname.slice(1));
        if(asset.origin===location.origin && /^images\/[^/]+$/.test(path)) current=path;
      } catch { /* Preserve legacy sources that cannot be previewed. */ }
      const media=div('editor-media-field');
      const name=div('muted');
      const preview=div('editor-media-preview media-picker-picture');
      const browse=button('Browse Media Library',()=>openMediaPicker({
        getMedia,initial:selected || current,trigger:browse,onSelect:path=>{
          selected=path===current?'':path;
          showSelection();
        }
      }));
      function showSelection() {
        const path=selected || current;
        name.textContent=path ? mediaName(path) : img ? 'Existing image kept' : 'No image selected';
        preview.hidden=!path;
        if(path) mediaPicture(preview,mediaSource(path,getMedia().data));
      }
      media.append(name,browse,preview);
      form.append(media);
      showSelection();
      const keys=['alt','title','width','height','loading','decoding','srcset','sizes'];
      const labels=['Alt text','Image title','Width','Height','Loading','Decoding','Responsive sources (srcset)','Responsive sizes'];
      const inputs=Object.fromEntries(keys.map((key,i)=>[key,field(labels[i],document.createElement('input'),img?.getAttribute(key) ?? '')]));
      const captionNode=node?.children.find(child=>child.tag==='figcaption');
      const originalCaption=original.content.querySelector('figcaption')?.textContent || '';
      const caption=node?.tag==='img' ? null : field('Caption',document.createElement('input'),originalCaption);
      if (img?.hasAttribute('srcset')) form.append(div('muted','When replacing the image, review the responsive sources as well.'));
      produce=()=>{
        if (!node) {
          if (!selected) throw new Error('Select an image in the Media Library first.');
          const html=figure(model.path,selected,inputs.alt.value,caption.value);
          return html.replace(/<img [^>]+>/,markup=>imageAttributes(markup,Object.fromEntries(keys.slice(1).filter(key=>inputs[key].value).map(key=>[key,validatedImageField(key,inputs[key].value)]))));
        }
        const edits={};
        if (selected) edits.src=relativeImagePath(model.path,selected);
        for (const key of keys) {
          const value=inputs[key].value;
          if (value!==(img.getAttribute(key) ?? '')) edits[key]=value || key==='alt' ? validatedImageField(key,value) : null;
        }
        const offset=node.start;
        const replacements=[{start:raw.start-offset,stop:raw.open-offset,text:imageAttributes(raw.markup,edits)}];
        if (caption && caption.value!==originalCaption) {
          if (captionNode) replacements.push({start:captionNode.open-offset,stop:captionNode.close-offset,text:escapeHTML(caption.value)});
          else replacements.push({start:node.close-offset,stop:node.close-offset,text:'<figcaption>'+escapeHTML(caption.value)+'</figcaption>'});
        }
        return patch(htmlOf(source,node),replacements);
      };
    } else if (kind==='Market Snapshot') {
      const cells=original.content.querySelectorAll('.snapshot-cell');
      const initial=cells.length ? [...cells].map(cell=>[...cell.children].map(x=>x.textContent.trim()).join(' | ')).join('\n') : 'SPX | 0 | +0%';
      const data=field('Asset | Value | Change',document.createElement('textarea'),initial);
      produce=()=>snapshot(data.value);
    } else {
      const graph=original.content.querySelector('[data-chart]');
      let config;
      if (graph) {
        try {config=JSON.parse(graph.dataset.chart);} catch { /* A malformed chart can be replaced with a new grid. */ }
      }
      let title, type, live;
      let update=()=>{};
      let initial=[['Label','Value'],['Example','0']];
      if (kind==='Chart') {
        title=field('Title',document.createElement('input'),config?.title || '');
        const select=document.createElement('select');
        for (const name of ['line','bar','area']) select.add(new Option(name,name));
        type=field('Chart type',select,config?.type || 'line');
        live=div('live-chart');
        live.setAttribute('aria-label','Live chart');
        if (Array.isArray(config?.labels) && Array.isArray(config?.series)) {
          initial=[['Label',...config.series.map(x=>x.name)],...config.labels.map((label,i)=>[label,...config.series.map(s=>s.values[i]??'')])];
        }
        update=()=>{
          cancelAnimationFrame(scheduled);
          scheduled=requestAnimationFrame(()=>{
            stopChart();
            try {stopChart=showChart(live,produce());}
            catch (error) {live.textContent=error.message;}
          });
        };
        title.addEventListener('input',update);
        type.addEventListener('change',update);
      }
      const tableElement=original.content.querySelector('table');
      if (tableElement?.rows.length) initial=[...tableElement.rows].map(tr=>[...tr.cells].map(x=>x.textContent));
      const grid=cellGrid(initial,update);
      form.append(grid.element);
      if (live) form.append(live);
      produce=()=>kind==='Chart' ? chart(grid.rows(),type.value,title.value) : tableMarkup(source,node,initial,grid.rows());
    }
    const error=div('error');
    form.append(error,button('Cancel',()=>overlay.close()),button('Apply',()=>{
      try {
        const html=produce();
        overlay.close();
        if (node && html===htmlOf(source,node)) return;
        if (node) set(patch(source,[{start:node.start,stop:node.end,text:html}]));
        else insert(html,kind,target);
      } catch (err) {error.textContent=err.message;}
    }));
    overlay.addEventListener('close',()=>{cancelAnimationFrame(scheduled);stopChart();overlay.remove();});
    host.append(overlay);overlay.showModal();
  }

  function insert(html, kind, target) {
    const r=regions(source);
    target ||= r.body || r.chapters.at(-1);
    if (kind==='Market Snapshot' && r.snapshot) {
      set(patch(source,[{start:r.snapshot.start,stop:r.snapshot.end,text:html}]));
      return;
    }
    const at=kind==='Market Snapshot' && model.category==='insights' && r.body ? r.body.start : target?.close;
    if (at===undefined) throw new Error('The editable body could not be located.');
    set(patch(source,[{start:at,stop:at,text:'\n'+html+'\n'}]));
  }
  function listBlock(node,box) {
    const view=document.createElement(node.tag);
    view.className='nested-list-edit';
    if(node.tag==='ol'){
      const start=attribute(node,'start');
      if (/^-?\d+$/.test(start || '')) view.start=Number(start);
      if (/\sreversed(?:[\s=>])/i.test(node.markup)) view.reversed=true;
    }
    const add=button('+ Add list item',()=>listChange(()=>addListItems(source,node)));
    const type=document.createElement('select');
    type.setAttribute('aria-label','Indent as');
    type.append(new Option('Indent · same type',node.tag),new Option(node.tag==='ol'?'Indent · bullets':'Indent · numbers',node.tag==='ol'?'ul':'ol'));
    const items=listItems(node);
    const canChange=item=>!protectedWithin(item) && !/\sid\s*=/i.test(item.markup);
    for (const [index,item] of items.entries()) {
      const li=document.createElement('li');
      const start=()=>item.start;
      const metadata=div('list-item');
      metadata.dataset.listItem=start();
      renderedItems.push([metadata,item]);
      const previous=items[index-1], next=items[index+1];
      const nested=isList(node.parent?.parent) && node.parent.tag==='li';
      const nest=out=>{
        if (!canChange(item) || (out ? !nested : !previous || !canChange(previous))) return false;
        const requested=type.value;
        listChange(()=>out?outdentListItem(source,item):indentListItem(source,item,previous,requested),start);
        return true;
      };
      const controls={
        add:(contents,combine)=>listChange(()=>addListItems(source,node,item,contents),start,combine),
        nest, leave:()=>add.focus()
      };
      const tools=div('list-item-controls');
      const command=(title,label,handler,enabled)=>{
        const control=button(title,handler);
        control.setAttribute('aria-label',label);
        control.title=label;
        control.disabled=!enabled;
        tools.append(control);
      };
      command('↑','Move item up',()=>listChange(()=>moveListItem(source,item,previous),start),previous&&canChange(previous)&&canChange(item));
      command('↓','Move item down',()=>listChange(()=>moveListItem(source,item,next),start),next&&canChange(next)&&canChange(item));
      command('Indent','Indent item',()=>nest(false),previous&&canChange(previous)&&canChange(item));
      command('Outdent','Outdent item',()=>nest(true),nested&&canChange(item));
      command('Remove item','Remove item',()=>listChange(()=>removeListItem(source,item),start),canChange(item));
      if(dangerous(item)) block(item,metadata,null);
      else renderInlineWithBlocks(item,metadata,controls);
      metadata.append(tools);
      li.append(metadata);
      view.append(li);
    }
    const footer=div('list-footer');
    footer.append(add,type);
    box.append(view,footer);
  }
  function block(node,parent,siblings) {
    if (dangerous(node) && !hasClass(node,'cms-chart')) {
      const placeholder=div('protected',`Protected component · ${node.tag}`);
      const apply=['script','style','iframe','object','embed'].includes(node.tag) ? null : html=>{
        set(patch(source,[{start:node.start,stop:node.end,text:html}]));
      };
      placeholder.append(button('Advanced source',()=>advancedDialog(htmlOf(source,node),apply)));
      if (hasClass(node,'embed-block')) {
        for (const child of descendants(node).filter(item=>item.tag==='svg' || item.tag==='script')) {
          block(child,placeholder,null);
        }
      }
      parent.append(placeholder);
      return;
    }
    if (node.end<=node.start || node.close<node.open) return;
    const kind=hasClass(node,'cms-chart')?'Chart':hasClass(node,'snapshot-bar')?'Market Snapshot':
      node.tag==='img' || (node.tag==='figure' && node.children.some(x=>x.tag==='img'))?'Image':
      hasClass(node,'data-table-wrap') || node.tag==='table'?'Table':'';
    const safe=!protectedWithin(node) || kind==='Chart' && node.children.every(item=>item.tag!=='script');
    const box=div('content-block');
    const toolbar=div('block-actions');
    const tableChildren=kind==='Table' ? descendants(node) : [];
    const complexTable=kind==='Table' && (tableChildren.some(item=>item.tag==='tfoot' || item.tag==='colgroup' || /\s(?:colspan|rowspan)\s*=/i.test(item.markup)) ||
      new Set(tableChildren.filter(item=>item.tag==='tr').map(row=>row.children.filter(cell=>['th','td'].includes(cell.tag)).length)).size>1);
    if (kind && safe && !complexTable) toolbar.append(button('Edit '+kind,()=>properties(kind,node)));
    if (siblings && safe && !/\sid\s*=/.test(node.markup)) {
      const move=direction=>{
        const other=siblings[siblings.indexOf(node)+direction];
        if (!other || protectedWithin(other) || /\sid\s*=/.test(other.markup)) return;
        set(patch(source,[
          {start:node.start,stop:node.end,text:htmlOf(source,other)},
          {start:other.start,stop:other.end,text:htmlOf(source,node)}
        ]));
      };
      toolbar.append(button('↑',()=>move(-1)),button('↓',()=>move(1)),button('Remove block',()=>{
        if (confirm('Remove this content block?')) set(patch(source,[{start:node.start,stop:node.end,text:''}]));
      }));
    }
    if (toolbar.childElementCount) box.append(toolbar);
    if (['callout','watch-list','stat-row','snapshot-bar','highlight-block'].some(name=>hasClass(node,name))) {
      box.classList.add('financial-block');
    }
    const media=getMedia();
    if (node.tag==='img' || kind==='Image') {
      const raw=node.tag==='img'?node:node.children.find(x=>x.tag==='img');
      const original=document.createElement('template');original.innerHTML=raw.markup;
      const img=original.content.firstElementChild;
      const view=new Image();view.alt=img.alt;view.loading='lazy';
      try {
        const asset=new URL(img.getAttribute('src') || '',url(model.path));
        const path=decodeURIComponent(asset.pathname.slice(1));
        if (asset.origin===location.origin && /^images\/[^/]+$/.test(path)) view.src=media.data[path] || asset.href;
      } catch { /* Keep malformed legacy sources in the file without loading them. */ }
      box.append(view);
    }
    if (kind==='Chart') {
      const live=div('live-chart');
      try {
        const data=JSON.parse(originalChartData(node));
        const rows=[['Label',...data.series.map(series=>series.name)],...data.labels.map((label,i)=>[label,...data.series.map(series=>series.values[i])])];
        chartViews.push(showChart(live,chart(rows,data.type,data.title)));
      } catch {live.textContent='Use Edit Chart to correct the chart data.';}
      box.append(live);
    } else if (kind==='Table' && safe) {
      const scroll=div('editable-table');
      const rendered=document.createElement('table');
      for (const row of descendants(node).filter(item=>item.tag==='tr')) {
        const tr=rendered.insertRow();
        for (const cell of row.children.filter(item=>item.tag==='th' || item.tag==='td')) {
          const td=document.createElement(cell.tag);
          for (const key of ['rowspan','colspan']) {
            const span=cell.markup.match(new RegExp(key+'=["\']?(\\d+)','i'))?.[1];
            if (span) td.setAttribute(key,span);
          }
          tr.append(td);renderInlineWithBlocks(cell,td);
        }
      }
      scroll.append(rendered);box.append(scroll);
    } else if (isList(node)) {
      listBlock(node,box);
    } else if (editable(node)) {
      renderInlineWithBlocks(node,box);
    } else if (node.children.length) {
      const nested=div('nested-blocks');
      for (const child of node.children) {
        if (child.tag==='img' && kind==='Image') continue;
        block(child,nested,null);
      }
      box.append(nested);
    } else if (!['img','br','hr'].includes(node.tag)) {
      const text=inside(source,node).trim();
      if (text && !protectedWithin(node)) makeText(node,box);
    } else if (node.tag==='hr') box.append(document.createElement('hr'));
    if (box.childElementCount) parent.append(box);
  }
  function render() {
    dispose();
    slots=[];
    renderedItems=[];
    flush=()=>{};
    host.replaceChildren();
    const r=currentRegions=regions(source);
    const formatting=div('formatting');
    for (const [label,command] of [['Bold','bold'],['Italic','italic'],['Underline','underline'],['Strike','strikeThrough'],['Undo','undo'],['Redo','redo']]) {
      const isToggle=!['undo','redo'].includes(command);
      const control=button(label,()=>{
        if (!isToggle) history(command==='undo');
        else document.execCommand(command);
        if (isToggle) control.setAttribute('aria-pressed',String(document.queryCommandState(command)));
      });
      if (isToggle) {
        control.setAttribute('aria-pressed','false');
        control.dataset.command=command;
      }
      control.addEventListener('mousedown',event=>event.preventDefault());
      formatting.append(control);
    }
    const link=button('Link',()=>{
      const value=prompt('Link URL');
      if (value && safeLink(value)) document.execCommand('createLink',false,value);
    });
    link.addEventListener('mousedown',event=>event.preventDefault());formatting.append(link);
    const keyboard=div('list-keyboard-help','In list items: Enter adds an item, Shift + Enter starts a new line, and Tab / Shift + Tab changes level. Escape moves focus to Add list item. Tab from controls moves normally.');
    keyboard.id='list-keyboard-help';
    host.append(formatting);
    if(r.nodes.some(isList)) host.append(keyboard);
    if (r.nodes.some(node=>node.tag==='script' && !/\ssrc=/.test(node.markup))) {
      const summary=div('protected','Protected document scripts · preserved on save');
      for (const node of r.nodes.filter(item=>item.tag==='script' && !/\ssrc=/.test(item.markup))) {
        summary.append(button('Inspect document script',()=>advancedDialog(htmlOf(source,node),null)));
      }
      host.append(summary);
    }
    if (r.snapshot) block(r.snapshot,host,[r.snapshot]);
    for (const section of r.body?[r.body]:r.chapters) {
      if (!r.body) host.append(div('component-caption','Chapter · '+(section.markup.match(/id="([^"]+)/)?.[1] || '')));
      for (const node of section.children) block(node,host,section.children);
      const add=div('formatting');
      const selector=document.createElement('select');
      selector.setAttribute('aria-label','Content block type');
      for (const item of componentTypes) selector.add(new Option(item,item));
      add.append(selector,button('Insert block',()=>{
        const kind=selector.value;
        if (presets[kind]) insert(presets[kind],kind,section);
        else properties(kind,null,section);
      }));
      host.append(add);
    }
    if (!r.body && !r.chapters.length) host.append(div('protected','This document has no recognized body region.'));
  }
  render();
}
