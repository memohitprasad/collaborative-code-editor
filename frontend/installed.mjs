import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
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
  const {server,model}=JSON.parse(readFileSync(config,'utf8'))
  if(!existsSync(server) || !existsSync(model)) return false
  let child, idle, busy=false, base
  const key=randomBytes(32).toString('hex')
  const headers={Authorization:'Bearer '+key,'Content-Type':'application/json'}
  function stop() {
    child?.kill()
    child=undefined
    clearTimeout(idle)
  }
  process.once('exit',stop)
  async function start() {
    const port=await localPort()
    base='http://127.0.0.1:'+port
    const proc=spawn(server,['-m',model,'--host','127.0.0.1','--port',String(port),
      '--alias','local-qwen','--cors-origins','localhost','--no-webui','--parallel','1',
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
    if(!['127.0.0.1','localhost'].includes(req.hostname) ||
        !req.headers.origin || new URL(req.headers.origin).host!==req.headers.host ||
        req.body?.consent!==true) return res.sendStatus(403)
    const {instruction,input,limit}=req.body
    if(typeof input!=='string' || input.length>8000 || typeof instruction!=='string' ||
       instruction.length>500 || ![220,420].includes(limit)) return res.sendStatus(400)
    if(busy) return res.status(429).json({message:'Local Qwen is busy. Try again shortly.'})
    clearTimeout(idle)
    busy=true
    try {
      if(!child) await start()
      if(res.destroyed) return
      const output=await fetch(base+'/v1/chat/completions',{
        method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(120000),
        body:JSON.stringify({model:'local-qwen',temperature:0.2,max_tokens:limit,
          messages:[{role:'system',content:instruction},{role:'user',content:input}]})
      })
      if(!output.ok) throw Error('Generation failed')
      res.json({text:(await output.json()).choices[0].message.content})
    } catch {
      res.status(503).json({message:'Unable to run installed Qwen. Check the model path and available GPU memory.'})
    } finally {
      busy=false
      idle=setTimeout(stop,180000)
      idle.unref()
    }
  })
  return true
}
