import { read, state, commit, drafts, url, gitHistory, mediaUsage, mentionsImage, withMediaLock } from './store.mjs';
import { regions, patch, escapeHTML as e, serializeArticle } from './source.mjs';
import { visualEditor } from './editor.mjs';
import { mediaAccept, stageImage } from './media.mjs';
import { updateIndexes } from './indexes.mjs';
import { previewDocument, previewSandbox } from './preview.mjs';

import { icon, confirmAction } from './ui.mjs';
import { sourceDiff } from './advanced.mjs';

import { organizationPath, highlightLimit, announcementNumber, publicationLabel, applyAnnouncement } from './organization.mjs';
import { renderNotice } from './notice.mjs';
import { productionMode, openProduction, closeProduction, production, editorSource } from './production.mjs';
import { productionConfig } from './production-config.mjs';
import { showLogin } from './login.mjs';

const main=document.querySelector('main');
const navigation=document.querySelector('#sections');
const notice=document.querySelector('#notice');
const names={research:'Research',insights:'Weekly Insights',education:'Education',announcements:'Announcements'};
const panels=['Dashboard','All Content',...Object.values(names),'Drafts','Media Library','Version History','Settings'];
const tracks=['foundations','greeks','volatility','strategies','microstructure'];
let organization;
let catalog=[], versions=[], revision=0, savedDrafts=[], baseMedia=[], deletedMedia=[], panel='Dashboard', editor, dirty=false;
const uploadData={};
const uploadTimes={};
let busy=false;
const dom=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const button=(label,handler,primary=false)=>{
  const b=dom('button',label,primary?'primary':''); b.type='button';
  if (/^(Delete|Discard)/.test(label)) b.classList.add('danger');
  if (['Edit','Preview','Create article'].includes(label)) b.prepend(icon(label));
  b.addEventListener('click',()=>run(handler)); return b;
};
async function run(handler) {
  if (busy) return;
  try {
    busy=true; notice.textContent=''; delete notice.dataset.kind; await handler();
  } catch (error) {notice.dataset.kind='error';notice.textContent=error.message;} finally {busy=false;}
}
const status=text=>{notice.textContent=text;};
function publicationResult(result,path) {
  if(!productionMode) {status('Published to the local simulation.');return;}
  delete notice.dataset.kind;
  const details=dom('div','','publication-result');
  details.append(dom('strong','Commit successful · Deployment pending'),
    link(result.hash.slice(0,12),result.link),dom('span',result.count+' files'));
  if(path) details.append(link('Article URL',url(path)));
  notice.replaceChildren(details);
}
async function sendCommit(plan) {
  const result=await commit(plan);
  if(productionMode) publicationResult(result);
  return result;
}
const mediaPaths=()=>[...new Set([...baseMedia,...Object.keys(uploadData),...Object.keys(editor?.media || {}),...versions.flatMap(v=>v.media || [])])].filter(path=>!deletedMedia.includes(path));
const mediaData=()=>({...editor?.media,...uploadData});
async function uploadImage(file) {
  const {path,data}=await stageImage(file,mediaPaths());
  uploadData[path]=data;
  uploadTimes[path]=Date.now();
  return path;
}
function editorMedia() {
  const added={};
  for(const version of versions) {
    const timestamp=Date.parse(version.date);
    if(!Number.isFinite(timestamp)) continue;
    for(const path of version.media || []) added[path]??=timestamp;
  }
  return {paths:mediaPaths(),data:mediaData(),added:{...added,...uploadTimes},upload:uploadImage};
}

