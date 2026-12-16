const fs=require('node:fs'), path=require('node:path');
const {randomUUID:uuid}=require('node:crypto');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
let data, root, file, agent;
const active=new Map();
function save(){
  fs.writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600});
  fs.renameSync(file+'.tmp',file);
}
function init(app){
  root=path.join(app.getPath('userData'),'Projects');
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  file=path.join(root,'projects.json');
  if(fs.existsSync(file)){data=JSON.parse(fs.readFileSync(file));return}
  const source=path.join(app.getPath('appData'),'OpenDuet','journal.json');
  const j=fs.existsSync(source)?JSON.parse(fs.readFileSync(source)):{};
  const channels=(j.channels||[]).map(c=>({name:c.name??c,id:'channel:'+(c.name??c)}));
  const scoped=m=>channels.some(c=>c.name===m.channel);
  const threads=(j.threads||[]).filter(scoped);
  data={channels,threads,tasks:(j.tasks||[]).filter(scoped),sessions:{},models:{},
    messages:(j.messages||[]).filter(m=>m.thread?threads.some(t=>t.id===m.thread):scoped(m))};
  save();
}
function post(name,thread,role,text,extra={}){
  const entry={id:uuid(),channel:name,thread,role,text,kind:'message',time:Date.now(),...extra};
  data.messages.push(entry);
  return entry;
}
function finish(e){
  const job=active.get(e.id);
  if(!job)return;
  const {name,thread}=job;
  if(e.type==='tool'){job.progress=e.name;return}
  if(!['error','result','cancelled'].includes(e.type))return;
  active.delete(e.id);
  if(e.session)data.sessions[thread||'channel:'+name]=e.session;
  if(e.error)post(name,thread,'error',e.error);
  const workers=[];
  for(const a of e.actions||[]){
    const task=data.tasks.find(t=>t.channel===name&&t.id===a.taskID);
    if(a.type==='make_task'&&!task)data.tasks.push({id:a.taskID,title:a.title,summary:a.text,channel:name,rootMessageID:a.rootMessageID,threadID:a.thread,status:'ready'});
    if(task&&['update_task','task_status'].includes(a.type)){
      if(a.status)task.status=a.status;
      if(a.title)task.title=a.title;
    }
    if(a.type==='start_thread_session'&&task&&!thread){
      task.threadID=a.thread;
      if(!data.threads.some(t=>t.id===a.thread))data.threads.push({id:a.thread,title:task.title,channel:name});
      workers.push(post(name,a.thread,'coordinator',a.instruction,{kind:'directive'}));
    }
    if(!thread&&['reply','post_message','post_widget'].includes(a.type)&&a.text)
      post(name,null,'coordinator',a.text,{id:a.messageID||uuid(),taskIDs:a.taskIDs});
  }
  if(e.text)post(name,thread,thread?'worker':'coordinator',e.text);
  save();
  for(const entry of workers)dispatch(entry);
}
function dispatch(entry){
  const id=entry.id,name=entry.channel,thread=entry.thread;
  const workspace=path.join(root,'workspaces',require('node:crypto').createHash('sha256').update(name).digest('hex'));
  fs.mkdirSync(workspace,{recursive:true,mode:0o700});
  if(!agent){
    const child=spawn(process.execPath,[path.join(fs.existsSync(path.join(process.resourcesPath||'', 'duet-agent'))?process.resourcesPath:path.resolve(__dirname,'../..'),'duet-agent','run.mjs')],{
      cwd:root,env:{...process.env,ELECTRON_RUN_AS_NODE:'1',DUET_DATA_DIR:root},stdio:['pipe','pipe','ignore']});
    agent=child;
    createInterface({input:child.stdout}).on('line',line=>{
      let event;
      try{event=JSON.parse(line)}catch{return}
      finish(event);
    });
    const failed=()=>{
      if(agent!==child)return;
      agent=null;
      for(const id of active.keys())finish({id,type:'error',error:'Claude Agent SDK stopped.'});
    };
    child.on('error',failed);child.on('close',failed);child.stdin.on('error',failed);
  }
  active.set(id,{name,thread});
  const scoped=m=>m.channel===name;
  const journal={channels:data.channels.filter(c=>c.name===name),messages:data.messages.filter(scoped),
    tasks:data.tasks.filter(scoped),threads:data.threads.filter(scoped),sessions:data.sessions,models:{},pending:[...active.keys()]};
  agent.stdin.write(JSON.stringify({type:'request',id,trigger:id,workspace,journal})+'\n');
}
module.exports=function projects(app,{action,name,text,thread=null}){
  if(!data)init(app);
  if(action==='list')return data.channels.map(c=>({...c,updated:data.messages.findLast(m=>m.channel===c.name)?.time??c.created}));
  if(typeof name!=='string'||!name.trim()||name.length>200)throw Error('Invalid project name');
  const project=data.channels.find(c=>c.name===name);
  if(action==='create'&&!project){data.channels.push({name,id:'channel:'+name,created:Date.now()});save();return true}
  if(!project)throw Error('Project not found');
  if(action==='pin'||action==='archive'){project[action]=!project[action];save();return true}
  const threads=data.threads.filter(t=>t.channel===name);
  if(thread&&!threads.some(t=>t.id===thread))throw Error('Thread not found');
  const busy=[...active.values()].find(j=>j.name===name&&j.thread===thread);
  if(action==='feed')return {messages:data.messages.filter(m=>thread?m.thread===thread:m.channel===name&&!m.thread),
    tasks:data.tasks.filter(t=>t.channel===name),threads,busy:busy?.progress||(busy?'Thinking…':null)};
  if(action==='send'&&!busy&&!project.archive&&typeof text==='string'&&text.trim()&&text.length<=100000){
    const entry=post(name,thread,'human',text);
    save();dispatch(entry);return true;
  }
  throw Error('Invalid command or duplicate project');
};
