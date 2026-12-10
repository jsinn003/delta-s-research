import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { connect } from 'node:net';
import { readFile, readdir, stat } from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const port=8769;
const origin='http://127.0.0.1:'+port;
const server=spawn('python3',['-B','local_server.py',String(port),'--test'],{cwd:root,stdio:['ignore','pipe','pipe']});
let logs='';
server.stderr.on('data',data=>{logs+=data;});
function request(bytes) {
  return new Promise((resolve,reject)=>{
    const socket=connect(port,'127.0.0.1',()=>socket.end(bytes));
    socket.setTimeout(3000,()=>socket.destroy(new Error('request timeout')));
    socket.on('error',reject);
    let response='';
    socket.on('data',data=>{response+=data;});
    socket.on('end',()=>resolve(response));
  });
}
await once(server.stdout,'data');
try {
  // A TLS record sent to the HTTP parser, followed by independent malformed request lines.
  assert.doesNotMatch(await request(Buffer.from([22,3,1,0,6,1,0,0,2,3,3,13,10])),/200 OK/);
  assert.doesNotMatch(await request('not-a-request\r\n\r\n'),/200 OK/);
  assert.match(await request('GET / HTTP/9.0\r\n\r\n'),/505/);
  const response=await fetch(origin+'/admin/');
  assert.equal(response.status,200);
  assert.match(response.headers.get('Content-Security-Policy'),/form-action 'none'/);
  assert.match(logs,/"GET \/admin\/ HTTP\/1\.1" 200/);
  assert.doesNotMatch(logs,/Traceback|AttributeError|Exception occurred/);
  const ico=Buffer.from(await (await fetch(origin+'/favicon.ico')).arrayBuffer());
  assert.deepEqual([0,1,2].map(i=>[ico[6+i*16],ico[7+i*16]]),[[16,16],[32,32],[48,48]]);
  for (const [name,size] of [['favicon-16x16',16],['favicon-32x32',32],['apple-touch-icon',180],['icon-192',192],['icon-512',512]]) {
    const asset=await fetch(origin+'/assets/'+name+'.png');
    assert.equal(asset.status,200);
    const data=Buffer.from(await asset.arrayBuffer());
    assert.equal(data.readUInt32BE(16),size);
    assert.equal(data.readUInt32BE(20),size);
  }
  for(const dir of ['','research/','insights/','lessons/','announcements/','admin/']) {
    const names=(await readdir(new URL(dir,root))).filter(name=>/\.html(?:\.txt)?$/.test(name));
    for (const name of names) {
      const source=await readFile(new URL(dir+name,root),'utf8');
      const paths=[...source.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)];
      assert.equal(paths.length,4,dir+name);
      const page=new URL(name.endsWith('.txt')?'research/example.html':dir+name,origin);
      for (const [,href] of paths) await stat(new URL(new URL(href,page).pathname.slice(1),root));
    }
  }
  console.log('Malformed HTTP/TLS handling and recovery, safety headers, ICO/PNG dimensions and all page/template references');
} finally {server.kill();}
