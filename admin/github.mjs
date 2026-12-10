import { checkHighlights } from './organization.mjs';

const API='https://api.github.com';
const shaOK=value=>typeof value==='string' && /^[a-f0-9]{40}$/i.test(value);
const pathPart=path=>path.split('/').map(encodeURIComponent).join('/');
const indexes=new Set(['index.html','research.html','market-insights.html','education.html','announcements/index.html']);
export const articlePath=path=>typeof path==='string' && (/^(research|insights|lessons|announcements)\/[\p{L}\p{N}_-]+\.html$/u.test(path) || path==='options-guide.html') && path!=='announcements/index.html';
const mediaPath=path=>/^images\/[\p{L}\p{N}_() .-]+\.(png|jpe?g|gif|webp|avif)$/iu.test(path) && !path.startsWith('images/.');
const metadata=new Set(['content/catalog.json','content/organization.json','content/media.json']);
const sourcePath=path=>path.startsWith('content/editor/')&&path.endsWith('.json')&&articlePath(path.slice(15,-5));
export const editorSource=path=>'content/editor/'+path+'.json';
const secrets=/(?:github_pat_|gh[pousr]_)[a-z\d_]{16,}|-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|\bAKIA[A-Z0-9]{16}\b/i;

function mediaBytes(path,value) {
  const bytes=value?.base64;
  if(typeof bytes!=='string' || bytes.length>6_800_000 || !/^[a-z0-9+/]+={0,2}$/i.test(bytes)) throw Error('Invalid image upload.');
  const head=atob(bytes.slice(0,32));
  const ext=path.split('.').at(-1).toLowerCase();
  const valid={png:head.startsWith('\x89PNG\r\n\x1a\n'), jpg:head.startsWith('\xff\xd8\xff'),
    gif:/^GIF8[79]a/.test(head),webp:head.startsWith('RIFF')&&head.slice(8,12)==='WEBP',
    avif:head.slice(4,8)==='ftyp'&&/avi[f|s]/.test(head.slice(8))};
  if(!valid[ext==='jpeg'?'jpg':ext]) throw Error('Image content does not match its extension.');
  return bytes;
}

export function validateFiles(files,sessionSecret,entry) {
  if(!entry || !(articlePath(entry.path)||metadata.has(entry.path)||mediaPath(entry.path)) ||
    !['published','restored','unpublished','deleted','organization','pin-changed'].includes(entry.action)) throw Error('Invalid publication operation.');
  if (!files || Object.keys(files).length===0) throw Error('There are no files to publish.');
  for (const [path,value] of Object.entries(files)) {
    if (!(indexes.has(path)||articlePath(path)||mediaPath(path)||metadata.has(path)||sourcePath(path))) throw Error('The publication includes a path outside the CMS.');
    if (value===null) {
      if (mediaPath(path)) throw Error('Production media removal requires full Git history verification.');
      if (!(articlePath(path)||sourcePath(path))) throw Error('Required files cannot be deleted.');
    } else if(mediaPath(path)) {
      if(secrets.test(atob(mediaBytes(path,value))) || (sessionSecret && atob(value.base64).includes(sessionSecret))) throw Error('A possible credential was found in media.');
    } else {
      if(typeof value!=='string' || value.length>3_000_000 || secrets.test(value) || (sessionSecret && value.includes(sessionSecret))) throw Error('Invalid content or possible credential detected.');
      if(!path.endsWith('.html')) JSON.parse(value);
    }
    if((articlePath(path)||sourcePath(path)) && (articlePath(path)?path: path.slice(15,-5))!==entry.path) throw Error('An unrelated article was included.');
  }
}

