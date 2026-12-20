import { existsSync, readFileSync, readdirSync, statSync, lstatSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'

async function localPort() {
  const reservation=createServer()
  return new Promise((resolve,reject)=>{
    reservation.on('error',reject)
    reservation.listen(0,'127.0.0.1',()=>{
      const port=reservation.address().port
      reservation.close(()=>resolve(port))
    })
  })
}

// Explicit host configuration only. Requests can never choose an executable, path or URL.
export function installedModel(app,data,host,origin) {
  const config=join(data,'local-ai.json')
  if(host!=='127.0.0.1' || origin || !existsSync(config)) return false
  const {server,model,modelDir}=JSON.parse(readFileSync(config,'utf8'))
  if(!server || !existsSync(server) || (!model && !modelDir)) return false
  const folder=modelDir || dirname(model)
  const catalog=new Map()
  function add(path) {
    if(!path || !/\.gguf$/i.test(path) || !existsSync(path) || !lstatSync(path).isFile()) return
    const {size,mtimeMs}=statSync(path)
    const id=createHash('sha256').update(JSON.stringify([path,size,mtimeMs])).digest('hex')
    const item={id,name:basename(path),size}
    catalog.set(id,{path,item})
    return item
  }
  function local(req){
    return ['127.0.0.1','localhost'].includes(req.hostname) && req.headers.origin &&
      new URL(req.headers.origin).host===req.headers.host
  }
  app.post('/api/v1/local-models',(req,res)=>{
    if(!local(req)) return res.sendStatus(403)
    try {
      const models=[]
      const primary=add(model)
      if(primary) models.push(primary)
      if(req.body?.scan===true){
        for(const f of readdirSync(folder,{withFileTypes:true})){
          if(!f.isFile() || !/\.gguf$/i.test(f.name)) continue
          const entry=add(join(folder,f.name))
          if(entry && entry.id!==primary?.id) models.push(entry)
        }
      }
      res.json(models)
    } catch { res.status(400).json({message:'Cannot read the configured model folder.'}) }
  })
  let child, idle, busy=false, base, loaded
  const key=randomBytes(32).toString('hex')
  const headers={Authorization:'Bearer '+key,'Content-Type':'application/json'}
  function stop() {
    child?.kill()
    child=undefined
    clearTimeout(idle)
  }
  process.once('exit',stop)
  async function start(path,id) {
    loaded=id
    const port=await localPort()
    base='http://127.0.0.1:'+port
    const proc=spawn(server,['-m',path,'--host','127.0.0.1','--port',String(port),
      '--alias','codecollab-local','--cors-origins','localhost','--no-webui','--parallel','1',
      '-ngl','99','-c','8192','-fa','on','--jinja','--reasoning','off'],{
      windowsHide:true,stdio:'ignore',env:{...process.env,LLAMA_API_KEY:key}
    })
    child=proc
    const reset=()=>{if(child===proc) child=undefined}
    proc.on('error',reset)
    proc.on('exit',reset)
    for(let n=0;n<180 && child===proc;n++) {
      await wait(500)
      try {
        const check=await fetch(base+'/v1/models',{headers,redirect:'error',signal:AbortSignal.timeout(1500)})
        if(check.ok && child===proc) return
      } catch { /* Loading model */ }
    }
    stop()
    throw Error('Model unavailable')
  }
  app.post('/api/v1/local-model',async(req,res)=>{
    if(!local(req) || req.body?.consent!==true) return res.sendStatus(403)
    const id=req.body.id
    const selected=catalog.get(id)
    if(!selected || add(selected.path)?.id!==id)
      return res.status(400).json({message:'Model missing or changed. Refresh the list and approve it again.'})
    const {instruction,input,limit}=req.body
    if(typeof input!=='string' || input.length>8000 || typeof instruction!=='string' ||
       instruction.length>500 || ![220,420].includes(limit)) return res.sendStatus(400)
    if(busy) return res.status(429).json({message:'Local AI is busy. Try again shortly.'})
    clearTimeout(idle)
    busy=true
    try {
      if(child && loaded!==id) stop()
      if(!child) await start(selected.path,id)
      if(res.destroyed) return
      const output=await fetch(base+'/v1/chat/completions',{
        method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(120000),
        body:JSON.stringify({model:'codecollab-local',temperature:0.2,max_tokens:limit,
          messages:[{role:'system',content:instruction},{role:'user',content:input}]})
      })
      if(!output.ok) throw Error('Generation failed')
      res.json({text:(await output.json()).choices[0].message.content})
    } catch {
      res.status(503).json({message:'Cannot run this model. Check llama.cpp compatibility and available memory.'})
    } finally {
      busy=false
      idle=setTimeout(stop,180000)
      idle.unref()
    }
  })
  return true
}
