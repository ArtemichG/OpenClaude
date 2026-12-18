import {readFileSync} from 'node:fs'
import {taskTools} from './task-tools.mjs'
import {query,tool,createSdkMcpServer} from '@anthropic-ai/claude-agent-sdk'
import {z} from 'zod'
import {fileURLToPath} from 'node:url'
import {channelMemory,migrateGlobalMemory} from './memory.mjs'
import readline from 'node:readline'

const VERSION = 1
const cwd = process.cwd()
let sink = event => process.stdout.write(JSON.stringify(event)+'\n')
export function attach(listener) { sink = listener }
const emit = obj => sink({v:VERSION,ts:Date.now(),...obj})
const log = (...a) => console.error(...a)

let sessions = {}            // key -> SDK session id (adopted + returned)
let busy = new Set()         // keys with an in-flight query
let queues = new Map()       // key -> queued requests (runner-side, sequential per key)
let live = new Map()         // key -> Query handle (for interrupt)

const ENDPOINT_KEYS = ['ANTHROPIC_AUTH_TOKEN','ANTHROPIC_BASE_URL','ANTHROPIC_API_KEY','ANTHROPIC_DEFAULT_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL','ANTHROPIC_DEFAULT_SONNET_MODEL','ANTHROPIC_DEFAULT_OPUS_MODEL',
  'CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST','CLAUDE_CODE_HOST_AUTH_ENV_VAR','CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH','CLAUDE_CODE_ENTRYPOINT']

function commandRows(rows, terminal) {
  const names = new Map()
  for (const c of rows) {
    if (!c.name || terminal.has(c.name) || /[\s/]/u.test(c.name) || c.name.startsWith('__')) continue
    if (!names.has(c.name) || c.builtin)
      names.set(c.name, {name:c.name, detail:(c.menuDescription || c.description || '').slice(0,300), hint:c.argumentHint || ''})
  }
  return [...names.values()]
}

// Summary uses the SDK's latest usage and local estimates without token-count API calls.
async function contextSummary(q) {
  let timer
  try {
    const stats = await Promise.race([
      q.getContextUsage({detail:'summary'}),
      new Promise(resolve => { timer = setTimeout(resolve, 3000) })
    ])
    if (stats?.maxTokens > 0 && stats.totalTokens > 0)
      return {used:Math.round(stats.totalTokens),limit:Math.round(stats.maxTokens)}
  } catch { /* Older SDKs and completed queries can lack this control channel. */ }
  finally { clearTimeout(timer) }
}

// Read initialization metadata only. Never yield a user turn or save a transcript.
export async function inspectCommands({key, session, profile, workspace, model}) {
  const controller = new AbortController()
  const timer = setTimeout(()=>controller.abort(), 15000)
  let release, q
  const wait = new Promise(resolve=>{ release=resolve })
  try {
    const env = {...process.env, CLAUDE_CONFIG_DIR:profile, ENABLE_TOOL_SEARCH:'false'}
    q = query({prompt:(async function*(){ await wait })(),options:{
      env, cwd:workspace, resume:session, persistSession:false, abortController:controller,
      ...(model ? {model} : {})
    }})
    const rows = await q.supportedCommands()
    // Initialization metadata omits terminal_slash_commands until a turn starts.
    const terminal = new Set(['doctor','color','focus','reload-plugins'])
    return {type:'catalog',key,session,commands:commandRows(rows,terminal),context:await contextSummary(q)}
  } catch {
    return {type:'catalog',key,session}
  } finally {
    clearTimeout(timer)
    release()
    q?.close()
  }
}