async function refresh() {
  // A concurrent commit between requests must not associate an old catalog with a new revision.
  const first=await state();
  const [entries,config]=await Promise.all([read('content/catalog.json',true),read(organizationPath,true)]);
  const latest=await state();
  if (first.revision!==latest.revision) throw new Error('Local repository changed. Reload and retry.');
  organization=config;catalog=entries; revision=latest.revision; versions=latest.history; deletedMedia=latest.deletedMedia || [];
  if(productionMode) baseMedia=await read('content/media.json',true);
  savedDrafts=await drafts();
}
const menu=document.querySelector('#admin-menu');
const sidebar=document.querySelector('#sidebar');
const compact=matchMedia('(max-width: 760px)');
function adminMenu(open) {
  menu.setAttribute('aria-expanded',String(open));
  menu.textContent=open?'Close':'Menu';
  sidebar.classList.toggle('admin-menu-open',open);
  sidebar.inert=compact.matches && !open;
}
menu.addEventListener('click',()=>adminMenu(menu.getAttribute('aria-expanded')==='false'));
compact.addEventListener('change',()=>adminMenu(false));
document.addEventListener('keydown',event=>{
  if(event.key==='Escape' && menu.getAttribute('aria-expanded')==='true' && !document.querySelector('dialog[open]')) {
    adminMenu(false);menu.focus();
  }
});
adminMenu(false);
const visit=async name=>{
  if (dirty && !await confirmAction('Leave the editor without saving these changes?','Leave editor',true)) return;
  editor?.disposeEditor?.();
  editor=null;dirty=false;panel=name;
  adminMenu(false);render();
  main.querySelector('h1')?.focus({preventScroll:true});
  window.scrollTo(0,0);
};
for (const name of panels) {
  const entry=button(name,()=>visit(name));
  entry.prepend(icon(name));
  navigation.append(entry);
}
window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
const actionGroup=(...children)=>{const box=dom('div','','actions');box.append(...children);return box;};
const link=(title,href)=>Object.assign(dom('a',title),{href});
function heading(title,description) {
  const head=dom('header','','page-heading');
  const label=dom('h1',title); label.tabIndex=-1; head.append(label);
  main.replaceChildren(head);
  if (description) head.append(dom('p',description,'muted'));
}
function select(options,label) {
  const s=dom('select');s.setAttribute('aria-label',label);
  for(const [value,title] of options) s.add(new Option(title,value));
  return s;
}
function record(title,description,...actions) {
  const wrapper=dom('div','','record'); const text=dom('div');
  text.append(dom('strong',title),dom('div',description,'muted'));
  wrapper.append(text,actionGroup(...actions));return wrapper;
}
const details=row=>[names[row.category],row.date,row.status,row.path].filter(Boolean).join(' · ');
function render() {
  for (const item of navigation.children) {
    if (item.textContent===panel) item.setAttribute('aria-current','page');
    else item.removeAttribute('aria-current');
  }
  if (panel==='Dashboard') {
    heading('Administration Portal','Manage research and publications in the local workspace.');
    const metrics=dom('div','','metrics');
    function metric(label,value,destination) {
      const card=button('',()=>visit(destination));
      card.className='metric';
      card.append(icon(destination),dom('strong',String(value),'metric-value'),dom('span',label,'metric-label'),dom('span','↗','metric-arrow'));
      card.lastChild.setAttribute('aria-hidden','true');
      return card;
    }
    metrics.append(metric('Published documents',catalog.filter(x=>x.status==='published').length,'All Content'),
      metric('Saved drafts',savedDrafts.length,'Drafts'),metric('Local revisions',revision,'Version History'));
    const collections=dom('section','','dashboard-section');
    const lanes=dom('div','','collection-grid');
    for (const [category,name] of Object.entries(names)) {
      const card=button(name,()=>visit(name));
      card.prepend(icon(name));
      card.append(dom('span',String(catalog.filter(row=>row.category===category).length),'collection-count'));
      lanes.append(card);
    }
    collections.append(dom('h2','Content collections'),lanes);
    const quick=dom('section','','dashboard-section');
    quick.append(dom('h2','Quick Actions'),actionGroup(button('Create article',()=>showCreate(),true),button('Open Media Library',()=>visit('Media Library'))));
    const recent=dom('section','','dashboard-section');
    recent.append(dom('h2','Recent activity'));
    for (const version of versions.slice(-4).reverse()) recent.append(record(version.row?.title || version.path,`${version.action} · ${version.date}`));
    if (!versions.length) recent.append(dom('p','No local revisions yet.','muted empty-state'));
    main.append(metrics,collections,quick,recent);
  } else if (panel==='Drafts') {
    heading('Drafts','Saved in this browser. Drafts do not update the public site.');
    if (!savedDrafts.length) main.append(dom('p','No local drafts.','muted'));
    for(const draft of savedDrafts) main.append(record(draft.row.title,draft.path,
      button('Open draft',()=>open(draft.row,draft)),
      ...(draft.base!==revision?[button('Rebase draft',()=>rebaseDraft(draft))]:[]),
      button('Discard',async()=>{if(await confirmAction('Permanently discard this local draft?','Discard draft',true)){await drafts('delete',draft.path);await refresh();render();}})));
  } else if (panel==='Media Library') showMedia();
  else if (panel==='Version History') showHistory();
  else if (panel==='Settings') {
    heading('Settings','This build is configured for local simulation. There are no GitHub credentials or deployment settings.');
    main.append(dom('p','Simulated publications and their history are held by the local server until it stops. Drafts are stored in this browser.'), link('Open the local public website',url('')));
  } else showList();
}

async function saveOrganization(config, category, rows=catalog) {
  const files=await updateIndexes(rows,read,[category],config,{includeHome:false});
  if(rows!==catalog) files['content/catalog.json']=JSON.stringify(rows,null,2)+'\n';
  files[organizationPath]=JSON.stringify(config,null,2)+'\n';
  await sendCommit({revision,files,entry:{path:organizationPath,action:'organization',date:new Date().toISOString()}});
  await refresh();
  render();
  if(!productionMode) status('Content organization updated locally.');
}
function highlightAction(row,save) {
  const active=organization.highlights.includes(row.path);
  const control=button(active?'Remove Highlight':'Highlight',()=>save(row,active));
  control.disabled=!active && organization.highlights.length>=highlightLimit;
  return control;
}
async function changeHighlight(row,active) {
  const config=structuredClone(organization);
  config.highlights=active ? config.highlights.filter(path=>path!==row.path) : [...config.highlights,row.path];
  await saveOrganization(config,'research');
}
function highlightManager() {
  const section=dom('section','','article-properties organization-panel');
  const count=organization.highlights.length;
  section.append(dom('h2','Highlighted Research'),dom('p',`${count}/3 used · ${3-count} available`,'muted'));
  if(count===3) section.append(dom('p','Highlight limit reached. Remove an existing highlight to add another.','muted'));
  organization.highlights.forEach((path,i)=>{
    const row=catalog.find(item=>item.path===path);
    const move=direction=>async()=>{
      const config=structuredClone(organization);
      const next=i+direction;
      [config.highlights[i],config.highlights[next]]=[config.highlights[next],config.highlights[i]];
      await saveOrganization(config,'research');
    };
    const up=button('Move up',move(-1)), down=button('Move down',move(1));
    up.disabled=i===0;down.disabled=i===count-1;
    section.append(record(row.title,`Position ${i+1}`,up,down,highlightAction(row,changeHighlight)));
  });
  return section;
}
const groupOptions=()=>[['','Ungrouped'],...[...organization.groups].sort((a,b)=>b.month.localeCompare(a.month)).map(group=>[group.id,group.name])];

