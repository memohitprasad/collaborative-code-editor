import ModelWorker from '../qwen.worker?worker'

export type Provider = {
  label:string
  generate:(instruction:string,input:string,limit:number)=>Promise<string>
  close:()=>void
}
export type Tool = {name:string;description?:string;inputSchema?:{properties?:Record<string,{type?:string}>;required?:string[]}}

export function localModel(progress:(value:string)=>void) {
  const worker=new ModelWorker()
  let ended=false
  let rejectTask:(error:Error)=>void=()=>{}
  function exchange(data:object) {
    return new Promise<string>((resolve,reject)=>{
      if(ended) return reject(Error('Local AI disconnected.'))
      rejectTask=reject
      worker.onerror=()=>reject(Error('Could not start local inference. Check browser support and available memory.'))
      worker.onmessage=({data:msg})=>{
        if(msg.progress) progress(msg.progress)
        else if(msg.error) reject(Error(msg.error))
        else resolve(msg.ready?'Ready':msg.text)
      }
      worker.postMessage(data)
    })
  }
  return {
    label:'Qwen 3.5 · local',
    ready:exchange({setup:true}),
    generate:(instruction:string,input:string,limit:number)=>exchange({instruction,input,limit}),
    close:()=>{ended=true;worker.terminate();rejectTask(Error('Local AI stopped.'))}
  }
}

// Credentials stay in this browser tab. No server-side proxy and no redirect forwarding.
function transport(address:string,token:string) {
  const url=new URL(address)
  if(url.username || url.password || url.hash || url.search ||
    !(url.protocol==='https:' || (url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)))) {
    throw Error('Use HTTPS or local HTTP with no embedded credentials or query string.')
  }
  const controller=new AbortController()
  const post=async (body:object,headers:Record<string,string>={})=>{
    const response=await fetch(url,{
      method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      signal:AbortSignal.any([controller.signal,AbortSignal.timeout(90000)]),
      headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...headers},
      body:JSON.stringify(body)
    })
    if(!response.ok) throw Error('Endpoint returned HTTP '+response.status+'. Check its URL, permissions and model.')
    return response
  }
  return {post,host:url.host,close:()=>controller.abort()}
}

export function chatApi(address:string,token:string,model:string):Provider {
  const {post,close,host}=transport(address,token)
  if(!model.trim()) throw Error('Enter a model name.')
  return {
    label:model+' · '+host,close,
    async generate(instruction,input,limit) {
      const response=await post({model,stream:false,max_tokens:limit,messages:[
        {role:'system',content:instruction},{role:'user',content:input}
      ]})
      const text=(await response.json()).choices?.[0]?.message?.content
      if(typeof text!=='string') throw Error('Expected a Chat Completions text response.')
      return text.trim()
    }
  }
}

async function readRpc(response:Response,id:number) {
  if(!response.headers.get('content-type')?.includes('text/event-stream')) return response.json()
  const reader=response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer=''
  try {
    while(true) {
      const {done,value}=await reader.read()
      buffer+=value || ''
      const blocks=buffer.split(/\r?\n\r?\n/)
      buffer=blocks.pop()!
      for(const block of blocks) {
        const data=block.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5)).join('\n')
        if(!data) continue
        const msg=JSON.parse(data)
        if(msg.id===id) return msg
      }
      if(done) throw Error('MCP stream ended before its response.')
    }
  } finally { void reader.cancel() }
}

export async function discover(address:string,token:string,legacy:boolean) {
  const {post,close,host}=transport(address,token)
  let id=0,session='',version=legacy?'2025-11-25':'2026-07-28'
  const clientInfo={name:'CodeCollab',version:'1.1'}
  async function rpc(method:string,params:Record<string,unknown>={},notify=false) {
    const current=++id
    const headers:Record<string,string>={Accept:'application/json, text/event-stream'}
    if(method!=='initialize') headers['MCP-Protocol-Version']=version
    if(session) headers['Mcp-Session-Id']=session
    if(!legacy) {
      headers['Mcp-Method']=method
      if(params.name) headers['Mcp-Name']=String(params.name)
      params._meta={
        'io.modelcontextprotocol/protocolVersion':version,
        'io.modelcontextprotocol/clientInfo':clientInfo,
        'io.modelcontextprotocol/clientCapabilities':{}
      }
    }
    const response=await post({jsonrpc:'2.0',...(notify?{}:{id:current}),method,params},headers)
    if(notify) return
    if(legacy) session=response.headers.get('Mcp-Session-Id')||session
    const message=await readRpc(response,current)
    if(message.id!==current || message.error) throw Error('MCP request failed. Check server version and tool parameters.')
    return message.result
  }
  if(legacy) {
    const init=await rpc('initialize',{protocolVersion:version,clientInfo,capabilities:{}})
    version=init.protocolVersion
    await rpc('notifications/initialized',{},true)
  }
  const result=await rpc('tools/list')
  const tools:Tool[]=result.tools.filter((t:Tool)=>typeof t.name==='string' && Object.entries(t.inputSchema?.properties||{}).some(([,v])=>v.type==='string'))
  if(!tools.length) throw Error('No tools with text inputs found.')
  return {
    tools,close,
    select(tool:string,field:string):Provider {
      return {
        label:'MCP · '+tool+' · '+host,close,
        async generate(instruction,input) {
          const output=await rpc('tools/call',{name:tool,arguments:{[field]:instruction+'\n\n'+input}})
          if(output.isError || !output.content) throw Error('MCP tool failed.')
          return output.content.filter((c:{type:string})=>c.type==='text').map((c:{text:string})=>c.text).join('\n')
        }
      }
    }
  }
}
