import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { applyAnnouncement, publicationLabel, checkHighlights, organizationPath } from '../admin/organization.mjs';
import { renderNotice } from '../admin/notice.mjs';
import { updateIndexes } from '../admin/indexes.mjs';

const port=8771;
const root=new URL('../',import.meta.url);
const origin='http://127.0.0.1:'+port;
const server=spawn('python3',['-B','local_server.py',String(port)],{cwd:root,stdio:['ignore','pipe','ignore']});
try {
  await once(server.stdout,'data');
  const read=async path=>(await fetch(origin+'/'+path)).text();
  const catalog=JSON.parse(await read('content/catalog.json'));
  const config=JSON.parse(await read(organizationPath));
  const source=await read('admin/template-announcements.html.txt');
  const state=async()=>JSON.parse(await read('local-cms/state'));
  async function commit(files,revision,path=organizationPath) {
    return fetch(origin+'/local-cms/commit',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({files,revision,entry:{path,action:'test'}})});
  }
  const fixture=(path,extra={})=>({path:`announcements/${path}.html`,category:'announcements',title:path,
    date:'',status:'published',tags:[],order:1,...extra});
  const first=applyAnnouncement(fixture('first'),null,config,'published','2026-12-01T20:30:00.000Z');
  const second=applyAnnouncement(fixture('second',{historicalDate:'2026-11-19',pinned:true}),null,config,'published');
  assert.equal(first.number,1);
  assert.match(publicationLabel(first),/2 Dec 2026.*04:30 HKT/);
  assert.equal(publicationLabel(second),'2026-11-19');
  assert.equal(second.number,2);
  const revised=applyAnnouncement({...first,title:'Revised'},first,config,'published','2026-12-02T20:00:00Z');
  assert.equal(revised.publishedAt,first.publishedAt);
  assert.equal(revised.updatedAt,'2026-12-02T20:00:00Z');
  const explicit=applyAnnouncement(fixture('first',{historicalTime:'2026-12-04T01:14'}),first,config,'published');
  assert.equal(explicit.publishedAt,'2026-12-03T17:14:00.000Z');
  assert.equal(renderNotice(source,first).includes('No. 001'),true);
  assert.match(renderNotice(source,revised),/Updated .*HKT/);
  async function save(rows,cfg,category,other={}) {
    const files=await updateIndexes(rows,read,[category],cfg);
    return commit({...files,...other,'content/catalog.json':JSON.stringify(rows),[organizationPath]:JSON.stringify(cfg)},(await state()).revision);
  }
  const publicRows=[...catalog,first,second];
  assert.equal((await save(publicRows,config,'announcements',{[first.path]:renderNotice(source,first),[second.path]:renderNotice(source,second)})).status,200);
  const initial=await read('announcements/index.html');
  assert(initial.indexOf('second.html')<initial.indexOf('first.html'));
  assert.match(await read('index.html'),/announcements\/second.html[\s\S]*?2026\.11\.19/);
  const tampered=structuredClone(config);tampered.announcementNumbers[first.path]=2;
  assert.equal((await commit({[organizationPath]:JSON.stringify(tampered)},1)).status,400);
  assert.equal((await save([...catalog,second],config,'announcements',{[first.path]:null})).status,200);
  const third=applyAnnouncement(fixture('third'),null,config,'published');
  assert.equal(third.number,3);
  assert.equal(applyAnnouncement(first,null,config,'restored').number,1);
  assert.equal((await save([...catalog,second,third,first],config,'announcements',
    {[first.path]:renderNotice(source,first),[third.path]:renderNotice(source,third)})).status,200);
  assert.equal((await commit({[organizationPath]:JSON.stringify(config)},0)).status,409);

  const research=catalog.filter(row=>row.category==='research');
  const weekly=catalog.filter(row=>row.category==='insights');
  const rows=[...catalog,second,third,first];
  assert.equal(weekly.length,22);
  assert(weekly.every(row=>config.groups.some(group=>group.id===row.groupId)));
  for(let count=0;count<=3;count++) {
    config.highlights=research.slice(0,count).map(row=>row.path);
    const files=await updateIndexes(rows,read,['research'],config,{includeHome:false});
    assert.equal((files['research.html'].match(/class="highlight-card"/g)||[]).length,count);
    assert.equal(files['index.html'],undefined);
  }
  const fourth={...research[0],path:'research/fourth.html'};
  const overflow={...config,highlights:[...config.highlights,fourth.path]};
  assert.throws(()=>checkHighlights(overflow,[...rows,fourth]));
  assert.equal((await commit({[organizationPath]:JSON.stringify(overflow),'content/catalog.json':JSON.stringify([...rows,fourth])},3)).status,400);
  assert.equal((await commit({[organizationPath]:JSON.stringify({...config,highlights:[config.highlights[0],config.highlights[0]]})},3)).status,400);
  config.highlights.reverse();
  const renamed=rows.map(row=>row.path===config.highlights[0]?{...row,indexTitle:'Renamed highlight',summary:'Updated summary'}:row);
  assert.equal((await save(renamed,config,'research')).status,200);
  let html=await read('research.html');
  assert.match(html,/highlight-card[^>]+><strong>Renamed highlight<\/strong><p class="highlight-summary">Updated summary/);
  assert.equal(html.split('class="article-row" href="'+config.highlights[0]+'"').length,2);
  const removed=renamed.map(row=>row.path===config.highlights[0]?{...row,status:'unpublished'}:row);
  assert.equal((await commit({'content/catalog.json':JSON.stringify(removed)},4)).status,400);
  config.highlights.shift();
  assert.equal((await save(removed,config,'research')).status,200);
  html=await read('research.html');
  const metadata=html.match(/<!-- cms:search -->([\s\S]*?)<!-- \/cms:search -->/)[1];
  assert.equal(JSON.parse(metadata).length,2);
  assert(!metadata.includes('Renamed highlight'));

  const duplicate=structuredClone(config);
  duplicate.groups.push({...duplicate.groups[0],id:'duplicate'});
  assert.equal((await commit({[organizationPath]:JSON.stringify(duplicate)},5)).status,400);
  const nonEmpty={...config,groups:config.groups.filter(group=>group.id!==weekly[0].groupId)};
  assert.equal((await commit({[organizationPath]:JSON.stringify(nonEmpty)},5)).status,400);
  config.groups.push({id:'new-month',month:'2026-12',name:'December Test'});
  const moved=removed.map(row=>row.path===weekly[0].path?{...row,groupId:'new-month'}:
    row.path===weekly[1].path?{...row,groupId:''}:row);
  assert.equal((await save(moved,config,'insights')).status,200);
  const archive=await read('market-insights.html');
  assert.match(archive,/<details class="month-group" open><summary><span>December Test/);
  assert.match(archive,/<span>Ungrouped<\/span>/);
  assert.equal((archive.match(/class="insight-card"/g)||[]).length,22);
  const hostile=moved.map(row=>row.path===weekly[0].path?{...row,summary:'</script><b>fixture'}:row);
  const safe=await updateIndexes(hostile,read,['insights'],config);
  assert.match(safe['market-insights.html'],/\\u003c\/script>/);
  assert.equal((await save(moved.map(row=>row.groupId==='new-month'?{...row,groupId:''}:row),{...config,groups:config.groups.filter(group=>group.id!=='new-month')},'insights')).status,200);
  console.log('Announcement ledger, HKT and date-only publication, archival updates, conflict rejection, Research limits and order, Group integrity, 22 preserved Insights, public search eligibility and escaping');
} finally {server.kill();}