function groupDialog(group, apply) {
  const dialog=dom('dialog','','component-dialog');
  const form=dom('form');
  const month=Object.assign(dom('input'),{type:'month',required:true,value:group?.month||''});
  const name=Object.assign(dom('input'),{required:true,value:group?.name||''});
  const monthLabel=dom('label','Group month');
  const nameLabel=dom('label','Display name');
  monthLabel.append(month);nameLabel.append(name);
  const error=dom('p','','error');error.setAttribute('role','alert');
  const save=dom('button','Save group','primary');
  save.type='submit';
  form.append(dom('h2',group?'Edit month group':'Create month group'),monthLabel,nameLabel,error,actionGroup(button('Cancel',()=>dialog.close()),save));
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month.value) || !name.value.trim() ||
      organization.groups.some(item=>item.id!==group?.id && item.month===month.value)) {
      error.textContent='Enter a name and a unique group month.';return;
    }
    try {
      save.disabled=true;
      const config=structuredClone(organization);
      const next={id:group?.id || crypto.randomUUID(),month:month.value,name:name.value.trim()};
      config.groups=[...config.groups.filter(item=>item.id!==next.id),next];
      await apply(config,next);
      dialog.close();
    } catch (err) {error.textContent=err.message;} finally {save.disabled=false;}
  });
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.append(form);document.body.append(dialog);dialog.showModal();
}
function assignInsights(paths,groupId) {
  return saveOrganization(organization,'insights',catalog.map(row=>paths.has(row.path)?{...row,groupId}:row));
}
function groupManager() {
  const section=dom('section','','article-properties organization-panel');
  section.append(dom('h2','Group Management'),button('Create group',()=>groupDialog(null,config=>saveOrganization(config,'insights'))));
  const all=catalog.filter(row=>row.category==='insights');
  const picker=select(all.map(row=>[row.path,row.indexTitle||row.title]),'Select Insights for bulk assignment');
  picker.multiple=true;
  picker.selectedIndex=-1;
  picker.size=4;
  const target=select(groupOptions(),'Bulk destination');
  const batch=dom('details');
  batch.append(dom('summary','Bulk assign Insights'),picker,actionGroup(target,button('Apply bulk assignment',async()=>{
    const chosen=new Set([...picker.selectedOptions].map(option=>option.value));
    if(!chosen.size) throw new Error('Select at least one Insight.');
    await assignInsights(chosen,target.value);
  })));
  section.append(batch);
  const options=[...groupOptions().slice(1),['','Ungrouped']];
  for(const [id,name] of options) {
    const group=organization.groups.find(item=>item.id===id);
    const rows=catalog.filter(item=>item.category==='insights' && (item.groupId||'')===id);
    const details=dom('details');
    details.append(dom('summary',`${name} · ${rows.length}`));
    if(group) {
      const remove=button('Delete empty group',async()=>{
        if(!await confirmAction('Remove this empty month group?','Delete group',true)) return;
        const config=structuredClone(organization);
        config.groups=config.groups.filter(item=>item.id!==id);
        await saveOrganization(config,'insights');
      });
      remove.disabled=rows.length>0;
      details.append(actionGroup(button('Edit group',()=>groupDialog(group,config=>saveOrganization(config,'insights'))),remove));
    }
    for(const row of rows) {
      const assignment=select(groupOptions(),'Assign group for '+row.title);
      assignment.value=id;
      details.append(record(row.title,row.date,assignment,button('Move',async()=>{
        if(assignment.value===id) return;
        await assignInsights(new Set([row.path]),assignment.value);
      })));
    }
    section.append(details);
  }
  return section;
}

