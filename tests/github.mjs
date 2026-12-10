import assert from 'node:assert/strict';
import {createGitHub,editorSource,validateFiles} from '../admin/github.mjs';
const hash=n=>n.toString(16).padStart(40,'0');
const base=hash(1), oldTree=hash(2), tree=hash(3), commitHash=hash(4);
const secret='dummy-token-for-mock-only';
import {productionConfig} from '../admin/production-config.mjs';
const branch=productionConfig.branch;
assert.equal(branch,'main');
assert.equal(productionConfig.repository,'jsinn003/delta-s-research');
assert.equal(productionConfig.origin,'https://deltasresearch.com');
assert.equal(productionConfig.enabled,false);
const originalFetch=globalThis.fetch;
globalThis.location=new URL(productionConfig.origin+'/admin/');
globalThis.fetch=()=>assert.fail('Locked production authentication must not send a request.');
try {
  const {openProduction,production,productionMode}=await import('../admin/production.mjs');
  assert.equal(productionMode,true);
  await assert.rejects(openProduction(secret),/authentication is locked/i);
  assert.throws(production,/sign in/i);
} finally {
  delete globalThis.location;
  globalThis.fetch=originalFetch;
}
const path='research/mock.html';
const repo='/repos/jsinn003/delta-s-research';
function mock(behavior={}) {
  let head=base, upload=0, receipt=null, calls=[];
  function reply(value,status=200,headers={}) {return new Response(JSON.stringify(value),{status,headers});}
  const request=async (url,options)=>{
    const u=new URL(url);
    const method=options.method;
    assert.equal(u.origin,'https://api.github.com');
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    assert.equal(options.headers.Authorization,'Bearer '+secret);
    assert(!url.includes(secret));
    const body=options.body?JSON.parse(options.body):null;
    assert(!options.body?.includes(secret));
    calls.push({path:u.pathname,method,body});
    if(behavior.offline) throw Error('transport');
    if(behavior.invalid) return reply({},401);
    if(behavior.rate) return reply({},403,{'x-ratelimit-remaining':'0'});
    if(u.pathname==='/user') return reply({login:'mock-owner'});
    const endpoint=u.pathname.slice(repo.length);
    if(!endpoint) return reply({full_name:'jsinn003/delta-s-research',permissions:{push:!behavior.readOnly}});
    if(endpoint.startsWith('/rules')) return reply([{type:'non_fast_forward'}]);
    if(endpoint.startsWith('/branches')) return reply({protected:!!behavior.protected});
    if(endpoint.startsWith('/contents')) return reply({content:btoa('<p>Remote article</p>')});
    if(endpoint==='/commits') return reply([]);
    if(endpoint.startsWith('/git/ref/heads/')) return reply({object:{sha:head}});
    if(endpoint==='/git/commits/'+base) return reply({tree:{sha:oldTree}});
    if(endpoint==='/git/blobs') return reply({sha:hash(10+upload++)},201);
    if(endpoint==='/git/trees') return reply({sha:tree},201);
    if(endpoint==='/git/commits') {
      if(behavior.lateConflict) head=hash(31);
      return reply({sha:commitHash},201);
    }
    if(endpoint.startsWith('/git/refs/heads/')) {
      if(behavior.reject) return reply({},422);
      if(behavior.lost) {
        head=commitHash;
        if(behavior.delayRecovery) behavior.offline=true;
        throw Error('response lost');
      }
      head=commitHash;
      return reply({object:{sha:head}});
    }
    throw Error('Unknown Mock route');
  };
  return {request,calls,change:()=>{head=hash(30);},receipt:{read:()=>receipt,write:value=>{receipt=value;}}};
}
const plan={revision:base,entry:{path,action:'published'},files:{
  [path]:'<p>Published fixture</p>',
  [editorSource(path)]:JSON.stringify({row:{path},html:'<p>Published fixture</p>'}),
  'images/mock.png':{base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+lmj8AAAAASUVORK5CYII='},
  'research.html':'<p>Updated index</p>'
}};
const stages=[];
const transport=mock();
const create=(transport,extra={})=>createGitHub({branch,request:transport.request,receipt:transport.receipt,...extra});
const adapter=create(transport,{progress:stage=>stages.push(stage)});
assert.deepEqual(await adapter.signIn(secret),{branch,protected:false,rules:['non_fast_forward']});
assert.equal(await adapter.read(path),'<p>Remote article</p>');
assert(transport.calls.every(x=>x.method==='GET'));
assert.equal((await adapter.commit(plan)).hash,commitHash);
assert.deepEqual(stages,['Preparing changes','Validating content','Uploading media','Creating commit','Updating branch']);
assert.equal(transport.calls.filter(x=>x.method==='PATCH').length,1);
assert.deepEqual(transport.calls.find(x=>x.method==='PATCH').body,{sha:commitHash,force:false});
assert.equal(transport.calls.find(x=>x.path.endsWith('/git/trees')).body.tree.length,4);
assert.equal(transport.calls.find(x=>x.body?.encoding==='base64').body.content,plan.files['images/mock.png'].base64);
adapter.signOut();
await assert.rejects(adapter.read(path),/snapshot/i);
for(const [behavior,reason] of [[{invalid:true},/rejected/],[{readOnly:true},/lacks/],[{rate:true},/rate limit/],[{offline:true},/reached/]]) {
  await assert.rejects(create(mock(behavior)).signIn(secret),reason);
}
for(const [behavior,reason] of [[{reject:true,protected:true},/branch rules/],[{lateConflict:true},/changed before/]]) {
  const other=mock(behavior), session=create(other);
  await session.signIn(secret);
  await assert.rejects(session.commit(plan),reason);
}
const conflict=mock(), session=create(conflict);
await session.signIn(secret);
conflict.change();
await assert.rejects(session.commit(plan),/remote branch changed/i);
assert(!conflict.calls.some(x=>x.method!=='GET'));
const lost=mock({lost:true}), recoverable=create(lost);
await recoverable.signIn(secret);
assert.equal((await recoverable.commit(plan)).hash,commitHash);
assert.equal(lost.calls.filter(x=>x.method==='PATCH').length,1);
const interrupted={lost:true,delayRecovery:true}, delayed=mock(interrupted);
const first=create(delayed);
await first.signIn(secret);
await assert.rejects(first.commit(plan),/response was lost/);
interrupted.offline=false;
first.signOut();
const reloaded=create(delayed);
await reloaded.signIn(secret);
await assert.rejects(reloaded.commit(plan),/previous publication outcome/);
assert.equal((await reloaded.recover()).hash,commitHash);
assert.equal(delayed.calls.filter(x=>x.method==='PATCH').length,1);
for(const file of ['admin/app.mjs','CNAME','.github/workflows/publish.yml','research/../index.html','unpublished-drafts/private.json']) {
  assert.throws(()=>validateFiles({[file]:'x'},secret,plan.entry),/outside/);
}
assert.throws(()=>validateFiles({[path]:secret},secret,plan.entry),/credential/);
assert.throws(()=>validateFiles({'images/mock.png':{base64:btoa('<svg/>')}},secret,plan.entry),/extension/);
assert.throws(()=>validateFiles({'images/mock.png':null},secret,plan.entry),/history/);
console.log('Mock auth, token error paths, remote reads, blobs/tree/commit, conflict and branch protection, non-force ref, lost-response recovery across sign-out, credential and path validation');
