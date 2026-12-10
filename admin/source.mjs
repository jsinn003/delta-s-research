// Source ranges are based on the original string, never on DOM serialization.
const voidTags = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const rawTags = new Set(['script', 'style', 'textarea', 'title']);

export function parse(source, {strict=false}={}) {
  const root = { tag: '', start: 0, end: source.length, children: [] };
  const stack = [root];
  const token = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\/?[a-z][\w:-]*(?:"[^"]*"|'[^']*'|[^'"<>])*?>/gi;
  let match;
  while ((match = token.exec(source))) {
    const name = /^<(\/?)([\w:-]+)/.exec(match[0]);
    if (!name) {
      if (strict && (!match[0].startsWith('<!--') || !match[0].endsWith('-->'))) {
        throw new Error('Only complete comments and elements are allowed.');
      }
      continue;
    }
    const tag = name[2].toLowerCase();
    if (name[1]) {
      const i = stack.findLastIndex(node => node.tag === tag);
      if (strict && (i<1 || i!==stack.length-1)) throw new Error('Use correctly nested closing tags.');
      if (i < 1) continue;
      const node = stack[i];
      Object.assign(node, { close: match.index, end: token.lastIndex });
      stack.length = i;
      continue;
    }
    const node = { tag, start: match.index, open: token.lastIndex, close: token.lastIndex,
      end: token.lastIndex, markup: match[0], children: [], parent: stack.at(-1) };
    node.parent.children.push(node);
    if (voidTags.has(tag)) continue;
    if (/\/\s*>$/.test(match[0])) {
      if (strict && tag!=='svg' && !stack.some(item=>item.tag==='svg')) throw new Error('HTML elements need explicit closing tags.');
      continue;
    }
    if (rawTags.has(tag)) {
      const close = new RegExp('</' + tag + '\\s*>', 'gi');
      close.lastIndex = token.lastIndex;
      const end = close.exec(source);
      if (strict && !end) throw new Error('Close all raw text elements.');
      if (end) {
        Object.assign(node, { close: end.index, end: close.lastIndex });
        token.lastIndex = close.lastIndex;
      }
      continue;
    }
    stack.push(node);
  }
  if (strict && stack.length!==1) throw new Error('Close every element in the fragment.');
  return root;
}