function showList() {
  heading(panel);
  const fixed=Object.keys(names).find(key=>names[key]===panel);
  const query=Object.assign(dom('input'),{type:'search',placeholder:'Search title, tags or path'});
  query.setAttribute('aria-label','Search content');
  const category=select([['','All categories'],...Object.entries(names)],'Category');
  category.value=fixed || '';category.hidden=Boolean(fixed);
  const filter=select([['','All statuses'],['published','Published'],['unpublished','Unpublished']],'Status');
  const sort=select([['desc','Newest dated first'],['asc','Oldest dated first'],['title','Title A–Z'],['order','Index order']],'Sort');
  const list=dom('div');
  function update() {
    const q=query.value.trim().toLowerCase();
    const dateKey=row=>row.publishedAt || row.publicationDate || row.date || '';
    const compare=(a,b)=>sort.value==='title'?a.title.localeCompare(b.title):sort.value==='order'?a.order-b.order:
      (!dateKey(a)-!dateKey(b)) || (sort.value==='asc'?1:-1)*dateKey(a).localeCompare(dateKey(b)) || a.order-b.order;
    const result=catalog.filter(x=>(!category.value||x.category===category.value)&&(!filter.value||x.status===filter.value)&&
      [x.title,x.indexTitle,x.path,...x.tags].some(text=>String(text).toLowerCase().includes(q))).sort(compare);
    list.replaceChildren(dom('p',result.length ? result.length+' items' : 'No content matches these filters.','muted result-count'));
    for(const row of result) {
      const item=record(row.indexTitle || row.title,details(row),
      button('Edit',()=>open(row)),button('Preview',async()=>{await open(row);showPreview();}),
      button('Versions',()=>showHistory(row.path)),
      ...(fixed==='research' && row.status==='published'?[highlightAction(row,changeHighlight)]:[]),
      ...(fixed==='announcements' && row.status==='published'?[button(row.pinned?'Unpin':'Pin',async()=>{
        await transact({...row,pinned:!row.pinned},await read(row.path),'pin-changed',revision);
        render();
      })]:[]),
      ...(row.status==='published'?[button('Unpublish',()=>remove(row,'unpublished'))]:[]),
      button('Delete',()=>remove(row,'deleted')));
      item.classList.add('content-record');
      item.firstChild.lastChild.textContent=[names[row.category],row.date,row.path].filter(Boolean).join(' · ');
      item.firstChild.append(dom('span',row.status,'status-pill'));
      if(row.category==='announcements'){
        item.firstChild.append(dom('div',`No. ${announcementNumber(row)} · ${publicationLabel(row)}${row.pinned?' · Pinned':''}`,'muted'));
        if(row.updatedAt) item.firstChild.append(dom('div','Updated '+publicationLabel({publishedAt:row.updatedAt}),'muted'));
      }
      for (const tag of row.tags) item.firstChild.append(dom('span',tag,'tag-pill'));
      list.append(item);
    }
  }
  query.addEventListener('input',update);
  for(const node of [category,filter,sort]) node.addEventListener('change',update);
  if(fixed==='research') main.append(highlightManager());
  if(fixed==='insights') main.append(groupManager());
  main.append(actionGroup(query,category,filter,sort,button('Create',()=>showCreate(fixed),true)),list);
  update();
}

function showCreate(category='research') {
  heading('Create content');
  const type=select(Object.entries(names),'Category');type.value=category;
  const title=Object.assign(dom('input'),{placeholder:'Article title'});
  title.setAttribute('aria-label','Article title');
  const slug=Object.assign(dom('input'),{placeholder:'URL slug (optional)'});
  slug.setAttribute('aria-label','URL slug');
  main.append(actionGroup(type,title,slug,button('Open editor',async()=>{
    const name=title.value.trim();
    if(!name) throw new Error('Enter a title.');
    const id=(slug.value || name).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,'');
    if(!id || id==='index') throw new Error('Enter a unique URL slug.');
    const folder={education:'lessons'}[type.value] || type.value;
    const path=folder+'/'+id+'.html';
    if(Object.hasOwn(organization.announcementNumbers,path) || catalog.some(x=>x.path===path) || savedDrafts.some(x=>x.path===path)) throw new Error('This path is already in use.');
    const row={path,category:type.value,title:name,indexTitle:name,summary:'',date:'',tags:[],status:'draft',
      order:Math.max(0,...catalog.filter(x=>x.category===type.value).map(x=>x.order))+1};
    if (row.category==='education') Object.assign(row,{track:'track-foundations',code:'',duration:''});
    const template='admin/template-'+(row.category==='insights'?'insight':row.category)+'.html.txt';
    const html=await newArticle(row,template);
    await open(row,{row,html,base:revision,media:{}});
    markDirty();
  },true)));
}

async function newArticle(row,template) {
  const source=await read(template);
  const r=regions(source);
  const body=r.body;
  const edits=[
    {start:r.title.open,stop:r.title.close,text:e(row.title)},
    {start:body.open,stop:body.close,text:'\n<p>Write here…</p>\n'}
  ];
  for(const part of [r.summary,r.date,r.tags]) if(part) edits.push({start:part.open,stop:part.close,text:''});
  if(r.snapshot) edits.push({start:r.snapshot.start,stop:r.snapshot.end,text:''});
  const title=r.nodes.find(n=>n.tag==='title');
  if (title) edits.push({start:title.open,stop:title.close,text:e(row.title)+' — Delta S Research'});
  for(const node of r.nodes.filter(n=>/\b(?:article|insight)-end-note\b/.test(n.markup))) edits.push({start:node.open,stop:node.close,text:''});
  return patch(source,edits);
}

