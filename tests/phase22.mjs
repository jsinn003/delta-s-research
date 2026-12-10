import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { updateIndexes } from '../admin/indexes.mjs';
import { applyAnnouncement, organizationPath } from '../admin/organization.mjs';
import { renderNotice } from '../admin/notice.mjs';
import { descendants, parse } from '../admin/source.mjs';
import { addListItems, moveListItem, indentListItem, outdentListItem, removeListItem } from '../admin/lists.mjs';

const sample="<p>before</p><ol class='legacy'><li><strong>Alpha</strong></li><li>Bravo <a href='/'>link</a></li><li>Charlie</li></ol><p>after</p>";
const locate=(html,tag)=>descendants(parse(html)).filter(node=>node.tag===tag);
let [a,b,c]=locate(sample,'li');
let change=addListItems(sample,a.parent,a,['extra','more']);
assert.match(change.next,/<li><strong>Alpha<\/strong><\/li><li>extra<\/li><li>more<\/li>/);
assert.equal(change.next.slice(change.focus,change.focus+4),'<li>');
change=moveListItem(sample,a,c);
assert.match(change.next,/<li>Charlie<\/li><li>Bravo.*<\/li><li><strong>Alpha/);
assert.equal(change.next.slice(change.focus,change.focus+12),'<li><strong>');
change=indentListItem(sample,b,a,'ul');
assert.match(change.next,/<strong>Alpha<\/strong><ul><li>Bravo <a href='\/'/);
let [,child]=locate(change.next,'li');
let restored=outdentListItem(change.next,child);
assert.equal(restored.next,sample);
const nested='<ol><li>A<ul class="preserved"><li>B</li><li>C</li><li>D</li></ul></li><li>E</li></ol>';
[,b,c]=locate(nested,'li');
change=outdentListItem(nested,c);
assert.equal(change.next,'<ol><li>A<ul class="preserved"><li>B</li></ul></li><li>C<ul><li>D</li></ul></li><li>E</li></ol>');
assert(!removeListItem(sample,a).next.includes('Alpha'));
assert.equal(locate(sample,'ol').length,1);

const port=8775;
const origin='http://127.0.0.1:'+port;
const root=new URL('../',import.meta.url);
const server=spawn('python3',['-B','local_server.py',String(port)],{cwd:root,stdio:['ignore','pipe','ignore']});
try {
  await once(server.stdout,'data');
  const read=async path=>(await fetch(origin+'/'+path)).text();
  const base=JSON.parse(await read('content/catalog.json'));
  const config=JSON.parse(await read(organizationPath));
  const template=await read('admin/template-announcements.html.txt');
  const disk=await readFile(new URL('index.html',root),'utf8');
  const region=html=>html.match(/<!-- cms:announcements -->([\s\S]*?)<!-- \/cms:announcements -->/)[1];
  const mainRows=html=>[...region(html).matchAll(/href="(announcements\/[^"]+\.html)"/g)].map(m=>m[1]);
  const entry=i=>({category:'announcements',path:`announcements/qa-${i}.html`,title:'Local QA Notice '+i,date:'',tags:[],status:'published'});
  const rows=[];
  let revision=0;
  async function publish(changes={}) {
    const catalog=[...base,...rows.filter(row=>row.status!=='deleted')];
    const index=await updateIndexes(catalog,read,['announcements'],config);
    const response=await fetch(origin+'/local-cms/commit',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({
      revision,entry:{action:'test',path:organizationPath},files:{...index,...changes,'content/catalog.json':JSON.stringify(catalog),[organizationPath]:JSON.stringify(config)}
    })});
    assert.equal(response.status,200,await response.text());revision++;
    const home=await read('index.html');
    assert(home.indexOf('id="contact"')<home.indexOf('id="announcements"'));
    assert(home.indexOf('id="announcements"')<home.indexOf('<footer>'));
    assert.equal(home.replace(region(home),'@@'),disk.replace(region(disk),'@@'));
    return home;
  }
  let homepage=await publish();
  assert.match(region(homepage),/hidden/);
  assert(!region(homepage).includes('View all'));
  for(let i=1;i<=5;i++){
    const row=applyAnnouncement(entry(i),null,config,'published',`2026-12-0${i}T19:00:00.000Z`);
    rows.push(row);
    homepage=await publish({[row.path]:renderNotice(template,row)});
    assert.deepEqual(mainRows(homepage),rows.slice(-2).reverse().map(x=>x.path));
  }
  assert.match(region(homepage),/2026\.12\.06/);
  assert.equal((await read('announcements/index.html')).match(/class="notice-row"/g).length,5);
  for(const row of rows) assert.match(await read(row.path),/Corporate Announcement/);
  rows[0]={...rows[0],pinned:true,updatedAt:'2026-12-30T00:00:00Z'};
  homepage=await publish();
  assert.deepEqual(mainRows(homepage),[rows[4].path,rows[3].path]);
  assert.match(await read('announcements/index.html'),/qa-1.html[^\n]*?Pinned/);
  rows[4].status='unpublished';
  homepage=await publish({[rows[4].path]:'withdrawn'});
  assert.deepEqual(mainRows(homepage),[rows[3].path,rows[2].path]);
  rows[3].status='deleted';
  homepage=await publish({[rows[3].path]:null});
  assert.equal((await fetch(origin+'/'+rows[3].path)).status,404);
  assert.deepEqual(mainRows(homepage),[rows[2].path,rows[1].path]);
  rows[4].status='published';
  homepage=await publish({[rows[4].path]:renderNotice(template,rows[4])});
  assert.deepEqual(mainRows(homepage),[rows[4].path,rows[2].path]);
  for(const row of rows) row.status='deleted';
  homepage=await publish();
  assert.match(region(homepage),/hidden/);
  console.log('List source operations and homepage announcement A–H cases, including HKT dates, release order, pin independence and historical restoration');
} finally {server.kill();}
