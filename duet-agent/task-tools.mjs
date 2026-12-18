import {randomUUID} from 'node:crypto'
import {tool} from '@anthropic-ai/claude-agent-sdk'
import {z} from 'zod'

export function taskTools({j,channel,channels,input,thread,tools,actions,text,ok}) {
  const tasks = (j.tasks ?? []).filter(t=>!t.isDemo && t.group!=='Chat').map(t=>({...t}))
  const posts = j.messages.filter(m=>!m.thread && (m.channel??null)===channel && (!m.kind || ['message','widget'].includes(m.kind)))
  const local = t => (t.channel??null)===channel
  const address = t => local(t) ? t.id : channels.find(c=>c.name===(t.channel??null))?.id+'/'+t.id
  const resolve = id => tasks.find(t=>address(t)===id)
  const fail = msg => ({...ok(msg),isError:true})
  const uuid = () => randomUUID().toUpperCase()
  const row = t => ({task_id:address(t),task_link:"openclaude://task/"+address(t).split("/").map(encodeURIComponent).join("/"),title:t.title,thread_id:t.threadID,status:t.status})
  const task_ids = z.array(z.string()).optional()
  for (const name of thread ? ['reply','post_message'] : ['reply','post_message','post_widget']) {
    const widget = name==='post_widget'
    tools.push(tool(name,widget ? 'Post a text card with a title and optional task links.' :
      'Publish here. Supply up to three relevant task_ids from tasks_page, most important first.',
      {text,...(thread ? {} : {task_ids}),...(widget ? {widget:z.string().optional(),title:z.string().optional()} : {})},
      async a=>{
        const ids = [...new Set((a.task_ids??[]).map(resolve).filter(Boolean).map(t=>t.id))].slice(0,3)
        const messageID = uuid()
        actions.push({type:name,messageID,text:a.text,title:a.title??a.widget,taskIDs:a.task_ids ? ids : undefined})
        posts.push({id:messageID,role:'coordinator'})
        return ok(JSON.stringify({message_id:messageID,linked:ids.length}))
      }))
  }
  const outcome = z.enum(['idle','needs_input','ready_for_review','blocked','done','failed'])
  if (thread) {
    const owner = tasks.find(t=>local(t) && t.threadID===thread)
    if (owner) tools.push(tool('task_status','Set the outcome of this task only. Done leaves it open for user closure.',{
      status:outcome
    },async ({status})=>{
      actions.push({type:'task_status',taskID:owner.id,status})
      return ok(status)
    }))
    return
  }
  tools.push(tool('tasks_page','Read tasks, make a task originating from a user message, or update title and status by item_id. Only users close tasks. Pause and resume are execution controls. Read another channel by list_project_id.',{
    action:z.enum(['read','make','update']),title:z.string().trim().min(1).optional(),description:z.string().optional(),
    status:outcome.or(z.enum(['ready','active'])).optional(),
    item_id:z.string().optional(),message_id:z.string().optional(),ask_message_id:z.string().optional(),list_project_id:z.string().optional()
  },async a=>{
    const scope = a.list_project_id ? channels.find(c=>c.id===a.list_project_id) : channels.find(c=>c.name===channel)
    if (!scope) return fail('Unknown channel')
    if (a.status && a.action!=='update') return fail('Status requires update')
    if (a.action==='read') return ok(JSON.stringify(tasks.filter(t=>(t.channel??null)===scope.name).map(row)))
    if (scope.name!==channel) return fail('Edit tasks in their own channel')
    if (a.ask_message_id && !posts.some(m=>m.id===a.ask_message_id && m.role==='coordinator')) return fail('Unknown question')
    if (a.action==='update') {
      const t = resolve(a.item_id)
      if (!t || !local(t)) return fail('Unknown task')
      if (a.status) {
        if (t.status==='resolved') return fail('Task closed by user')
        if (t.threadID && (j.pending??[]).some(id=>j.messages.some(m=>m.id===id && m.thread===t.threadID))) return fail('Worker execution pending')
        t.status=a.status
      }
      if (a.title) t.title=a.title
      actions.push({type:'update_task',taskID:t.id,status:a.status,title:a.title,askID:a.ask_message_id})
      return ok(JSON.stringify(row(t)))
    }
    const parent = a.message_id ?? (input.role==='human' ? input.id : undefined)
    if (!a.title || (parent && !posts.some(m=>m.id===parent && m.role==='human'))) return fail('Provide a title and valid user message')
    const t={id:uuid(),threadID:uuid(),title:a.title,channel,status:'ready'}
    tasks.push(t)
    actions.push({type:'make_task',taskID:t.id,thread:t.threadID,title:t.title,text:a.description,rootMessageID:parent,askID:a.ask_message_id})
    return ok(JSON.stringify(row(t)))
  }))
  if (input.kind==='report') return
  tools.push(tool('start_thread_session','Start or continue a task worker. Use the task_id returned by tasks_page.',{
    task_id:z.string().min(1),instructions:z.string().trim().min(1),
    project_post_id:z.never().optional()
  },async a=>{
    const task = resolve(a.task_id)
    if (!task || !local(task) || a.project_post_id !== undefined) return fail('Expected a local task without a post anchor')
    const id = task.threadID ??= uuid()
    actions.push({type:'start_thread_session',taskID:task.id,thread:id,instruction:a.instructions})
    return ok(JSON.stringify({thread_id:id}))
  }))
}