export function handleRequest({id, journal:j, trigger, replaceSession, workspace = cwd, profile, directModel, openRouterKey, omniKey}) {
  const input = j.messages.find(m => m.id === trigger)
  if (!input) { emit({type:'error', id, error:'Unknown trigger'}); return }
  const thread = input.thread || null
  const channel = input.channel ?? null
  const key = thread || (channel === null ? 'coordinator' : 'channel:' + channel)
  const code = key.startsWith('code:')
  if (code && (replaceSession || !j.sessions[key] || key !== 'code:' + j.sessions[key])) {
    emit({type:'error',id,key,error:'Claude Code session is unavailable'})
    return
  }
  // Keep independent Code conversations out of channel history and tools.
  j.messages = j.messages.filter(m => code ? m.id === trigger : !m.thread?.startsWith('code:'))
  const channels = [{id:'global',name:null,type:'global'},...j.channels.map(c => typeof c === 'string' ? {id:'channel:'+c,name:c} : c)]
  const local = m => (m.channel ?? null) === channel
  const visible = m => !['report','directive','handoff'].includes(m.kind)
  const target = channels.find(c => c.name === channel)
  const text = z.string().trim().min(1).max(64000)
  if (busy.has(key)) {
    if (!queues.has(key)) queues.set(key, [])
    queues.get(key).push({id, journal:j, trigger, replaceSession, workspace, profile, directModel, openRouterKey, omniKey})
    emit({type:'queued', id, key, thread, position: queues.get(key).length})
    return
  }
  if (replaceSession) delete sessions[key]
  const session = replaceSession ? undefined : (sessions[key] || j.sessions[key])
  busy.add(key)

  const actions = []
  j.messages = j.messages.filter(m => m.id === trigger || !j.pending?.includes(m.id))
  const ok = text => ({content:[{type:'text', text}]})
  const tools = []
  const todoList = z.array(z.object({
    content:z.string().trim().min(1).max(500),
    status:z.enum(['pending','in_progress','completed'])
  })).max(100)
  const publishTodos = todos => emit({type:'todos', id, key, todos})
  if (thread) tools.push(tool('todos','Replace the visible thread checklist with all steps, including completed ones. An empty list clears it.',{todos:todoList},async ({todos}) => {
    publishTodos(todos)
    return ok('Checklist updated')
  }))
  taskTools({j,channel,channels,input,thread,tools,actions,text,ok})
  tools.push(tool('list_channels','List channel IDs and names.',{},async () => ok(JSON.stringify(channels))))
  tools.push(tool('fetch_channel_timeline','Read the latest public messages in a channel.',{channel:z.string()},async a => {
    const c = channels.find(x => x.id === a.channel)
    if (!c) return {...ok('Unknown channel'),isError:true}
    return ok(JSON.stringify(j.messages.filter(m => !m.thread && visible(m) && (m.channel ?? null) === c.name)
      .slice(-20).map(({role,text,id})=>({role,text,id}))).slice(-40000))
  }))
  if (!thread && (input.depth ?? 0) < 4) {
    tools.push(tool('message_channel','Privately contact another coordinator by channel ID.',{channel:z.string(),text},async a => {
      if (!channels.some(c => c.id === a.channel && c.name !== channel)) return {...ok('Unknown destination'),isError:true}
      actions.push({type:'handoff',...a})
      return ok('Queued')
    }))
  }
  tools.push(tool('history','Read earlier journal entries, newest page first. Offset counts from end.',{thread:z.string().optional(), offset:z.number().int().nonnegative()}, async a => {
    const filterThread = thread || a.thread || null
    const list = j.messages.filter(m => local(m) && (m.thread || null) === (filterThread || null))
    const end = Math.max(0, list.length - a.offset)
    return ok(JSON.stringify(list.slice(Math.max(0, end-10), end)).slice(0,40000))
  }))
  let shared, instructions, goal
  if (!code && process.env.DUET_DATA_DIR && target) {
    try {
      migrateGlobalMemory(process.env.DUET_DATA_DIR,j.memory)
      ;({instructions,goal,...shared} = channelMemory(process.env.DUET_DATA_DIR,channels,target.id,tools))
    }
    catch { busy.delete(key); emit({type:'error',id,key,error:'Channel workspace unavailable'}); return }
  }
  if (target?.instructions !== undefined) instructions = target.instructions
  const server = createSdkMcpServer({name:'duet', tools})
  const current = j.threads.find(t => t.id === thread)
  const owner = (j.tasks ?? []).find(t => local(t) && t.threadID && t.threadID === (thread || input.link))
  const origin = thread && owner && j.messages.find(m => local(m) && !m.thread && m.role==='human' && m.id===owner.rootMessageID)
  const context = j.messages.filter(m => local(m) && m.id !== trigger && ((m.thread || null) === (thread || null) || (!owner && m.id === current?.parent)))
  const history = context.slice(session ? -5 : -100).map(({id:mid, kind, role, text}) => JSON.stringify({id:mid, kind, role, text})).join('\n').slice(-60000)
  const envelope = JSON.stringify({channel:target, threads: thread ? [current] : j.threads.filter(local).map(({todos,...summary}) => summary),
    task_id:owner?.id, original_request:origin ? {id:origin.id,text:origin.text,files:origin.files} : undefined,
    shared, memory: shared || session || channel !== null ? undefined : j.memory, history, incoming: input})
  const direct = input.role === 'human' && (input.kind ?? 'message') === 'message'
  const commandName = direct && input.text?.match(/^\/([^\s/]+)(?=\s|$)/u)?.[1]
  const catalog = j.commandCatalogs?.[key]
  const isCommand = !!session && catalog?.session === session &&
    catalog.commands.some(c => c.name === commandName)
  const prompt = code ? [input.text, ...(input.files ?? [])].join('\n') : isCommand ? input.text : envelope
  const systemPrompt = readFileSync(new URL(thread ? './thread.md' : './coordinator.md', import.meta.url), 'utf8').trim()
    .replaceAll('{{CHANNEL_FILES}}', () => shared?.files ?? workspace)
    .replaceAll('{{WORKING_DIRECTORY}}', () => workspace)
    + (goal ? '\n\n## Channel goal\n' + goal : '')
    + (instructions ? '\n\n## Channel instructions\n' + instructions : '')
  const sdkEnv = {...process.env, ENABLE_TOOL_SEARCH:'false'}
  if (openRouterKey || omniKey) {
    for (const name of ENDPOINT_KEYS) delete sdkEnv[name]
    sdkEnv.ANTHROPIC_BASE_URL = openRouterKey ? 'https://openrouter.ai/api' : 'http://127.0.0.1:20128'
    sdkEnv.ANTHROPIC_AUTH_TOKEN = openRouterKey || omniKey
  }
  if (sdkEnv.ANTHROPIC_AUTH_TOKEN && sdkEnv.ANTHROPIC_BASE_URL) {
    // Host owns authentication. Otherwise Claude Code may add a conflicting
    // x-api-key from the user's apiKeyHelper alongside our Bearer token.
    sdkEnv.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST = '1'
  }
  if (!sdkEnv.ANTHROPIC_API_KEY) delete sdkEnv.ANTHROPIC_API_KEY
  // Never let the CLI silently select a different endpoint from user settings.
  const model = openRouterKey ? directModel : (input.requestedModel ?? j.models?.[key]) || process.env.ANTHROPIC_MODEL || process.env.DUET_MODEL ||
    process.env.ANTHROPIC_DEFAULT_MODEL || (omniKey ? "claude-opus-5-5" : undefined)
  if (model) sdkEnv.ANTHROPIC_MODEL = model
  else delete sdkEnv.ANTHROPIC_MODEL
  if (profile) sdkEnv.CLAUDE_CONFIG_DIR = profile
  const controller = new AbortController()
  const options = {env: sdkEnv, ...(input.effort ? {effort:input.effort} : {}), abortController:controller, ...(model ? {model} : {}), ...(code ? {systemPrompt:{type:'preset',preset:'claude_code'}} : {systemPrompt, mcpServers:{duet:server}}),
    permissionMode:"dontAsk", allowedTools:["mcp__duet__*"],
    ...(session ? {resume: session} : {}), cwd:workspace, includePartialMessages:true}

  emit({type:'started', id, key, thread})
  let resultText = '', sessionId = session, finished = false
  let actualModel = model, lastUsage
  const done = obj => {
    if (finished) return
    finished = true
    if (obj.error) {
      for (const secret of [sdkEnv.ANTHROPIC_AUTH_TOKEN,sdkEnv.ANTHROPIC_API_KEY])
        if (secret) obj.error = obj.error.replaceAll(secret,'[redacted]')
    }
    emit(obj)
  }
  ;(async () => {
    let timer, timedOut = false
    const resetDeadline = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, 180_000)
    }
    try {
      resetDeadline()
      const q = query({prompt, options})
      live.set(key, q)
      let terminal = new Set()
      for await (const m of q) {
        if (m.type === 'system' && m.subtype === 'api_retry') {
          const status = m.error_status
          if (status === 401 || status === 403) {
            done({type:'error',id,key,thread,session:sessionId,error:'HTTP ' + status + ' — gateway rejected credentials or model access. Check Settings.'})
            controller.abort()
            break
          }
          emit({type:'progress',id,key,text:(status ? 'HTTP ' + status : 'Connection failed') +
            ' · Retry ' + m.attempt + '/' + m.max_retries + ' in ' + Math.ceil(m.retry_delay_ms / 1000) + 's'})
          continue
        }
        if (m.type === 'assistant' || m.type === 'stream_event' || m.type === 'tool_progress') resetDeadline()
        if (m.session_id && !m.parent_tool_use_id && (sessionId !== m.session_id || m.subtype === 'init')) {
          sessionId = m.session_id
          sessions[key] = sessionId
          emit({type:'session',id,key,session:sessionId})
        }
        if (m.type === 'system' && !m.parent_tool_use_id && sessionId &&
            (m.subtype === 'init' || m.subtype === 'commands_changed')) {
          const initial = m.subtype === 'init'
          if (initial) {
            actualModel = m.model || model
            terminal = new Set(m.terminal_slash_commands ?? [])
          }
          const rows = initial ? await q.supportedCommands().catch(() => []) : m.commands
          emit({type:'commands', id, key, session:sessionId,
            commands:commandRows(rows.length ? rows : (m.slash_commands ?? []).map(name=>({name})),terminal)})

        }
        if (m.type === 'stream_event') {
          const e = m.event
          if (code && !m.parent_tool_use_id && e?.delta?.type === 'text_delta')
            emit({type:'text',id,key,text:e.delta.text})
          if (e?.type === 'content_block_start' && e.content_block?.type === 'tool_use')
            emit({type:'tool', id, key, name: e.content_block.name, toolId: e.content_block.id})
        } else if (m.type === 'assistant' && m.message?.content) {
          if (!m.parent_tool_use_id && m.message.usage && m.message.model !== '<synthetic>') {
            actualModel = m.message.model || actualModel
            lastUsage = m.message.usage
          }
          for (const b of m.message.content) {
            if (b.type !== 'tool_use') continue
            emit({type:'tool', id, key, name: b.name, toolId: b.id})
            if (thread && !m.parent_tool_use_id && b.name === 'TodoWrite') {
              const list = todoList.safeParse(b.input?.todos)
              if (list.success) publishTodos(list.data)
            }
          }
        } else if (m.type === 'result') {
          if (m.subtype !== 'success' || m.is_error)
            throw Error(m.result || m.errors?.join('\n') || m.subtype)
          resultText = m.result?.trim() || ''
          // Some providers finish human turns with plain text instead of a tool call.
          if (direct && !actions.some(a => ['reply','post_message','post_widget','start_thread_session','handoff'].includes(a.type))) {
            if (!resultText && isCommand) resultText = input.text.split(/\s/)[0] + ' · SDK completed without output.'
            if (!resultText) throw Error('The model returned no answer. Check prior actions before retrying.')
            actions.push({type:'reply',text:resultText})
          }
          sessionId = m.session_id || sessionId
          // Only the latest main-agent turn represents the current window.
          let context = await contextSummary(q)
          if (!context && lastUsage && actualModel) {
            const usage = m.modelUsage ?? {}
            const limit = (usage[actualModel] ?? usage[model] ??
              (Object.keys(usage).length === 1 ? Object.values(usage)[0] : null))?.contextWindow
            const used = ['input_tokens','cache_read_input_tokens','cache_creation_input_tokens','output_tokens']
              .reduce((sum, field) => sum + (lastUsage[field] ?? 0), 0)
            if (limit > 0 && used > 0) context = {used, limit}
          }
          done({type:'result', id, key, thread, session: sessionId, text: thread ? (resultText || actions.filter(a=>a.text).map(a=>a.text).join('\n')) : '', actions, actualModel, context})
        }
      }
      if (timedOut) throw Error('timeout')
      if (!finished) done({type:'interrupted', id, key, thread, session: sessionId})
    } catch (e) {
      if (timedOut)
        done({type:'error',id,key,thread,session:sessionId,error:'No SDK activity for 3 minutes. Check the gateway before retrying.'})
      else if (e?.name === 'AbortError' || /abort/i.test(String(e?.message || '')))
        done({type:'cancelled', id, key, thread, session: sessionId})
      else
        done({type:'error', id, key, thread, session: sessionId, error: String(e?.message || e)})
    } finally {
      clearTimeout(timer)
      busy.delete(key); live.delete(key)
      emit({type:'idle', id, key})
      const next = queues.get(key)?.shift()
      if (queues.get(key)?.length === 0) queues.delete(key)
      if (next) handleRequest(next)
    }
  })().catch(e => log('runner', e))
}

export function handleCancel({key}) {
  const queued = queues.get(key) || []
  queues.delete(key)
  for (const r of queued) emit({type:'cancelled', id:r.id, key})
  const q = live.get(key)
  if (q?.interrupt) q.interrupt().catch(() => {})
  else { busy.delete(key); emit({type:'cancelled', key}) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  emit({type:'ready', pid: process.pid, version: VERSION, cwd})

  const rl = readline.createInterface({input: process.stdin, terminal: false})
  rl.on('line', line => {
    if (!line.trim()) return
    let req
    try { req = JSON.parse(line) } catch { emit({type:'error', error:'Bad JSON'}); return }
    try {
      if (req.type === 'shutdown') { emit({type:'bye'}); process.exit(0) }
      else if (req.type === 'ping') emit({type:'pong', pid: process.pid})
      else if (req.type === 'cancel') handleCancel(req)
      else if (req.type === 'request') handleRequest(req)
      else emit({type:'error', error:'Unknown request type: ' + req.type})
    } catch (e) { emit({type:'error', id: req.id, error: String(e?.message || e)}) }
  })
  rl.on('close', () => process.exit(0))
  process.on('SIGTERM', () => process.exit(0))
  process.on('SIGINT', () => process.exit(0))
}
