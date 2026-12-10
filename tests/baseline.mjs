import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { regions, serializeArticle, descendants } from '../admin/source.mjs';
const read = path => readFileSync(new URL('../' + path, import.meta.url));
const catalog = JSON.parse(read('content/catalog.json'));
assert.equal(catalog.length, 50);
assert.equal(new Set(catalog.map(x => x.path)).size, 50);
for (const entry of catalog) {
  const {path,special}=entry;
  const bytes = read(path);
  const source = bytes.toString('utf8');
  const {title, body, chapters, nodes} = regions(source);
  assert(title.close > title.open, path);
  assert(special === 'guide' ? chapters.length === 12 : body?.close > body?.open, path);
  const noChanges = serializeArticle({html:source,row:entry,original:entry});
  assert(bytes.equals(Buffer.from(noChanges)), path);
  const changed = serializeArticle({html:source,row:{...entry,title:'Local test title'},original:entry});
  assert(changed.includes('>Local test title</h1>'), path);
  const baseline=execFileSync('git',['show','b5f044c:'+path],{cwd:new URL('../',import.meta.url)}).toString('utf8');
  const unwrapped=source
    .replace(/<!-- brand-icons -->[\s\S]*?<!-- \/brand-icons -->\n/,'')
    .replace('<link rel="stylesheet" href="'+(special?'':'../')+'assets/site-responsive.css">\n','')
    .replace('<script defer src="'+(special?'':'../')+'assets/site-nav.js"></script>\n','')
    .replace('  <li><a href="'+(special?'':'../')+'announcements/">Announcements</a></li>\n  ','');
  assert.equal(unwrapped,baseline,path+' unrelated content changed');

  for (const node of nodes.filter(n => ['script','svg'].includes(n.tag))) {
    assert(changed.includes(source.slice(node.start,node.end)), path);
  }
  assert(descendants(body || chapters[0]).some(n => ['p','h2','li'].includes(n.tag)), path);
}
console.log('50 original HTML files: byte parity, title patch, protected script/SVG preservation');
