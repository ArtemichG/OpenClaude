import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {z} from 'zod'
import {tool} from '@anthropic-ai/claude-agent-sdk'

function directory(parent,name) {
  const dir = path.join(parent,name)
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  if (!fs.lstatSync(dir).isDirectory()) throw Error('Invalid workspace')
  return dir
}
// Publish the legacy snapshot atomically without replacing an agent-written note.
export function migrateGlobalMemory(root,legacy) {
  if (!legacy) return
  const base = directory(directory(root,'channels'),'global')
  const dir = directory(base,'memory')
  const marker = path.join(base,'.journal-memory-imported')
  if (fs.existsSync(marker)) return
  const dest = path.join(dir,'MEMORY.md')
  if (!fs.lstatSync(dest,{throwIfNoEntry:false})) {
    if (Buffer.byteLength(legacy)>256000) throw Error('Legacy memory exceeds note size limit')
    const temp = path.join(dir,'.'+randomUUID())
    fs.writeFileSync(temp,legacy,{flag:'wx',mode:0o600})
    try { fs.linkSync(temp,dest) }
    catch (error) { if (error.code !== 'EEXIST') throw error }
    finally { fs.unlinkSync(temp) }
  }
  fs.writeFileSync(marker,'',{mode:0o600})
}

export function channelMemory(root,channels,current,tools) {
  const base = directory(root,'channels')
  const scope = id => {
    if (!channels.some(c=>c.id===id)) throw Error('Unknown channel')
    const slug = id === 'global' ? 'global' : createHash('sha256').update(id).digest('hex')
    return directory(base,slug)
  }
  const folder = id => directory(scope(id),'memory')
  const file = (id,name) => path.join(folder(id),name+'.md')
  const valid = /^[\p{L}\p{N}_-]{1,80}$/u
  const name = z.string().regex(valid).default('MEMORY')
  const channel = z.string().optional()
  const read = (id,key) => {
    const location = file(id,key)
    if (!fs.existsSync(location)) return ''
    const stat = fs.lstatSync(location)
    if (!stat.isFile() || stat.size>256000) throw Error('Invalid memory file')
    return fs.readFileSync(location,'utf8')
  }
  const list = id => fs.readdirSync(folder(id)).filter(f=>f.endsWith('.md') && valid.test(f.slice(0,-3))).map(f=>f.slice(0,-3))
  const register = (key,description,schema,fn) => tools.push(tool(key,description,schema,async args=>{
    try { return {content:[{type:'text',text:JSON.stringify(fn(args)).slice(0,64000)}]} }
    catch { return {isError:true,content:[{type:'text',text:'Memory operation failed. Check the channel and note name.'}]} }
  }))
  const snapshots = new Map()
  register('memory_read','Read one note, optionally by channel ID.',{channel,name},a=>{
    const id = a.channel ?? current
    const text = read(id,a.name)
    if (id === current && JSON.stringify(text).length <= 64000) snapshots.set(a.name,text)
    return text
  })
  register('memory_list','List note names for a channel ID.',{channel},a=>list(a.channel??current))
  register('memory_search','Find matching lines in a channel.',{channel,query:z.string().min(1)},a=>{
    const id = a.channel??current
    return list(id).flatMap(name=>read(id,name).split('\n').filter(s=>s.toLowerCase().includes(a.query.toLowerCase())).map(line=>({name,line}))).slice(0,100)
  })
  register('memory_write','Append only NEW text by default. For a deliberate full rewrite, first memory_read this note in this request, then use mode=replace with the complete updated text.',{
    name,text:z.string().trim().min(1).max(60000),mode:z.enum(['append','replace']).default('append')
  },a=>{
    const key = a.name ?? 'MEMORY'
    const dest = file(current,key)
    const previous = read(current,key)
    const replace = a.mode === 'replace'
    if (replace && snapshots.get(key) !== previous) throw Error('Read current note before replacing')
    const text = previous && !replace ? previous + (previous.endsWith('\n') ? '\n' : '\n\n') + a.text : a.text
    if (Buffer.byteLength(text)>256000 || JSON.stringify(text).length>64000) throw Error('Note too large')
    const tmp = dest+'.'+randomUUID()
    try {
      fs.writeFileSync(tmp,text,{mode:0o600,flag:'wx'})
      if (previous && replace) {
        const backups = directory(scope(current),'backups')
        fs.writeFileSync(path.join(backups,Date.now()+'-'+randomUUID()+'-'+key+'.md'),previous,{mode:0o600,flag:'wx'})
      }
      fs.renameSync(tmp,dest)
    } finally { fs.rmSync(tmp,{force:true}) }
    snapshots.delete(key)
    return replace ? 'Replaced' : 'Appended'
  })
  const instructions = path.join(scope(current),'instructions.md')
  try { fs.writeFileSync(instructions,'',{flag:'wx',mode:0o600}) }
  catch (error) { if (error.code !== 'EEXIST') throw error }
  const stat = fs.lstatSync(instructions)
  if (!stat.isFile() || stat.size > 256000) throw Error('Invalid channel instructions')
  const goalFile = path.join(scope(current),'goal.md')
  const goalStat = fs.lstatSync(goalFile,{throwIfNoEntry:false})
  if (goalStat && (!goalStat.isFile() || goalStat.size > 256000)) throw Error('Invalid channel goal')
  const goal = goalStat ? fs.readFileSync(goalFile,'utf8').trim() : ''
  return {goal,files:directory(scope(current),'files'),memory:read(current,'MEMORY').slice(0,current === 'global' ? 256000 : 16000),
    instructions:fs.readFileSync(instructions,'utf8').trim()}
}
