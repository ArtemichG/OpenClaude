import React,{useState,useEffect,useRef} from 'react';
import {CdsIcon} from '../cds-core.mjs';
import './projects.css';
const icon=name=><CdsIcon name={name} size="md"/>;
const request=(action,params={})=>window.desktop.call('duet-projects',{action,...params});
function Feed({project,back,Markdown}){
  const {name}=project;
  const [thread,setThread]=useState(null),[feed,setFeed]=useState({messages:[],tasks:[],threads:[]});
  const [drafts,setDrafts]=useState({}),[panel,setPanel]=useState(false),[error,setError]=useState(''),[sending,setSending]=useState(false);
  const list=useRef(),follow=useRef(true);
  const draft=drafts[thread]||'';
  const change=value=>setDrafts(d=>({...d,[thread]:value}));
  useEffect(()=>{
    let live=true,timer;
    follow.current=true;
    setFeed({messages:[],tasks:[],threads:[]});
    async function refresh(){
      try{const result=await request('feed',{name,thread});if(live)setFeed(result)}
      catch(e){if(live)setError(e.message)}
      if(live)timer=setTimeout(refresh,650);
    }
    refresh();
    return ()=>{live=false;clearTimeout(timer)};
  },[name,thread]);
  useEffect(()=>{if(follow.current)list.current.scrollTop=list.current.scrollHeight},[feed.messages.length,feed.busy]);
  async function send(){
    if(!draft.trim()||feed.busy||sending)return;
    setSending(true);setError('');
    try{await request('send',{name,thread,text:draft});change('');follow.current=true}
    catch(e){setError(e.message)}finally{setSending(false)}
  }
  const taskRow=t=><button className="dp-task" key={t.id} disabled={!t.threadID} onClick={()=>{setThread(t.threadID);setPanel(false)}}>▢　{t.title}</button>;
  return <div className="dp-feed">
    <header><button onClick={()=>thread?setThread(null):back()} aria-label="Back to projects">‹</button>{icon('Folder')}{name}
      {thread&&' / '+(feed.threads.find(t=>t.id===thread)?.title||'Thread')}
      <button style={{marginLeft:'auto'}} aria-label="Tasks and threads" onClick={()=>setPanel(!panel)}>{icon('SidebarRight')}</button></header>
    <div className="dp-scroll" ref={list} onScroll={e=>{const n=e.currentTarget;follow.current=n.scrollHeight-n.scrollTop-n.clientHeight<60}}>
      {!feed.messages.length&&<div className="dp-empty">No messages yet</div>}
      {feed.messages.map(m=><article key={m.id}>
        {m.role==='human'?<div className="dp-human">{m.text}</div>:m.role==='error'?<div role="alert">⚠ {m.text}</div>:<Markdown text={m.text||''} sessionKey={project.id} itemId={m.id}/>}
        {!thread&&feed.tasks.filter(t=>m.taskIDs?.includes(t.id)||t.rootMessageID===m.id&&!feed.messages.some(p=>p.taskIDs?.includes(t.id))).map(taskRow)}
      </article>)}
      {feed.busy&&<article>{feed.busy}</article>}
    </div>
    {panel&&<aside><strong>Tasks</strong>{feed.tasks.map(taskRow)}<strong>Threads</strong>{feed.threads.map(t=><button key={t.id} onClick={()=>{setThread(t.id);setPanel(false)}}>{t.title}</button>)}</aside>}
    {error&&<div role="alert">{error}</div>}
    {!project.archive&&<footer><textarea aria-label="Message" placeholder="Reply…" value={draft} onChange={e=>change(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/><button aria-label="Send" disabled={!draft.trim()||sending||!!feed.busy} onClick={send}>↵</button></footer>}
  </div>
}
export function Projects({Markdown}){
  const [rows,setRows]=useState([]),[project,open]=useState(null),[archived,archive]=useState(false),[query,search]=useState(null);
  const [menu,toggle]=useState(null),[sort,order]=useState('Last updated'),[name,edit]=useState(null),[error,fail]=useState('');
  async function load(action='list',name){
    try{fail('');if(action!=='list')await request(action,{name});const list=await request('list');setRows(list);
      if(action==='create'){edit(null);open(list.find(c=>c.name===name))}
    }catch(e){fail(e.message)}
  }
  useEffect(()=>{load()},[project]);
  const filtered=rows.filter(c=>!!c.archive===archived&&c.name.toLowerCase().includes((query||'').toLowerCase())).sort((a,b)=>Number(!!b.pin)-Number(!!a.pin)||(sort==='Alphabetical'?a.name.localeCompare(b.name):sort==='Date created'?rows.indexOf(b)-rows.indexOf(a):(b.updated||0)-(a.updated||0)));
  return <section className="dp" onKeyDown={e=>{if(e.key==='Escape'){toggle(null);edit(null);search(null)}}} onClick={()=>toggle(null)}>
    {project?<Feed project={project} back={()=>open(null)} Markdown={Markdown}/>:<div className="dp-index">
      <header>Projects<button className="dp-new" onClick={()=>edit('')}>New project</button></header>
      <nav>{['Your projects','Archived'].map((t,i)=><button key={t} role="tab" aria-selected={archived===!!i} onClick={()=>archive(!!i)}>{t}</button>)}
      <button aria-label="Search projects" style={{marginLeft:'auto'}} onClick={()=>search(query===null?'':null)}>{icon('Search')}</button>
      <button aria-label="Sort projects" onClick={e=>{e.stopPropagation();toggle(menu==='sort'?null:'sort')}}>{icon('Sort')}</button>
      {menu==='sort'&&<div className="dp-menu">{['Last updated','Date created','Alphabetical'].map(s=><button key={s} onClick={()=>order(s)}>{s}{sort===s?' ✓':''}</button>)}</div>}</nav>
      {query!==null&&<input autoFocus placeholder="Search projects..." value={query} onChange={e=>search(e.target.value)}/>}
      {name!==null&&<form onSubmit={e=>{e.preventDefault();load('create',name.trim())}}><input autoFocus required maxLength={200} placeholder="Project name" value={name} onChange={e=>edit(e.target.value)}/><button type="button" onClick={()=>edit(null)}>Cancel</button><button disabled={!name.trim()}>Create project</button></form>}
      {error&&<p role="alert">{error}</p>}
      {filtered.map(c=><div className="dp-row" key={c.id}><button className="dp-open" onClick={()=>open(c)}><span>{icon('Folder')}</span><div>{c.name}<small>{c.updated?new Date(c.updated).toLocaleDateString('en-US',{month:'short',day:'numeric'}):'Personal'}{archived&&' · Archived'}</small></div></button>
      <button aria-label={'More options for '+c.name} onClick={e=>{e.stopPropagation();toggle(menu===c.id?null:c.id)}}>•••</button>
      {!archived&&<button aria-label={'Pin project, '+c.name} aria-pressed={!!c.pin} onClick={()=>load('pin',c.name)}>{icon(c.pin?'PinFilled':'Pin')}</button>}
      {menu===c.id&&<div className="dp-menu"><button onClick={()=>load('archive',c.name)}>{archived?'Unarchive':'Archive'}</button></div>}</div>)}
      {!filtered.length&&!error&&<p>{query?'No projects found':archived?'No archived projects':'No projects yet'}</p>}
    </div>}
  </section>
}
