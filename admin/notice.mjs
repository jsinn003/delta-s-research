import { regions, patch, escapeHTML as e } from './source.mjs';
import { announcementNumber, publicationLabel } from './organization.mjs';

export function renderNotice(html,row) {
  const header=regions(html).nodes.find(node=>node.tag==='header' && node.close>node.open);
  if (!header) throw new Error('The announcement header could not be located.');
  const publication=publicationLabel(row);
  const updated=row.updatedAt ? publicationLabel({publishedAt:row.updatedAt}):'';
  const replacement=`<header class="notice-header">
    <a class="back-link" href="./">← Back to All Announcements</a>
    <p class="notice-kicker">Corporate Announcement${row.number?' · No. '+announcementNumber(row):''}</p>
    <h1>${e(row.title)}</h1>
    <p class="notice-meta">${publication?'Published '+e(publication):'Local draft'}${updated?' · Updated '+e(updated):''}</p>
    ${row.summary?`<p class="article-abstract">${e(row.summary)}</p>`:''}
  </header>`;
  return patch(html,[{start:header.start,stop:header.end,text:replacement}]);
}
