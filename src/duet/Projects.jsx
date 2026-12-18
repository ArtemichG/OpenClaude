import React,{useState,useEffect,useRef} from 'react';
import {CdsIcon} from '../cds-core.mjs';
import {SourceWorkingLine} from '../source-working-line.jsx';
import {workingLineProps} from '../working-line-model.mjs';
import './projects.css';
const icon=name=><CdsIcon name={name} size="md"/>;
const request=(action,params={})=>window.desktop.call('duet-projects',{action,...params});
function Imported({message:m,select}){
  const parts=[];
  let rest=m.text;
  const marks=[...m.refs,...m.links.map(([label,url])=>({title:label.replace(/^\n/,''),url}))];
  while(rest){
    const mark=marks.filter(x=>x.title&&rest.includes(x.title)).sort((a,b)=>rest.indexOf(a.title)-rest.indexOf(b.title))[0];
    if(!mark){parts.push(rest);break}
    const start=rest.indexOf(mark.title);
    parts.push(rest.slice(0,start));
    parts.push(mark.id?<a key={parts.length} href="#thread" className="dp-ref" onClick={e=>{e.preventDefault();select(mark.id)}}>{icon('CheckCircle')}{mark.title}</a>:
      /^https:\/\//.test(mark.url)?<a key={parts.length} className="dp-ref" href={mark.url} target="_blank" rel="noreferrer">{icon('File')}{mark.title}</a>:mark.title);
    rest=rest.slice(start+mark.title.length);
  }
  return <div lang={/\p{Script=Cyrillic}/u.test(m.text)?"ru":"en"} className={'dp-text '+(m.role==='human'?'dp-human':m.role==='system'?'dp-system':'')}>{parts}</div>
}

const date=t=>t?new Date(t).toLocaleDateString("en-US",{month:"short",day:"numeric"}):"";
function ProjectWorking({busy,open}){
  const line=workingLineProps({visible:true,phase:busy.stopping?'stopping':'running'},{
    elapsed:Math.floor((Date.now()-busy.start)/1000),waiting:busy.progress?'tools':'model',
    toolLabel:busy.progress,toolLabelSince:busy.since,
    runningTaskCount:busy.tasks,onToggleTasksPane:open
  });
  return <div className="source-transcript-status source-working dp-working" data-working-row="">
    <SourceWorkingLine line={{...line,turnStartTime:busy.start,markStandalone:true}}/>
  </div>
}
function Feed({renderComposer,bindProject,toggleSidebar,project,back,Markdown}){
  const {name}=project;
  const [thread,setThread]=useState(null),[feed,setFeed]=useState({messages:[],tasks:[],threads:[]});
  const [drafts,setDrafts]=useState({}),[closed,collapse]=useState(false),[panel,setPanel]=useState(()=>innerWidth>=900),[error,setError]=useState(''),[sending,setSending]=useState(false);
  const [view,show]=useState('Threads'),[wide,expand]=useState(false),[search,filter]=useState(''),[resolved,toggleResolved]=useState(false);
  const list=useRef(),follow=useRef(true);
  const draft=drafts[thread]||'';
  const change=value=>setDrafts(d=>({...d,[thread]:typeof value==='function'?value(d[thread]||''):value}));
  const scope=JSON.stringify([name,thread]);
  React.useLayoutEffect(()=>bindProject(scope,change),[scope,bindProject]);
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
  useEffect(()=>{if(follow.current)list.current.scrollTop=list.current.scrollHeight},[feed.messages.length,feed.busy,panel,wide]);
  async function send(options){
    if(sending)return false;
    setSending(true);setError('');
    try{
      await request('send',{name,thread,...options});
      setDrafts(d=>d[thread]===draft?{...d,[thread]:''}:d);
      follow.current=true;
      return true;
    }
    catch(e){setError(e.message)}finally{setSending(false)}
  }
  const taskRow=t=><button className="dp-task" key={t.id} disabled={!t.threadID} onClick={()=>{setThread(t.threadID);setPanel(false)}}>▢　{t.title}</button>;
  const select=id=>{follow.current=true;setThread(id);if(innerWidth<820)setPanel(false)};
  const threads=feed.threads.filter(t=>(t.title||'Thread').toLowerCase().includes(search.toLowerCase()));
  const artifacts=Array.from(new Map(feed.messages.flatMap(m=>m.links||[]).filter(([label,url])=>label.startsWith('')&&url.startsWith('https://')).map(([label,url])=>[url,label.slice(2)])));
  const [newThread,editThread]=useState(null);
  const context=view==='Context';
  return <div className={'dp-feed'+(panel?' with-panel':'')+(wide&&panel?' expanded':'')}>
    <div className="dp-chat">
    <header><button className="dp-home" aria-label="Toggle sidebar" onClick={toggleSidebar}>{icon("Sidebar")}</button><button onClick={()=>thread?setThread(null):back()} aria-label="Back to projects">{icon(thread?'ArrowLeft':'Goal')}</button>
      <span>{thread?feed.threads.find(t=>t.id===thread)?.title:name}</span>
      <button aria-label="Project options" onClick={()=>{setPanel(true);show('Context')}}>{icon('DotsHorizontal')}</button>
      <button style={{marginLeft:'auto'}} aria-label="Threads" onClick={()=>{setPanel(true);show('Threads')}}>{icon('Bullhorn')}</button>
      <button aria-label="Project context" onClick={()=>{setPanel(true);show('Context')}}>{icon('Settings')}</button>
      {!panel&&<button aria-label="Show side panel" onClick={()=>setPanel(true)}>{icon('SidebarRight')}</button>}</header>
    <div className="dp-scroll" ref={list} onScroll={e=>{const n=e.currentTarget;follow.current=n.scrollHeight-n.scrollTop-n.clientHeight<60}}>
      {!feed.messages.length&&<div className="dp-empty">No messages yet</div>}
      {feed.messages.map(m=><article key={m.id} title={new Date(m.time).toLocaleString()}>
        {m.separator&&<div className="dp-day">{m.separator}</div>}
        {m.source?<Imported message={m} select={select}/>:m.role==='human'?<div className="dp-human">{m.text}</div>:m.role==='error'?<div role="alert">⚠ {m.text}</div>:<Markdown text={m.text||''} sessionKey={project.id} itemId={m.id}/>}
        {m.reaction&&<div className="dp-reaction">{m.reaction} 1</div>}
        {!thread&&feed.tasks.filter(t=>m.taskIDs?.includes(t.id)||t.rootMessageID===m.id&&!feed.messages.some(p=>p.taskIDs?.includes(t.id))).map(taskRow)}
      </article>)}
      {feed.busy&&<ProjectWorking busy={feed.busy} open={()=>{show('Threads');setPanel(true)}}/>}
    </div>
    {error&&<div role="alert">{error}</div>}
    {!project.archive&&<div className="dp-composer" key={scope}>{renderComposer({projectFeed:{
      scope,draft,change,send,sending,feed,stop:()=>request('stop',{name,thread}).catch(e=>setError(e.message))
    }})}</div>}
    </div>
    {panel&&<aside>
      <header>{['Threads','Context'].map(v=><button key={v} role="tab" aria-selected={view===v} onClick={()=>{show(v);filter('')}}>{v}</button>)}
      <button aria-label="Switch panel" onClick={()=>{show(context?'Threads':'Context');filter('')}}>{icon('CaretDown')}</button>
      <button aria-label="New thread" disabled={!!project.archive} onClick={()=>{show('Threads');editThread('')}}>{icon('Add')}</button>
      <button style={{marginLeft:'auto'}} aria-label="Expand panel" onClick={()=>expand(!wide)}>{icon('Expand')}</button>
      <button aria-label="Hide side panel" onClick={()=>{setPanel(false);expand(false)}}>{icon('SidebarRight')}</button></header>
      <div className="dp-search">{icon('Search')}<input placeholder={context?'All files':'Search threads'} value={search} onChange={e=>filter(e.target.value)}/><button aria-label="Toggle resolved threads" hidden={context} onClick={()=>toggleResolved(!resolved)}>{icon("Filter")}</button></div>
      <div className="dp-side-body">
      {!context&&newThread!==null&&<form onSubmit={async e=>{
        e.preventDefault();
        if(!newThread.trim())return;
        try{const id=await request('thread',{name,text:newThread.trim()});editThread(null);filter('');collapse(false);select(id)}
        catch(e){setError(e.message)}
      }}><input autoFocus placeholder="Thread name" maxLength={200} value={newThread} onChange={e=>editThread(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')editThread(null)}}/><button type="submit">Create</button></form>}
      {context?<><strong>Instructions</strong><textarea aria-label="Project instructions" placeholder="Add instructions" key={name+String(feed.instructions!==undefined)} defaultValue={feed.instructions} onBlur={e=>request('instructions',{name,text:e.target.value}).catch(e=>setError(e.message))}/>
        <div className="dp-meta">Name <span>Edited ↓</span></div>
        {feed.files?.filter(f=>f.name.toLowerCase().includes(search.toLowerCase())).map(f=><div className="dp-meta" key={f.name}>{icon(f.folder?'Folder':'File')}{f.name}<span>{date(f.time)}</span></div>)}</>:
        <>{!!artifacts.length&&<details open><summary>Artifacts</summary><div className="dp-artifacts">{artifacts.map(([url,label])=><a key={url} href={url} target="_blank" rel="noreferrer">{icon('File')}<span>{label}</span></a>)}</div></details>}{feed.tasks.map(taskRow)}
        {['Idle','Resolved'].map(label=>{
          const items=threads.filter(t=>(t.status==='resolved')===(label==='Resolved'));
          const open=label==='Idle'?!closed:resolved||!!search;
          return !!items.length&&<React.Fragment key={label}><button className="dp-group" onClick={()=>label==='Idle'?collapse(!closed):toggleResolved(!resolved)}>{label} · {items.length} {icon(open?'CaretDown':'CaretRight')}</button>
          {open&&items.map(t=><button className="dp-thread" key={t.id} onClick={()=>select(t.id)}>{icon(t.status==='resolved'?'CheckCircle':'Spinner')}<span>{t.title}</span><small>{date(t.time)}</small></button>)}</React.Fragment>
        })}</>}
      </div>
    </aside>}
  </div>
}
export function Projects({toggleSidebar,Markdown,renderComposer,bindProject}){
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
    {project?<Feed renderComposer={renderComposer} bindProject={bindProject} toggleSidebar={toggleSidebar} project={project} back={()=>open(null)} Markdown={Markdown}/>:<div className="dp-index">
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
