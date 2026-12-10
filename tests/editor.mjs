import assert from 'node:assert/strict';
import { regions, descendants, parse, replaceSlot, imageAttributes } from '../admin/source.mjs';
import { relativeImagePath, figure, chart, table } from '../admin/components.mjs';
import { sourceDiff } from '../admin/advanced.mjs';

assert.equal(relativeImagePath('options-guide.html','images/My image (1).png'),'images/My%20image%20(1).png');
assert.equal(relativeImagePath('research/example.html','images/图.png'),'../images/%E5%9B%BE.png');
assert.equal(relativeImagePath('a/b/example.html','images/test.png'),'../../images/test.png');
assert.throws(()=>relativeImagePath('options-guide.html','other/test.png'));
assert.match(figure('options-guide.html','images/cover.png','A "caption"','Test'),/src="images\/cover.png" alt="A &quot;caption&quot;"/);
const image="<IMG data-credit='Source' class = 'img' src='../images/old.png' alt='old' width='40' srcset='old.png 2x' />";
assert.equal(imageAttributes(image,{src:'images/new.png',alt:'New <alt>',width:null,decoding:'async'}),
  "<IMG data-credit='Source' class = 'img' src=\"images/new.png\" alt=\"New &lt;alt&gt;\" srcset='old.png 2x' decoding=\"async\" />");
assert.equal(imageAttributes(image,{}),image);

let source='<article class="article-body"><p><em>First</em></p><p></p><ul><li>lead<ul><li>child</li></ul>tail</li></ul><p><b>Last</b></p><svg><text>Keep</text></svg></article>';
const nodes=regions(source).nodes;
const [first,empty,last]=nodes.filter(node=>node.tag==='p');
const parent=nodes.find(node=>node.tag==='li');
const nested=parent.children[0];
const slots=[
  {owner:first,start:first.open,stop:first.close},
  {owner:empty,start:empty.open,stop:empty.close},
  {owner:parent,start:parent.open,stop:nested.start},
  {owner:nested.children[0],start:nested.children[0].open,stop:nested.children[0].close},
  {owner:parent,start:nested.end,stop:parent.close},
  {owner:last,start:last.open,stop:last.close}
];
for (const [index,text] of [[1,'New'],[3,'<strong>Nested</strong>'],[0,'<em>One</em>'],[4,'end'],[2,'prefix'],[5,'<b>Final value</b>'],[0,'<em>Again</em>']]) {
  source=replaceSlot(source,slots[index],text,nodes,slots);
  assert.equal(source.slice(slots[index].start,slots[index].stop),text);
}
assert.equal(source,'<article class="article-body"><p><em>Again</em></p><p>New</p><ul><li>prefix<ul><li><strong>Nested</strong></li></ul>end</li></ul><p><b>Final value</b></p><svg><text>Keep</text></svg></article>');
assert.equal(descendants(parse('<svg><circle /></svg>',{strict:true})).length,2);
assert.throws(()=>parse('</section><p>Escape</p>',{strict:true}));
assert.throws(()=>parse('<p><b>Incomplete</p>',{strict:true}));
assert.throws(()=>parse('<p />',{strict:true}));
assert.match(chart([['Time','Series'],['A',0],['B',''],['C','−2']], 'line','Test'),/\[0,null,-2\]/);
assert.match(table([['A','B'],['A|B','C']]),/<td>A\|B<\/td>/);
assert.throws(()=>table([['A','B'],['C']]));
assert.match(sourceDiff('a\nb\nc','a\nx\nc'),/− b\n\+ x/);
console.log('Editor source ranges, strict fragments, image paths and attributes, grids, zero values, diff');
