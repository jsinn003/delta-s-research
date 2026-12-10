import { escapeHTML as e } from './source.mjs';
import { announcementNumber, publicationLabel, emptyOrganization, checkHighlights } from './organization.mjs';
const date = row => e(row.date?.replaceAll('-', '.') || '');
const label = row => e(row.indexTitle || row.title);
const sortRecent = (a,b) => (b.date || '').localeCompare(a.date || '') || a.order-b.order || a.path.localeCompare(b.path);
const rowHTML = (row, href = row.path, displayedDate=date(row)) => `<a class="article-row" href="${e(href)}" data-title="${label(row)}"><span class="article-name">${label(row)}</span><span class="article-date">${displayedDate}</span></a>`;
const card = row => `<a class="insight-card" href="${e(row.path)}" data-title="${label(row)}"><div class="card-week">${row.date ? 'Week of ' + date(row) : ''}</div><div class="card-title">${label(row)}</div><div class="card-tags">${row.tags.map(tag=>`<span class="card-tag">${e(tag)}</span>`).join('')}</div><span class="card-arrow">↗</span></a>`;
const lesson = row => `<a class="lesson-row" href="${e(row.path)}"><span class="lesson-code">${e(row.code)}</span><span class="lesson-name">${label(row)}</span><span class="lesson-meta">${e(row.duration)}</span></a>`;

const when = row => row.publishedAt || row.publicationDate || row.date || '';
const announcement = row => `<a class="notice-row" href="${e(row.path.split('/').at(-1))}"><span class="notice-number">${announcementNumber(row)}</span><span class="notice-title">${label(row)}${row.pinned?'<small>Pinned</small>':''}</span><span class="notice-date">${e(publicationLabel(row))}</span><span aria-hidden="true">↗</span></a>`;
const homeDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone:'Asia/Hong_Kong',year:'numeric',month:'2-digit',day:'2-digit'
});
const homeDay = row => row.publishedAt ? homeDateFormat.formatToParts(new Date(row.publishedAt))
  .filter(part=>part.type!=='literal').map(part=>part.value).join('-') : row.publicationDate || row.date || '';
const shortHomeDate = row => homeDay(row).replaceAll('-','.');
const compareHomeNotices = (a,b) => homeDay(b).localeCompare(homeDay(a)) ||
  Number(Boolean(b.publishedAt))-Number(Boolean(a.publishedAt)) ||
  (b.publishedAt && a.publishedAt ? Date.parse(b.publishedAt)-Date.parse(a.publishedAt) : 0) ||
  (b.number||0)-(a.number||0) || a.path.localeCompare(b.path);
const highlight = row => `<a href="${e(row.path)}" class="highlight-card"><strong>${label(row)}</strong>${row.summary?`<p class="highlight-summary">${e(row.summary)}</p>`:'<span class="highlight-summary" aria-hidden="true"></span>'}<small>${[date(row),e(row.tags.join(' · '))].filter(Boolean).join(' · ')}</small></a>`;
function searchData(rows, groups) {
  const entries=rows.map(row=>({path:row.path,title:row.indexTitle||row.title,summary:row.summary||'',tags:row.tags,date:row.date||'',
    weekly:row.category==='insights',group:row.category==='insights' ? groups.find(group=>group.id===row.groupId)?.name || 'Ungrouped' : 'Research'}));
  return JSON.stringify(entries).replaceAll('<','\\u003c');
}
function monthlyArchive(rows, groups) {
  const sections=[...groups].sort((a,b)=>b.month.localeCompare(a.month)).map(group=>[group.name, rows.filter(row=>row.groupId===group.id)]);
  sections.push(['Ungrouped',rows.filter(row=>!groups.some(group=>group.id===row.groupId))]);
  return sections.filter(([,items])=>items.length).map(([name,items],index)=>
    `<details class="month-group"${index===0?' open':''}><summary><span>${e(name)}</span><small>${items.length} insights</small></summary><div class="insights-grid">${items.map(card).join('\n')}</div></details>`).join('\n');
}