export function descendants(node) {
  return node.children.flatMap(child => [child, ...descendants(child)]);
}
export function attribute(node, key) {
  const match = node.markup?.match(new RegExp('(?:^|\\s)' + key + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i'));
  return match?.[1] ?? match?.[2] ?? match?.[3];
}
export const hasClass = (node, key) => attribute(node, 'class')?.split(/\s+/).includes(key);
export function patch(source, changes) {
  let end = source.length;
  for (const { start, stop, text } of [...changes].sort((a, b) => b.start - a.start)) {
    if (start < 0 || stop < start || stop > end) throw new Error('Overlapping or invalid source ranges');
    source = source.slice(0, start) + text + source.slice(stop);
    end = start;
  }
  return source;
}
export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function regions(source) {
  const nodes = descendants(parse(source));
  const byClass = name => nodes.find(n => hasClass(n, name));
  const body = ['article-body', 'insight-body', 'lesson-body', 'cms-body'].map(byClass).find(Boolean);
  return { nodes, body, title: nodes.find(n => n.tag === 'h1'),
    summary: ['article-abstract','insight-abstract','lesson-tagline','deck','cms-summary'].map(byClass).find(Boolean),
    date: ['article-date-label','meta-week','cms-date'].map(byClass).find(Boolean),
    tags: ['meta-tags','cms-tags'].map(byClass).find(Boolean),
    note: byClass('article-end-note') || byClass('insight-end-note'),
    snapshot: byClass('snapshot-bar'),
    chapters: nodes.filter(n => n.tag === 'section' && hasClass(n, 'chapter')) };
}

export function serializeArticle({html,row,original}) {
  const r=regions(html);
  const changes=[];
  const changed=key=>JSON.stringify(row[key])!==JSON.stringify(original[key]);
  const inside=(node,text)=>{if(node) changes.push({start:node.open,stop:node.close,text});};
  if (changed('title')) {
    inside(r.title,escapeHTML(row.title));
    inside(r.nodes.find(n=>n.tag==='title'),escapeHTML(row.title)+' — Delta S Research');
  }
  if (changed('summary')) {
    if(r.summary) inside(r.summary,escapeHTML(row.summary));
    else changes.push({start:r.title.end,stop:r.title.end,text:'<p class="cms-summary">'+escapeHTML(row.summary)+'</p>'});
  }
  if (changed('note')) inside(r.note,escapeHTML(row.note));
  if (changed('date')) {
    const date=(row.category==='insights'&&row.date?'Week of ':'')+row.date.replaceAll('-','.');
    if(r.date) inside(r.date,escapeHTML(date));
    else changes.push({start:r.title.end,stop:r.title.end,text:'<p class="cms-date">'+escapeHTML(date)+'</p>'});
  }
  if (changed('tags')) {
    const tags=row.tags.map(tag=>'<span class="meta-tag">'+escapeHTML(tag)+'</span>').join('');
    if(r.tags) inside(r.tags,tags);
    else changes.push({start:r.title.end,stop:r.title.end,text:'<div class="cms-tags">'+tags+'</div>'});
  }
  let result=patch(html,changes);
  if (result.includes('data-chart=') && !result.includes('assets/article-charts.js')) {
    const prefix=row.path.includes('/')?'../':'';
    result=result.replace('</head>',`<script defer src="${prefix}assets/article-charts.js"></script>\n</head>`);
  }
  return result;
}

// Update only named attributes. Unknown fields, whitespace, and quoting stay intact.
export function imageAttributes(markup, changes) {
  if (!/^<img\b/i.test(markup)) throw new Error('Expected an image tag.');
  const attributes = /\s+([^\s=/>]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/g;
  attributes.lastIndex = 4;
  const edits = [];
  const seen = new Set();
  for (const match of markup.matchAll(attributes)) {
    const key=match[1].toLowerCase();
    if (!Object.hasOwn(changes,key)) continue;
    const value=changes[key];
    if (value===null || seen.has(key)) edits.push({start:match.index,stop:match.index+match[0].length,text:''});
    else edits.push({start:match.index+match[0].indexOf(match[1]),stop:match.index+match[0].length,text:`${match[1]}="${escapeHTML(value)}"`});
    seen.add(key);
  }
  const extras = Object.entries(changes).filter(([key,value])=>!seen.has(key) && value!==null);
  if (extras.length) {
    const pos=markup.search(/\s*\/?\s*>$/);
    edits.push({start:pos,stop:pos,text:extras.map(([key,value])=>` ${key}="${escapeHTML(value)}"`).join('')});
  }
  return patch(markup,edits);
}

// Ranges are disjoint editable content slots. Nodes enclose slots or flank them.
export function replaceSlot(source, slot, text, nodes, slots) {
  const {start,stop} = slot;
  const owner=slot.owner;
  const content=patch(source,[{start,stop,text}]);
  const delta=text.length-(stop-start);
  const ancestry=new Set();
  for (let node=owner;node;node=node.parent) ancestry.add(node);
  for (const node of nodes) {
    if (ancestry.has(node)) {
      node.close+=delta;
      node.end+=delta;
    } else if (node.start>=stop) {
      for (const key of ['start','open','close','end']) node[key]+=delta;
    } else if (node.start>=start && node.end<=stop) {
      // The old inline children have no independent editor controls.
      node.stale=true;
    }
  }
  for (const other of slots) {
    if (other===slot) other.stop+=delta;
    else if (other.start>=stop) {
      other.start+=delta;
      other.stop+=delta;
    }
  }
  return content;
}