async function rebaseDraft(draft) {
  await refresh();
  const current=catalog.find(row=>row.path===draft.path);
  const currentHTML=current?.status==='published' ? await read(draft.path) : versions.findLast(v=>v.path===draft.path)?.html;
  const missingAtBase=draft.original?.status==='draft';
  if ((!missingAtBase && draft.baseHtml!==currentHTML) || (missingAtBase && current) ||
      (!missingAtBase && JSON.stringify(current)!==JSON.stringify(draft.original))) {
    throw new Error('This article changed. The original draft is still available. Compare the current article and carry over the edits you need.');
  }
  await drafts('put',{...draft,base:revision});
  await refresh();render();status('Draft rebased onto the current local revision.');
}
async function unpublishedSource(path) {
  if(productionMode) return (await read(editorSource(path),true)).html;
  return versions.findLast(version=>version.path===path)?.html;
}
async function open(row,draft) {
  await refresh();
  const html=draft?.html ?? (row.status==='unpublished' ? await unpublishedSource(row.path) : await read(row.path));
  if(typeof html!=='string') throw new Error('This article version has no editable HTML.');
  editor={row:{...row},original:{...(draft?.original || row)},path:row.path,category:row.category,html,base:draft?.base ?? revision,baseHtml:draft?.baseHtml ?? html,media:draft?.media || {}};
  dirty=false;showEditor();
}
function markDirty(){dirty=true;const label=document.querySelector('#editor-state');if(label) label.textContent='Unsaved changes';}
function showEditor() {
  heading(editor.row.title,editor.path+' · '+names[editor.category]);
  const model=editor;
  const fields=dom('div','','fields');
  const add=(label,element,key,toValue=x=>x,fromValue=x=>x)=>{
    const wrap=dom('label',label);wrap.append(element);fields.append(wrap);
    if(element.type==='checkbox') element.checked=Boolean(model.row[key]);
    else element.value=toValue(model.row[key] ?? '');
    element.addEventListener('input',()=>{
      model.row[key]=element.type==='checkbox'?element.checked:fromValue(element.value);
      markDirty();
    });
    return element;
  };
  add('Article title',dom('input'),'title');
  add('Index display title',dom('input'),'indexTitle');
  if (model.category!=='announcements') add('Publication date or week (YYYY-MM or YYYY-MM-DD)',dom('input'),'date');
  add('Tags (comma separated)',dom('input'),'tags',x=>x.join(', '),x=>[...new Set(x.split(',').map(s=>s.trim()).filter(Boolean))]);
  add('Summary',dom('textarea'),'summary');
  if (regions(model.html).note) add('Footer note',dom('textarea'),'note');
  if (model.category==='announcements') {
    fields.append(dom('p',model.row.number?`No. ${announcementNumber(model.row)} · ${publicationLabel(model.row)}`:'Number and publication time are assigned on first publication.','muted'));
    fields.append(dom('p',model.row.updatedAt?'Updated '+publicationLabel({publishedAt:model.row.updatedAt}):'','muted'));
    add('Historical publication date (date only)',Object.assign(dom('input'),{type:'date'}),'historicalDate');
    add('Historical publication time (HKT)',Object.assign(dom('input'),{type:'datetime-local'}),'historicalTime');
    add('Pin announcement',Object.assign(dom('input'),{type:'checkbox'}),'pinned');
  }
  if (model.category==='insights') {
    const assignment=add('Assigned Group',select(groupOptions(),'Assigned Group'),'groupId');
    fields.append(actionGroup(button('Create group',()=>groupDialog(null,async(config,group)=>{
      const files=await updateIndexes(catalog,read,['insights'],config,{includeHome:false});
      files[organizationPath]=JSON.stringify(config,null,2)+'\n';
      // A group creation advances the draft only if it starts at the current revision.
      await sendCommit({revision:model.base,files,entry:{path:organizationPath,action:'organization',date:new Date().toISOString()}});
      await refresh();
      model.base=revision;
      assignment.add(new Option(group.name,group.id));
      assignment.value=group.id;
      model.row.groupId=group.id;
      markDirty();
    }))));
  }
  if (model.category==='education'&&!model.row.special) {
    add('Track',select(tracks.map(x=>['track-'+x,x]),'Track'),'track');
    add('Course code',dom('input'),'code');add('Reading time',dom('input'),'duration');
    add('Course order',Object.assign(dom('input'),{type:'number'}),'order',x=>x,x=>Number(x));
  }
  const view=dom('div');
  const host=dom('div','','editor');
  const visual=button('Visual editor',()=>{view.replaceChildren(host);selectView(visual);});
  const preview=button('Preview',()=>showPreview());
  preview.id='article-preview-toggle';
  const source=button('Source view',()=>{
      const code=dom('textarea','','source');code.readOnly=true;code.value=materialize();code.setAttribute('aria-label','Original HTML and current edits');view.replaceChildren(code);selectView(source);
  });
  function selectView(active) {
    for (const button of [visual,preview,source]) button.setAttribute('aria-pressed',String(button===active));
  }
  selectView(visual);
  const actions=actionGroup(visual,preview,source,
    button('Save draft',saveDraft),button('Publish locally',publish,true));
  if(model.category==='research' && model.row.status==='published') actions.append(highlightAction(model.row,async(row,active)=>{
    const config=structuredClone(organization);
    config.highlights=active?config.highlights.filter(path=>path!==row.path):[...config.highlights,row.path];
    const files=await updateIndexes(catalog,read,['research'],config,{includeHome:false});
    files[organizationPath]=JSON.stringify(config,null,2)+'\n';
    await sendCommit({revision:model.base,files,entry:{path:organizationPath,action:'organization',date:new Date().toISOString()}});
    await refresh();model.base=revision;
    model.flush?.(); model.disposeEditor?.();showEditor();if(!productionMode) status('Research highlights updated locally.');
  }));
  actions.classList.add('editor-actions');
  const draftState=dom('span',model.row.status==='draft'?'Draft':'Local version','editor-state');
  draftState.id='editor-state';
  draftState.setAttribute('role','status');
  actions.append(draftState);
  fields.classList.add('article-properties');
  main.append(fields,actions,view);view.id='editor-view';view.append(host);
  visualEditor(host,model,markDirty,editorMedia);
}
const materialize=()=>{editor.flush?.();return serializeArticle(editor);};
function showPreview() {
  const view=document.querySelector('#editor-view');
  if(!view) return;
  const frame=dom('iframe');
  frame.title='Isolated article preview';
  frame.setAttribute('sandbox',previewSandbox);
  let html=materialize();
  if(editor.category==='announcements'){
    const row={...editor.row};
    if(row.historicalTime || row.historicalDate) {
      const pending=applyAnnouncement({...row,status:'published'},row,structuredClone(organization),'published');
      Object.assign(row,{publishedAt:pending.publishedAt,publicationDate:pending.publicationDate});
    }
    html=renderNotice(html,row);
  }
  frame.srcdoc=previewDocument(html,editor.path,mediaData());
  const box=dom('div','','preview-area');
  const desktop=button('Desktop',()=>setSize(false));
  const phone=button('Phone',()=>setSize(true));
  function setSize(isPhone) {
    frame.classList.toggle('phone',isPhone);
    desktop.setAttribute('aria-pressed',String(!isPhone));
    phone.setAttribute('aria-pressed',String(isPhone));
  }
  setSize(false);
  document.querySelectorAll('.editor-actions button[aria-pressed]').forEach(button=>
    button.setAttribute('aria-pressed',String(button.id==='article-preview-toggle')));
  box.append(actionGroup(desktop,phone),
    dom('div','Custom scripts and external embeds are blocked in preview.','muted'),frame);
  view.replaceChildren(box);
}
async function saveDraft() {
  editor.flush?.();
  const {path,row,html,base}=editor;
  await withMediaLock(async()=>{
    const media=mediaData();
    const current=productionMode?{deletedMedia:[]}:await state();
    if (current.deletedMedia.some(asset=>!Object.hasOwn(media,asset) && mentionsImage(html,asset))) {
      throw new Error('This draft references a deleted local image. Replace it before saving.');
    }
    await drafts('put',{path,row,html,base,original:editor.original,baseHtml:editor.baseHtml,media});
  });
  savedDrafts=await drafts();dirty=false;
  const label=document.querySelector('#editor-state');if(label) label.textContent='Draft saved locally';
  status('Draft saved in this browser.');
}
async function publish() {
  const row={...editor.row,status:'published'};
  if(!row.title.trim() || (row.date && !/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/.test(row.date))) throw new Error('A title and valid date format are required.');
  const html=materialize();
  const assets=Object.fromEntries(Object.entries(mediaData()).filter(([path])=>mentionsImage(html,path)));
  const result=await transact(row,html,'published',editor.base,assets);
  await drafts('delete',row.path);savedDrafts=await drafts();
  editor.disposeEditor?.();
  dirty=false;editor=null;panel='All Content';render();publicationResult(result,row.path);
}
async function transact(row,html,action,base,media={}) {
  const latest=await state();
  if (base!==latest.revision) throw new Error('Conflict: local content changed. Save your draft and reopen the current article before retrying.');
  const old=catalog.find(x=>x.path===row.path);
  const config=structuredClone(organization);
  row=applyAnnouncement(row,old,config,action);
  if(row.category==='announcements' && row.status==='published') html=renderNotice(html,row);
  if(row.status!=='published' || row.category!=='research') config.highlights=config.highlights.filter(path=>path!==row.path);
  if(row.groupId && !config.groups.some(group=>group.id===row.groupId)) row={...row,groupId:''};
  const catalogNext=catalog.filter(x=>x.path!==row.path);
  if(row.status!=='deleted') catalogNext.push(row);
  const files=await updateIndexes(catalogNext,read,[row.category,...(old?[old.category]:[])],config);
  files[organizationPath]=JSON.stringify(config,null,2)+'\n';
  files['content/catalog.json']=JSON.stringify(catalogNext,null,2)+'\n';
  files[row.path]=action==='deleted'?null:row.status==='unpublished'?withdrawn(row):html;
  for(const [path,data] of Object.entries(media)) files[path]={base64:data.split(',')[1]};
  if(productionMode) {
    if(row.status==='published') files[editorSource(row.path)]=JSON.stringify({row,html},null,2)+'\n';
    else if(row.status==='deleted') {
      // Git's delete-tree operation rejects a nonexistent path, as on pre-CMS articles.
      const existing=await read(editorSource(row.path),true).catch(error=>{
        if(error.status===404) return null;
        throw error;
      });
      if(existing) files[editorSource(row.path)]=null;
    } else if(row.status==='unpublished') files[editorSource(row.path)]=JSON.stringify({row,html},null,2)+'\n';
    if(Object.keys(media).length) files['content/media.json']=JSON.stringify([...new Set([...baseMedia,...Object.keys(media)])].sort(),null,2)+'\n';
  }
  const original=old?.status==='published' ? await read(row.path) : versions.findLast(v=>v.path===row.path)?.html;
  const result=await sendCommit({revision:base, files, entry:{path:row.path,row,html,previous:original!=null?{row:old,html:original}:null,action,media:Object.keys(media),date:new Date().toISOString()}});
  if(productionMode) {
    try {await refresh();} catch {status('Commit successful. Reload to refresh the repository view. Deployment pending.');}
  } else await refresh();
  return result;
}
const withdrawn=row=>`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Content withdrawn · Delta S Research</title><main><h1>Content withdrawn</h1><p>This article is no longer published.</p><a href="/">Delta S Research</a></main></html>`;
async function remove(row,action) {
  const title=action==='deleted'?'Delete':'Unpublish';
  if(!await confirmAction(`${title} “${row.title}”${productionMode?' on the publishing branch':' in the local simulation'}?`,title,action==='deleted')) return;
  const consequence=action==='deleted'?(productionMode?'After deployment the URL will return 404. Older public Git history may remain accessible.':'The local public URL will return 404.'):'The URL will display a withdrawal message.';
  if(!await confirmAction(consequence,'Confirm '+title.toLowerCase(),action==='deleted')) return;
  const html=row.status==='unpublished'?await unpublishedSource(row.path):await read(row.path);
  await transact({...row,status:action},html,action,revision);
  render();if(!productionMode) status(title+' completed in the local simulation.');
}
async function showHistory(path) {
  heading('Version History',path || (productionMode?'Select an article to view GitHub revisions.':'Only local simulated revisions are shown.'));
  const list=path?versions.filter(x=>x.path===path):versions;
  if(!list.length && !productionMode) main.append(dom('p','No local simulated changes to this content.','muted'));
  for (const version of [...list].reverse()) {
    if (productionMode) {
      main.append(record(version.path,`${version.action} · ${version.date}`,
        ...(!path && /\.html$/.test(version.path)?[button('View article history',()=>showHistory(version.path))]:[])));
      continue;
    }
    if (version.action==='organization') {
      main.append(record('Content organization',`Revision ${version.revision} · ${version.date}`));
      continue;
    }
    if (version.action==='media-deleted') {
      main.append(record(version.path,`Revision ${version.revision} · image removed locally`));
      continue;
    }
    function restore(row,html) {
      return async()=>{
        if(!await confirmAction('Restore this version as a new local publication?','Restore version'))return;
        await transact({...row,status:'published'},html,'restored',revision);
        await showHistory(path);status('Version restored in the local simulation.');
      };
    }
    main.append(record(version.row.title,`Revision ${version.revision} · ${version.action} · ${version.date}`,
      ...(version.html?[button('Preview version',async()=>{await open(version.row,{row:version.row,html:version.html,base:revision});showPreview();}),
        button('Restore version',restore(version.row,version.html))]:[]),
      ...(version.previous?.row?[button('View changes',()=>showVersionDiff(version)),button('Restore before change',restore(version.previous.row,version.previous.html))]:[])));
  }
  const chooser=select([['','Select an article'],...catalog.map(row=>[row.path,row.title])],'Article history');
  if (!path) {
    chooser.addEventListener('change',()=>run(()=>showHistory(chooser.value)));
    main.append(chooser);
    return;
  }
  const row=catalog.find(entry=>entry.path===path);
  if (!row && !productionMode) return;
  const original=await gitHistory(path);
  if (!original.length) return;
  const historyRow=(item,meta)=>meta || row || {path,title:item.label,indexTitle:item.label,category:{research:'research',insights:'insights',lessons:'education',announcements:'announcements'}[path.split('/')[0]] || 'education',tags:[],order:0,date:'',summary:''};
  main.append(dom('h2','Local Git baseline history'));
  for(const version of original) {
    main.append(record(version.label,version.sha.slice(0,8)+' · '+version.date,
      button('Preview original',async()=>{
        await open(historyRow(version),{html:await gitHistory(path,version.sha),base:revision});
        showPreview();
      }),
      button('Restore original',async()=>{
        let html=await gitHistory(path,version.sha);
        let originalRow=historyRow(version);
        if(productionMode) {
          const historical=await production().read(editorSource(path),true,version.sha).catch(error=>{
            if(error.status===404) return null;
            throw error;
          });
          if(historical?.html) html=historical.html;
          const atVersion=await production().read('content/catalog.json',true,version.sha).catch(error=>{
            if(error.status===404) return [];
            throw error;
          });
          originalRow=historyRow(version,historical?.row || atVersion.find(row=>row.path===path));
          if(!regions(html).body && !regions(html).chapters.length) throw Error('This revision has no restorable article body. Choose an earlier article revision.');
        }
        if(!await confirmAction(productionMode?'Restore this revision as a new GitHub commit?':'Restore this original HTML as a new local revision?','Restore original'))return;
        const r=regions(html);
        const text=node=>node ? new DOMParser().parseFromString(html.slice(node.open,node.close),'text/html').body.textContent.trim() : '';
        const date=text(r.date).match(/\d{4}[.-]\d{2}(?:[.-]\d{2})?/)?.[0].replaceAll('.','-') || originalRow.date;
        const title=text(r.title) || originalRow.title;
        const restoredTags=r.tags ? r.tags.children.map(text).filter(Boolean) : originalRow.tags;
        await transact({...originalRow,title,indexTitle:originalRow.indexTitle===originalRow.title?title:originalRow.indexTitle,summary:text(r.summary),date,tags:restoredTags,status:'published'},html,'restored',revision);
        await showHistory(path);if(!productionMode) status('Original restored in the local simulation.');
      })));
  }
}
function showVersionDiff(version) {
  const dialog=dom('dialog','','component-dialog advanced-dialog');
  const close=dom('button','Close');
  close.type='button';
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.append(dom('h2','Revision changes'),dom('pre',sourceDiff(version.previous.html,version.html || '')),close);
  document.body.append(dialog);
  dialog.showModal();
}

