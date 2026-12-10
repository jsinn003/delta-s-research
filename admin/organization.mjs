export const organizationPath='content/organization.json';
export const highlightLimit=3;
export const emptyOrganization={highlights:[],groups:[],announcementNumbers:{}};
export function checkHighlights(config, catalog) {
  const eligible=new Set(catalog.filter(row=>row.category==='research' && row.status==='published').map(row=>row.path));
  if(config.highlights.length>highlightLimit || new Set(config.highlights).size!==config.highlights.length ||
    config.highlights.some(path=>!eligible.has(path))) throw new Error('Highlights require up to three distinct published Research articles.');
}
export const announcementNumber = row => row.number ? String(row.number).padStart(3,'0') : '—';
const hkt=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Hong_Kong',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const publicationLabel=row=>row.publishedAt ? hkt.format(new Date(row.publishedAt))+' HKT (UTC+8)' : row.publicationDate || row.date || '';
export const hktInput=timestamp=>timestamp ? new Date(Date.parse(timestamp)+28800000).toISOString().slice(0,16) : '';
export function applyAnnouncement(row, old, config, action, now=new Date().toISOString()) {
  if (row.category!=='announcements' || row.status!=='published') return row;
  const ledger=config.announcementNumbers;
  const number=ledger[row.path] ?? (Math.max(0,...Object.values(ledger))+1);
  ledger[row.path]=number;
  const dateOnly=row.historicalDate || row.date;
  const precise=row.historicalTime;
  if (row.historicalDate && precise) throw new Error('Choose a date-only record or a publication time, not both.');
  const previous=old || (action==='restored' ? row : null);
  let publishedAt=previous?.publishedAt || '';
  let publicationDate=previous?.publicationDate || '';
  if (precise) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(precise)) throw new Error('Enter a valid historical time in HKT.');
    publishedAt=new Date(precise+':00+08:00').toISOString();
    if(hktInput(publishedAt)!==precise) throw new Error('Enter a valid historical time in HKT.');
    publicationDate='';
  } else if (row.historicalDate || (!previous?.number && dateOnly)) {
    publicationDate=dateOnly;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly) || new Date(dateOnly+'T00:00:00Z').toISOString().slice(0,10)!==dateOnly) {
      throw new Error('Enter a full historical publication date.');
    }
    publishedAt='';
  } else if (!publishedAt && !publicationDate) publishedAt=now;
  const {historicalDate,historicalTime,...saved}=row;
  return {...saved,number,publishedAt,publicationDate,
    updatedAt:previous?.number ? now : ''};
}
