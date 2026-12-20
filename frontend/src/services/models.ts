import type { Provider } from './inference'

export type Model = { id:string; name:string; size:number; source:'installed'|'library'|'picked'; file?:File }

export function sizeLabel(size:number) {
  return size>=1024**3?(size/1024**3).toFixed(2)+' GiB':(size/1024**2).toFixed(1)+' MiB'
}

export async function installedModels(scan=false):Promise<Model[]> {
  const res=await fetch('/api/v1/local-models',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scan})})
  if(!res.ok) throw Error('The configured local model folder is unavailable.')
  return (await res.json()).map((m:Model)=>({...m,source:'installed'}))
}

async function directory(){
  if(!navigator.storage?.getDirectory) throw Error('Use HTTPS or localhost with a browser that supports local storage for downloads.')
  return (await navigator.storage.getDirectory()).getDirectoryHandle('codecollab-models',{create:true})
}

export async function downloads(){
  const dir=await directory()
  const models:Model[]=[]
  for await(const [id,handle] of (dir as FileSystemDirectoryHandle & {entries():AsyncIterable<[string,FileSystemHandle]>}).entries()){
    if(handle.kind!=='file' || !id.endsWith('.gguf')) continue
    const file=await (handle as FileSystemFileHandle).getFile()
    if(file.size) models.push({id,name:id.slice(37),size:file.size,source:'library',file})
  }
  return models
}

export async function removeCopy(m:Model){
  if(m.source!=='library') return
  await (await directory()).removeEntry(m.id)
}

export async function checkGGUF(file:Blob) {
  const header=new Uint8Array(await file.slice(0,8).arrayBuffer())
  if(file.size<24 || String.fromCharCode(...header.slice(0,4))!=='GGUF' ||
      ![2,3].includes(header[4]) || header.slice(5).some(x=>x!==0))
    throw Error('This is not a supported GGUF file. Choose a single GGUF v2 or v3 chat model.')
}

export function downloadInfo(address:string){
  const url=new URL(address)
  if(url.protocol!=='https:' || url.username || url.password || url.hash) throw Error('Use a direct HTTPS URL without embedded credentials.')
  const name=decodeURIComponent(url.pathname.split('/').pop() || '').replace(/[^a-zA-Z0-9._-]/g,'_')
  if(!/\.gguf$/i.test(name) || name.length>160) throw Error('Paste a direct link ending in .gguf, not a model page.')
  return {url,name:name.replace(/\.gguf$/i,'.gguf')}
}

// Bytes go straight from the chosen host into this browser's storage, never through a room.
export async function downloadModel(address:string,signal:AbortSignal,progress:(s:string)=>void) {
  const {url,name}=downloadInfo(address)
  const dir=await directory()
  const id=crypto.randomUUID()+'-'+name
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal})
  if(!response.ok || !response.body || new URL(response.url).protocol!=='https:') throw Error('Download failed. Check the link and browser access.')
  const total=Number(response.headers.get('Content-Length'))
  const capacity=await navigator.storage.estimate()
  if(total && capacity.quota && total>capacity.quota-(capacity.usage || 0)){
    await response.body.cancel()
    throw Error('Insufficient browser storage for this model.')
  }
  const handle=await dir.getFileHandle(id,{create:true})
  try {
    const stream=await handle.createWritable()
    let count=0, last=0
    const report=new TransformStream<Uint8Array,Uint8Array>({
      transform(chunk,controller){
        count+=chunk.byteLength
        if(Date.now()-last>160){
          progress(sizeLabel(count)+(total?' / '+sizeLabel(total):''))
          last=Date.now()
        }
        controller.enqueue(chunk)
      }
    })
    await response.body.pipeThrough(report).pipeTo(stream,{signal})
    await checkGGUF(await handle.getFile())
    return id
  } catch(e) {
    await dir.removeEntry(id).catch(()=>{})
    throw e
  }
}

export async function openModel(m:Model,signal:AbortSignal):Promise<Provider>{
  const label=m.name+' · local'
  const controller=new AbortController()
  if(m.source==='installed') return {
    label,close:()=>controller.abort(),
    async generate(instruction,input,limit){
      const response=await fetch('/api/v1/local-model',{method:'POST',headers:{'Content-Type':'application/json'},
        signal:controller.signal,body:JSON.stringify({id:m.id,instruction,input,limit,consent:true})})
      const data=await response.json()
      if(!response.ok) throw Error(data.message)
      return data.text
    }
  }
  const file=m.file!
  await checkGGUF(file)
  const [{Wllama},{default:wasm}]=await Promise.all([
    import('@wllama/wllama'),import('@wllama/wllama/esm/wasm/wllama.wasm?url')
  ])
  signal.throwIfAborted()
  const engine=new Wllama({default:wasm},{logger:{debug:()=>{},log:()=>{},warn:()=>{},error:()=>{}}})
  engine.setCompat(null) // Never fetch a fallback runtime from a CDN.
  const close=()=>{void engine.exit().catch(()=>{})}
  signal.addEventListener('abort',close,{once:true})
  try {
    await engine.loadModel([file],{n_ctx:4096,n_threads:1})
    signal.throwIfAborted()
  } catch {
    close()
    throw Error('Cannot load this model. Try a smaller GGUF chat model or a recent desktop browser.')
  } finally { signal.removeEventListener('abort',close) }
  return {
    label,close,
    async generate(instruction,input,limit){
      const result=await engine.createChatCompletion({messages:[
        {role:'system',content:instruction},{role:'user',content:input}
      ],max_tokens:limit,temperature:0.2,chat_template_kwargs:{enable_thinking:false}})
      const answer=result.choices[0]?.message.content
      if(typeof answer!=='string') throw Error('No text returned. Check the model chat template.')
      return answer.replace(/<think>[\s\S]*?<\/think>/g,'').trim()
    }
  }
}