export function createGitHub({repository='jsinn003/delta-s-research',branch,request=globalThis.fetch.bind(globalThis),
  validate=async()=>{},progress=()=>{},receipt={read:()=>null,write:()=>{}}}) {
  if(repository!=='jsinn003/delta-s-research' || !branch || !/^[\w./-]+$/.test(branch)) throw Error('A verified production branch is required.');
  const repo='/repos/'+repository;
  const ref=pathPart(branch);
  let token='', snapshot='', authenticated=false, pending, generation=0;
  const signOut=()=>{token='';snapshot='';authenticated=false;pending=undefined;generation++;};
  async function api(path,{method='GET',body,optional=false}={}) {
    const session=generation;
    if(!token) throw Error('Sign in to GitHub first.');
    let response;
    try {
      response=await request(API+path,{method,redirect:'error',cache:'no-store',credentials:'omit',
        headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28',
          ...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
    } catch {
      const error=new Error('GitHub could not be reached. Retry only after checking the current publication status.');
      error.uncertain=true;
      throw error;
    }
    if(session!==generation) throw Error('This GitHub session ended.');
    if(response.status===401) {
      signOut();
      throw Error('GitHub rejected this token. Sign in again; your draft remains local.');
    }
    if((response.status===403 && response.headers.get('x-ratelimit-remaining')==='0') || response.status===429) {
      throw Error('GitHub rate limit reached. Wait before retrying.');
    }
    if(optional && [403,404].includes(response.status)) return null;
    if(!response.ok) {
      const error=Error(response.status===403?'GitHub denied permission or a branch rule blocked the operation.':
        [409,422].includes(response.status)?'GitHub rejected the update. Recheck the branch head and branch rules.':
        'GitHub request failed ('+response.status+').');
      error.status=response.status;
      error.uncertain=response.status>=500;
      throw error;
    }
    try {return await response.json();}
    catch {throw Object.assign(Error('GitHub returned an invalid response.'),{uncertain:method==='PATCH'});}
  }
  const head=async()=>{
    const value=(await api(repo+'/git/ref/heads/'+ref)).object?.sha;
    if(!shaOK(value)) throw Error('GitHub returned an invalid branch head.');
    return value;
  };
  async function signIn(value) {
    signOut();
    token=String(value).trim();
    try {
      const account=await api('/user');
      if(!account?.login) throw Error('GitHub did not verify the account.');
      const repository=await api(repo);
      if(repository.full_name!=='jsinn003/delta-s-research' || repository.archived || repository.permissions?.push===false) {
        throw Error('The GitHub account lacks repository publishing access.');
      }
      const branchInfo=await api(repo+'/branches/'+ref);
      snapshot=await head();
      const rules=await api(repo+'/rules/branches/'+ref,{optional:true});
      const stored=receipt.read();
      if(stored && shaOK(stored.hash) && shaOK(stored.base) && Number.isInteger(stored.count)) pending=stored;
      authenticated=true;
      return {branch,protected:!!branchInfo.protected,rules:Array.isArray(rules) ? rules.map(rule=>rule.type) : null};
    } catch(error) {signOut();throw error;}
  }
  async function read(path,json=false,revision=snapshot) {
    if(!shaOK(revision)) throw Error('No verified GitHub snapshot is available.');
    const file=await api(repo+'/contents/'+pathPart(path)+'?ref='+revision);
    let content=file.content;
    if(!content && shaOK(file.sha)) content=(await api(repo+'/git/blobs/'+file.sha)).content;
    if(typeof content!=='string') throw Error('GitHub returned an unsupported file.');
    const text=new TextDecoder().decode(Uint8Array.from(atob(content.replace(/\s/g,'')),c=>c.charCodeAt(0)));
    return json?JSON.parse(text):text;
  }
  const result=({hash,count})=>({revision:hash,hash,count,link:'https://github.com/'+repository+'/commit/'+hash});
  async function recover() {
    if(!pending) return null;
    const actual=await head();
    if(actual===pending.hash) {
      const found=result(pending);receipt.write(null);pending=undefined;snapshot=actual;return found;
    }
    if(actual===pending.base) {
      receipt.write(null);
      pending=undefined;
      return null;
    }
    const comparison=await api(repo+'/compare/'+pending.hash+'...'+actual);
    if(comparison.status==='ahead'||comparison.status==='identical') {
      const found=result(pending);receipt.write(null);pending=undefined;snapshot=actual;return found;
    }
    throw Error('Publication outcome is uncertain and the remote branch changed. Verify the pending commit in GitHub before retrying.');
  }
  async function commit({revision,files,entry}) {
    if(!authenticated) throw Error('Sign in to GitHub first.');
    if(pending) throw Error('Verify the previous publication outcome before attempting another change.');
    progress('Preparing changes');
    if(await head()!==revision || revision!==snapshot) throw Error('The remote branch changed. Reload and compare your draft before publishing.');
    progress('Validating content');
    validateFiles(files,token,entry);
    await validate(files,{read,revision});
    if(files['content/catalog.json'] || files['content/organization.json']){
      const catalog=files['content/catalog.json']?JSON.parse(files['content/catalog.json']):await read('content/catalog.json',true);
      const config=files['content/organization.json']?JSON.parse(files['content/organization.json']):await read('content/organization.json',true);
      checkHighlights(config,catalog);
      const prior=await read('content/organization.json',true);
      for(const [path,number] of Object.entries(prior.announcementNumbers)) {
        if(config.announcementNumbers[path]!==number) throw Error('Existing announcement numbers are immutable.');
      }
      const numbers=Object.values(config.announcementNumbers).sort((a,b)=>a-b);
      if(numbers.some((number,index)=>number!==index+1)) throw Error('Announcement numbers must be unique and sequential.');
      for(const row of catalog) {
        if(row.groupId && !config.groups.some(group=>group.id===row.groupId)) throw Error('Invalid month group assignment.');
        if(row.category==='announcements' && (!row.number || config.announcementNumbers[row.path]!==row.number)) throw Error('Invalid announcement number.');
      }
    }
    const base=await api(repo+'/git/commits/'+revision);
    const tree=[];
    if(Object.keys(files).some(mediaPath)) progress('Uploading media');
    for(const [path,value] of Object.entries(files)) {
      const ref=value===null?null:await api(repo+'/git/blobs',{method:'POST',body:mediaPath(path)?
        {content:value.base64,encoding:'base64'}:{content:value,encoding:'utf-8'}});
      if(ref && !shaOK(ref.sha)) throw Error('Invalid blob returned by GitHub.');
      tree.push({path,mode:'100644',type:'blob',sha:ref?.sha ?? null});
    }
    progress('Creating commit');
    const nextTree=await api(repo+'/git/trees',{method:'POST',body:{base_tree:base.tree.sha,tree}});
    const next=await api(repo+'/git/commits',{method:'POST',body:{message:'CMS: '+entry.action+' '+entry.path,parents:[revision],tree:nextTree.sha}});
    if(!shaOK(next.sha)) throw Error('Invalid commit returned by GitHub.');
    if(await head()!==revision) throw Error('The remote branch changed before its reference was updated. No CMS commit was published.');
    progress('Updating branch');
    const attempt={hash:next.sha,count:tree.length,base:revision};
    receipt.write(attempt);
    pending=attempt;
    try {
      const updated=await api(repo+'/git/refs/heads/'+ref,{method:'PATCH',body:{sha:next.sha,force:false}});
      if(updated.object?.sha!==next.sha) throw Object.assign(Error('The branch update could not be confirmed.'),{uncertain:true});
      receipt.write(null);pending=undefined;snapshot=next.sha;
      return result(attempt);
    } catch(error) {
      if(!error.uncertain) {receipt.write(null);pending=undefined;throw error;}
      let check;
      try {check=await recover();} catch {throw Error('The update response was lost. Check the branch before retrying this publication.');}
      if(check) return check;
      throw Error('The update response was lost. The branch still points to the original commit. Retry from the saved draft.');
    }
  }
  let historyCache;
  async function state() {
    snapshot=await head();
    const revision=snapshot;
    if(historyCache?.revision===revision) return historyCache;
    const activity=await api(repo+'/commits?sha='+revision+'&per_page=100');
    const history=activity.flatMap(item=>{
      const [,action,path]=/^CMS: (published|restored|unpublished|deleted|organization|pin-changed) ([^\n]+)$/.exec(item.commit.message)||[];
      if(!path || (!articlePath(path) && !metadata.has(path))) return [];
      return [{action,path,sha:item.sha,date:item.commit.author.date,row:{title:path}}];
    }).reverse();
    historyCache={revision,history,deletedMedia:[]};
    return historyCache;
  }
  async function gitHistory(path,revision) {
    if(revision) return read(path,false,revision);
    const commits=await api(repo+'/commits?sha='+snapshot+'&path='+encodeURIComponent(path)+'&per_page=30');
    return commits.map(item=>({sha:item.sha,date:item.commit.author.date,label:item.commit.message.split('\n')[0]}));
  }
  return {signIn,signOut,read,state,commit,gitHistory,recover};
}
