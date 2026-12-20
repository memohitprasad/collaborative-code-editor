import { useEffect, useRef, useState } from 'react'
import { Cpu, Download, FolderOpen, RefreshCw, Trash2 } from 'lucide-react'
import { checkGGUF, downloadInfo, downloadModel, downloads, installedModels, removeCopy, sizeLabel, openModel, type Model } from '../../services/models'
import type { Provider } from '../../services/inference'

type Props = {
  library: ReturnType<typeof useRoomModels>
  connect:(provider:Provider)=>void
  lock:(busy:boolean)=>void
}

type PickerWindow=Window & {showDirectoryPicker?:()=>Promise<FileSystemDirectoryHandle & {
  values():AsyncIterable<FileSystemHandle>
}>}

const hiddenKey='cc-hidden-models'
function hiddenIds():string[]{
  try { return JSON.parse(localStorage.getItem(hiddenKey)||'[]') } catch { return [] }
}

// Keep this tab's library when the approval form is replaced by a chat.
export function useRoomModels(installed:boolean){
  const [picked,remember]=useState<Model[]>([])
  const [initialError,notify]=useState('')
  const [native,setNative]=useState<Model[]>([])
  const [saved,setSaved]=useState<Model[]>([])
  const [selected,choose]=useState('')
  useEffect(()=>{
    let closed=false
    if(installed) installedModels().then(items=>{
      if(!closed) setNative(items.filter(m=>!hiddenIds().includes(m.id)))
    }).catch(e=>{if(!closed) notify(e.message)})
    downloads().then(items=>{if(!closed) setSaved(items)}).catch(()=>{})
    return ()=>{closed=true}
  },[installed])

  return {installed,picked,remember,native,setNative,saved,setSaved,selected,choose,initialError}
}