async function imageReferences(path) {
  const usage=await mediaUsage(path);
  const draftsHere=await drafts();
  return {...usage, references:[...usage.references,
    ...draftsHere.filter(item=>mentionsImage(item.html,path)).map(item=>({path:item.path,kind:'draft',title:item.row.title}))]};
}

function showMedia() {
  heading('Media Library','Uploads remain local until included in an article publication.');
  const uploads=Object.assign(dom('input'),{type:'file',multiple:true,accept:mediaAccept});
  uploads.setAttribute('aria-label','Select images to stage');
  uploads.addEventListener('change',()=>run(async()=>{
    for(const file of uploads.files) await uploadImage(file);
    showMedia();status('Images staged for use in the editor.');
  }));
  const search=Object.assign(dom('input'),{type:'search',placeholder:'Filter images'});
  search.setAttribute('aria-label','Filter media');
  const list=dom('div','','media-grid');
  const sourceFilter=select([['','All images'],['staged','Staged'],['library','Local library']],'Image source');
  function fill() {
    list.replaceChildren();
    for(const path of mediaPaths().filter(x=>x.toLowerCase().includes(search.value.toLowerCase()) && (!sourceFilter.value || (uploadData[x]?'staged':'library')===sourceFilter.value))) {
      const img=Object.assign(new Image(),{className:'thumb',loading:'lazy',alt:'',src:uploadData[path] || url(path)});
      const use=dom('div','','media-usage');
      use.setAttribute('aria-live','polite');
      const entry=record(path,uploadData[path]?'Staged in this tab':'Local library image',img,
        button('View references',async()=>{
          const result=await imageReferences(path);
          use.replaceChildren();
          if (!result.references.length) use.append(dom('p','No references found in local content.','muted'));
          else {
            const items=dom('ul');
            for (const ref of result.references) {
              const title=ref.title || catalog.find(row=>row.path===ref.path)?.title || ref.path;
              items.append(dom('li',`${title} · ${ref.kind} · ${ref.path}`));
            }
            use.append(items);
          }
        }),
        button('Delete image',()=>withMediaLock(async()=>{
          const result=await imageReferences(path);
          if (result.historyUnverified && result.available && !uploadData[path]) throw Error('Git history is not fully verified. The published image is protected from deletion.');
          if (result.references.length) throw new Error('This image is referenced. Select View references to see its locations.');
          if (!await confirmAction(`Remove “${path}” from the local media library?`,'Delete image',true)) return;
          if (result.available) {
            await sendCommit({revision,files:{[path]:null},entry:{path,action:'media-deleted',date:new Date().toISOString()}});
          }
          delete uploadData[path];
          delete uploadTimes[path];
          await refresh();
          fill();
          status('Image removed in the local simulation.');
        })));
      entry.classList.add('media-card');
      entry.prepend(img);
      const info=dom('span','','muted');
      entry.firstElementChild.nextElementSibling.append(info);
      const dimensions=()=>{if(img.naturalWidth) info.textContent=img.naturalWidth+' × '+img.naturalHeight+' px';};
      img.addEventListener('load',dimensions,{once:true});
      if(img.complete) dimensions();
      entry.append(use);
      list.append(entry);
    }
    if (!list.childElementCount) list.append(dom('p','No images match these filters.','empty-state'));
  }
  const upload=dom('label','Stage images for publication','upload-area');upload.append(uploads);
  sourceFilter.addEventListener('change',fill);
  search.addEventListener('input',fill);main.append(upload,actionGroup(search,sourceFilter),list);fill();
}
async function loadWorkspace() {
  baseMedia=await read('content/media.json',true);
  await refresh();
  render();
}
function login() {
  document.body.classList.add('production-locked');
  document.querySelector('.environment').textContent='GitHub Publishing';
  showLogin(main,{locked:!productionConfig.enabled || location.origin!==productionConfig.origin || !productionConfig.branch,
    onLogin:async token=>{
      try {
        const info=await openProduction(token,status);
        await loadWorkspace();
        document.body.classList.remove('production-locked');
        status('GitHub access verified for '+info.branch+'. '+(info.protected?'Branch protection is reported. ':'')+(info.rules===null?'Branch rules could not be read. ':'')+'Write permission and deployment require an authorized live test.');
      } catch(error) {closeProduction();throw error;}
    }});
}
if(productionMode) {
  const signOut=button('Logout',async()=>{
    if(dirty) {
      if(!await confirmAction('Save your current draft locally and sign out?','Save draft and sign out')) return;
      await saveDraft();
    }
    closeProduction();
    editor?.disposeEditor?.();
    editor=null;panel='Dashboard';dirty=false;notice.textContent='';
    login();
  });
  document.querySelector('.top').append(signOut);
  const lock=new MutationObserver(()=>{signOut.hidden=document.body.classList.contains('production-locked');});
  lock.observe(document.body,{attributes:true,attributeFilter:['class']});
  window.addEventListener('pagehide',()=>{
    closeProduction();
    if(!document.body.classList.contains('production-locked')) login();
  });
  login();
} else await run(loadWorkspace);