export function replaceRegion(source,key,body) {
  const start = `<!-- cms:${key} -->`;
  const end = `<!-- /cms:${key} -->`;
  const from = source.indexOf(start);
  const stop = source.indexOf(end,from);
  if (from < 0 || stop < 0) throw new Error('Missing index region: '+key);
  return source.slice(0,from+start.length)+body+source.slice(stop);
}
export async function updateIndexes(catalog, read, categories, organization=emptyOrganization, {includeHome=true}={}) {
  checkHighlights(organization,catalog);
  const published = catalog.filter(x=>x.status==='published');
  const files = {};
  const current = async path => files[path] ?? read(path);
  for (const category of new Set(categories)) {
    const entries = published.filter(x=>x.category===category).sort(sortRecent);
    if (category === 'research') {
      for (const path of includeHome?['index.html','research.html']:['research.html']) {
        files[path] = replaceRegion(await current(path),'listing',entries.map(x=>rowHTML(x)).join('\n'));
      }
      const highlights=organization.highlights.map(path=>entries.find(row=>row.path===path));
      files['research.html']=replaceRegion(files['research.html'],'highlights',highlights.length?
        '<section class="highlight-section"><h2>Highlighted Research</h2><div class="highlight-grid">'+highlights.map(highlight).join('')+'</div></section>':'');
      files['research.html']=replaceRegion(files['research.html'],'search',searchData(entries,organization.groups));
    }
    if (category === 'insights') {
      files['market-insights.html'] = replaceRegion(await current('market-insights.html'),'listing',monthlyArchive(entries,organization.groups));
      files['market-insights.html']=replaceRegion(files['market-insights.html'],'search',searchData(entries,organization.groups));
    }
    if (category === 'education') {
      let source = await current('education.html');
      const guide = entries.find(x=>x.special==='guide');
      if (!guide) source = replaceRegion(source,'guide','');
      else {
        const baseline = await read('local-cms/baseline-education');
        let markup = baseline.split('<!-- cms:guide -->')[1].split('<!-- /cms:guide -->')[0];
        if (guide.indexTitle !== 'Options, from zero') {
          markup = markup.replace(/(<div class="volume-card-title">)[\s\S]*?(<\/div>)/, (_match,start,end)=>start+label(guide)+end);
        }
        source = replaceRegion(source,'guide',markup);
      }
      for (const track of ['foundations','greeks','volatility','strategies','microstructure']) {
        const rows = entries.filter(x=>!x.special && x.track==='track-'+track).sort((a,b)=>a.order-b.order);
        source = replaceRegion(source,'track-'+track,rows.map(lesson).join('\n'));
      }
      files['education.html'] = source;
    }
    if (category === 'announcements') {
      entries.sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||when(b).localeCompare(when(a))||(b.number||0)-(a.number||0));
      const rows = list => list.map(row=>rowHTML(row,row.path,e(shortHomeDate(row)))).join('\n');
      files['announcements/index.html'] = replaceRegion(await current('announcements/index.html'),'announcements',
        entries.length ? '<div class="notice-column-head"><span>No.</span><span>Announcement</span><span>Published</span></div>'+entries.map(announcement).join('') : '<p class="cms-empty">No company announcements have been published.</p>');
      files['index.html'] = replaceRegion(await current('index.html'),'announcements',entries.length ?
        `<section class="site-announcements" id="announcements"><div class="section-label">Announcements</div><div class="article-list">${rows([...entries].sort(compareHomeNotices).slice(0,2))}</div><div class="research-view-all"><a href="announcements/">View all announcements →</a></div></section>` :
        '<section class="site-announcements" id="announcements" hidden></section>');
    }
  }
  // Preserve the homepage layout for sections that already link to their full index.
  return files;
}