export function ModelLibrary({library,connect,lock}:Props) {
  const {installed,picked,remember,native,setNative,saved,setSaved,selected,choose,initialError}=library
  const picker=window as PickerWindow
  const [address,setAddress]=useState('')
  const [confirm,setConfirm]=useState<'download'|'remove'>()
  const [error,warn]=useState('')
  const [status,report]=useState('')
  const [busy,setBusy]=useState(false)
  const active=useRef<AbortController>()
  const models=[...native,...picked,...saved]
  const model=models.find(m=>m.id===selected) || models[0]
  const input=useRef<HTMLInputElement>(null)
  useEffect(()=>()=>active.current?.abort(),[])

  async function run(work:(signal:AbortSignal)=>Promise<void>){
    if(active.current) return
    const controller=new AbortController()
    active.current=controller
    warn(''); setBusy(true); lock(true);setConfirm(undefined)
    try { await work(controller.signal) }
    catch(e) {
      warn(controller.signal.aborted?'Canceled.':(e as Error).message || 'Model unavailable.')
    } finally {
      active.current=undefined
      setBusy(false); lock(false); report('')
    }
  }
  async function pick(files:File[]){
    await run(async()=>{
      const added:Model[]=[]
      for(const file of files){
        await checkGGUF(file)
        added.push({id:crypto.randomUUID(),file,source:'picked',name:file.name,size:file.size})
      }
      if(added.length){remember([...picked,...added]);choose(added[0].id)}
    })
  }
  async function selectFolder(){
    await run(async signal=>{
      report('Looking for GGUF files…')
      const folder=await picker.showDirectoryPicker!()
      const added:Model[]=[]
      for await(const handle of folder.values()){
        signal.throwIfAborted()
        if(handle.kind!=='file' || !/\.gguf$/i.test(handle.name)) continue
        const file=await (handle as FileSystemFileHandle).getFile()
        try { await checkGGUF(file) } catch { continue }
        added.push({id:crypto.randomUUID(),file,source:'picked',name:file.name,size:file.size})
      }
      if(!added.length) throw Error('No supported GGUF files found at the top of this folder.')
      const other=picked.filter(m=>!added.some(n=>n.name===m.name && n.file?.lastModified===m.file?.lastModified && n.size===m.size))
      remember([...other,...added]);choose(added[0].id)
    })
  }
  const removal=model?.source==='library'?'Delete this CodeCollab download from browser storage?':'Remove this entry? The original file stays on disk.'
  return <div className="ai-form library">
    <div className="flex gap-2 items-center"><Cpu size={17} className="text-editor-green"/><strong>Models on this device</strong></div>
    <p>Use a trusted, single-file GGUF chat model. Your files stay on this device. No model starts until you allow it.</p>
    {models.length>0 && model && <>
      <label>Selected model<select aria-label="Selected model" value={model.id} disabled={busy}
        onChange={e=>{choose(e.target.value);setConfirm(undefined);warn('')}}>
        {models.map(m=><option key={m.id} value={m.id}>{m.name} · {m.source}</option>)}
      </select></label>
      <div className="model-info">
        <strong>{model.name}</strong>
        <p>{sizeLabel(model.size)} · {model.source==='installed'?'Installed llama.cpp':model.source==='picked'?'This tab only':'Browser storage'}</p>
        <p>Use this model for assistant requests and any translations you enable in this room?</p>
        <div className="flex gap-2">
          <button type="button" className="primary flex-1" disabled={busy} onClick={()=>void run(async signal=>{
            report('Preparing model…')
            const provider=await openModel(model,signal)
            if(signal.aborted) provider.close()
            else connect(provider)
          })}>Allow and use model</button>
          <button className="tool" type="button" title="Remove model" aria-label="Remove model" disabled={busy} onClick={()=>setConfirm('remove')}><Trash2 size={16}/></button>
        </div>
        {confirm==='remove' && <><p>{removal}</p>
          <div className="flex gap-3"><button type="button" className="tool text-editor-red" onClick={()=>void run(async()=>{
            if(model.source==='library'){
              await removeCopy(model)
              setSaved(saved.filter(m=>m.id!==model.id))
            } else if(model.source==='installed'){
              localStorage.setItem(hiddenKey,JSON.stringify([...hiddenIds(),model.id]))
              setNative(native.filter(m=>m.id!==model.id))
            } else remember(picked.filter(m=>m.id!==model.id))
            choose('')
          })}>Confirm removal</button><button type="button" onClick={()=>setConfirm(undefined)}>Cancel</button></div>
        </>}
      </div>
    </>}
    {models.length===0 && <p>No model selected. You can also keep coding without AI.</p>}
    <div className="flex flex-wrap gap-2">
      <input ref={input} type="file" className="model-files" aria-label="Pick GGUF files" accept=".gguf" multiple
        onChange={e=>{void pick(Array.from(e.target.files||[]));e.target.value=''}}/>
      <button className="tool flex-1" disabled={busy} type="button" onClick={()=>input.current?.click()}><FolderOpen size={15}/>Choose files</button>
      {picker.showDirectoryPicker && <button type="button" className="tool" disabled={busy} onClick={()=>void selectFolder()}>
        <FolderOpen size={15}/>Choose folder</button>}
      {installed && <button type="button" className="tool" disabled={busy} title="Look for GGUF models in the configured folder and restore hidden entries"
        onClick={()=>void run(async()=>{
          const list=await installedModels(true)
          localStorage.removeItem(hiddenKey);setNative(list);choose(list[0]?.id||'')
          if(!list.length) warn('No GGUF files found in the configured folder.')
        })}><RefreshCw size={14}/>Scan configured folder</button>}
    </div>
    {installed && <p>Scanning restores hidden entries from your configured llama.cpp folder.</p>}
    <details>
      <summary>Download another model</summary>
      <p>Copy a direct GGUF link from a source you trust. Try a small quantized instruct model first. Large files may exceed browser memory.</p>
      <a href="https://huggingface.co/models?library=gguf&amp;pipeline_tag=text-generation" className="link" target="_blank" rel="noopener noreferrer">Browse GGUF models on Hugging Face ↗</a>
      <label>HTTPS model link<input type="url" disabled={busy} value={address} placeholder="https://…/model.gguf" onChange={e=>{setAddress(e.target.value);setConfirm(undefined)}}/></label>
      {confirm==='download'?<>
        <p>Download {downloadInfo(address).name} from {downloadInfo(address).url.host} into browser storage? The host can see your request and may redirect it. No room data is sent. This does not enable AI.</p>
        <div className="flex gap-3"><button className="primary" type="button" onClick={()=>void run(async signal=>{
          report('Connecting…')
          const id=await downloadModel(address,signal,report)
          setSaved(await downloads());choose(id);setAddress('')
        })}>Confirm download</button><button type="button" onClick={()=>setConfirm(undefined)}>Cancel</button></div>
      </>:<button type="button" className="tool" disabled={busy||!address} onClick={()=>{
        try { downloadInfo(address);warn('');setConfirm('download') }
        catch(e){warn((e as Error).message)}
      }}><Download size={15}/>Review download</button>}
      <p>If the host blocks browser downloads, download the file yourself and use Choose files.</p>
    </details>
    {busy && <div role="status">{status} <button type="button" className="link" onClick={()=>active.current?.abort()}>Cancel</button></div>}
    {(error || initialError) && <div role="alert" className="text-editor-red">{error || initialError}</div>}
  </div>
}
