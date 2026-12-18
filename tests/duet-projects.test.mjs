import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import projects from '../electron/duet-projects.cjs';

test('OpenDuet project migration isolates feeds and preserves the source journal', t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'project-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,'OpenDuet'));
  const source=path.join(root,'OpenDuet','journal.json');
  const journal=JSON.stringify({
    channels:['Alpha',{name:'Beta'}],
    messages:[{channel:'Alpha',text:'first'},{channel:'Beta',text:'private'},{thread:'worker',text:'work'}],
    threads:[{channel:'Alpha',id:'worker'}],tasks:[{channel:'Alpha',title:'test'}]
  });
  fs.writeFileSync(source,journal);
  const call=(action,name='Alpha',thread)=>projects({getPath:()=>root},{action,name,thread});
  assert.deepEqual(call('list').map(p=>p.name),['Alpha','Beta']);
  assert.deepEqual(call('feed').messages.map(m=>m.text),['first']);
  assert.equal(call('feed','Alpha','worker').messages[0].text,'work');
  assert.throws(()=>call('feed','Beta','worker'));
  assert.equal(call('feed','Beta').tasks.length,0);
  const update=(action,text)=>projects({getPath:()=>root},{action,name:'Alpha',text});
  const id=update('thread','New thread');
  assert.equal(call('feed','Alpha',id).threads.at(-1).title,'New thread');
  assert.throws(()=>call('feed','Beta',id));
  update('instructions','Keep it short');
  assert.equal(call('feed').instructions,'Keep it short');
  assert.equal(call('feed','Beta').instructions,'');
  call('create','Gamma');
  call('pin','Gamma');
  call('archive','Gamma');
  const stored=JSON.parse(fs.readFileSync(path.join(root,'Projects','projects.json')));
  assert.ok(stored.channels[2].pin&&stored.channels[2].archive);
  assert.equal(fs.readFileSync(source,'utf8'),journal);
});
