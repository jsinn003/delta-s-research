import { escapeHTML as e } from './source.mjs';

// Same public component classes and table/chart data conventions as the reference editor.
export const componentTypes = ['Paragraph','Heading','Quote','Bullets','Numbered list','Key Observations','Watch List',
  'Statistics','Market Snapshot','Image','Table','Chart','Highlight','Divider'];
export const presets = {
  Paragraph:'<p>Write here…</p>', Heading:'<h2>Section title</h2>',
  Quote:'<blockquote class="extended-quote"><p>Quotation</p></blockquote>',
  Bullets:'<ul class="bullet-list"><li>List item</li></ul>',
  'Numbered list':'<ol class="numbered-list"><li>List item</li></ol>',
  'Key Observations':'<div class="callout"><div class="callout-label">Key observations</div><ul><li>Observation</li></ul></div>',
  'Watch List':'<div class="watch-list"><div class="watch-item"><span class="watch-item-name">Asset</span> <span class="watch-item-note">Notes</span></div></div>',
  Statistics:'<div class="stat-row"><div class="stat-cell"><div class="stat-value">0</div><div class="stat-label">Statistic</div></div></div>',
  Highlight:'<div class="highlight-block"><p>Highlight</p></div>', Divider:'<hr class="body-rule">'
};
export function table(input) {
  const rows = typeof input === 'string' ? parseRows(input) : input;
  if (rows.length < 2) throw new Error('Enter a header and at least one data row.');
  if (!rows[0].length || rows.some(row=>row.length!==rows[0].length)) throw new Error('Each table row needs the same number of columns.');
  const tr = (row,tag) => '<tr>'+row.map(x=>`<${tag}>${e(x)}</${tag}>`).join('')+'</tr>';
  return `<div class="data-table-wrap" tabindex="0"><table class="data-table"><thead>${tr(rows[0],'th')}</thead><tbody>${rows.slice(1).map(row=>tr(row,'td')).join('')}</tbody></table></div>`;
}
export const parseRows = raw => raw.split('\n').filter(line=>line.trim()).map(line=>line.split('|').map(x=>x.trim()));
export function chart(input, type, title) {
  const [headers,...rows] = typeof input === 'string' ? parseRows(input) : input;
  if (!headers || headers.length < 2 || !rows.length || rows.some(row=>row.length!==headers.length)) throw new Error('Enter a chart header and consistent data rows.');
  const data = {type, title, labels:rows.map(row=>row[0]), series:headers.slice(1).map((name,i)=>({
    name, values:rows.map(row=>{
      const value=String(row[i+1] ?? '').trim().replace(/[,%$]/g,'').replace('−','-');
      if (value && !Number.isFinite(Number(value))) throw new Error('Chart values must be numeric or blank.');
      return value==='' ? null : Number(value);
    })
  }))};
  return `<div class="chart-wrap cms-chart" data-chart="${e(JSON.stringify(data))}"><div class="chart-title">${e(title)}</div><div class="chart-canvas-wrap"><canvas role="img" aria-label="${e(title || 'Financial chart')}"></canvas></div><output></output></div>`;
}
export function snapshot(raw) {
  const rows=parseRows(raw);
  if (!rows.length || rows.some(row=>row.length!==3)) throw new Error('Enter Asset | Value | Change for each row.');
  return '<div class="snapshot-bar"><div class="snapshot-inner">'+rows.map(([asset,value,change])=>
    `<div class="snapshot-cell"><span class="snapshot-asset">${e(asset)}</span><span class="snapshot-value">${e(value)}</span><span class="snapshot-change ${change.startsWith('+')?'up':/^[-−]/.test(change)?'down':''}">${e(change)}</span></div>`).join('')+'</div></div>';
}
export function relativeImagePath(articlePath, assetPath) {
  if (!/^images\/[^/]+$/.test(assetPath)) throw new Error('Choose an image from the Media Library.');
  const directories = articlePath.split('/').length - 1;
  return '../'.repeat(directories) + 'images/' + encodeURIComponent(assetPath.slice(7));
}

export function figure(articlePath, assetPath, alt, caption) {
  return `<figure class="article-figure"><img src="${e(relativeImagePath(articlePath,assetPath))}" alt="${e(alt)}" loading="lazy">${caption ? `<figcaption>${e(caption)}</figcaption>`:''}</figure>`;
}
