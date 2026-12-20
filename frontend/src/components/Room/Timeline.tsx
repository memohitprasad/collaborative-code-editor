import { useEffect, useState } from 'react'
import { Pause, Play, RotateCcw, Download } from 'lucide-react'
import { Dialog, request } from '../../Workspace'
import type { ProjectFile } from '../../hooks/useSession'

type Revision = {id:number;author:string;time:number;text:string}

export function Timeline({code,file,close}:{code:string;file:ProjectFile;close:()=>void}) {
  const [frames,setFrames]=useState<Revision[]>([])
  const [index,seek]=useState(0)
  const [speed,setSpeed]=useState(1)
  const [playing,play]=useState(false)
  const [notice,setNotice]=useState('Loading history…')
  useEffect(()=>{
    let closed=false
    request<Revision[]>('rooms/'+code+'/history/'+file.id).then(data=>{
      if(closed) return
      setFrames(data)
      seek(Math.max(0,data.length-1))
      setNotice('No history yet. Start editing to record revisions.')
    }).catch(()=>setNotice('Cannot load history. Check your access and try again.'))
    return ()=>{closed=true}
  },[code,file.id])
  useEffect(()=>{
    if(!playing) return
    if(index>=frames.length-1) {play(false);return}
    const timer=setTimeout(()=>seek(index+1),1200/speed)
    return ()=>clearTimeout(timer)
  },[index,speed,playing,frames])
  const frame=frames[index]
  const download=()=>{
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([frame.text],{type:'text/plain'}))
    a.download=file.path.split('/').pop()+'-revision-'+frame.id+'.txt'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  }
  return <Dialog title="Coding timeline" close={close}>
    <div className="text-sm muted truncate mb-2">{file.path} · Read-only replay</div>
    {!frame?<p>{notice}</p>:<>
      <div className="flex items-center justify-between gap-2 text-sm mb-2">
        <span className="truncate">{frame.author}</span>
        <time className="muted shrink-0">{new Date(frame.time).toLocaleString()}</time>
      </div>
      <pre className="replay">{frame.text || 'Empty file'}</pre>
      <input aria-label="Revision" className="accent-editor-accent" type="range" min={0} max={frames.length-1} value={index} onChange={e=>{play(false);seek(Number(e.target.value))}}/>
      <div className="flex items-center gap-2 flex-wrap mt-2 text-sm">
        <button className="tool" aria-label="First revision" onClick={()=>{play(false);seek(0)}}><RotateCcw size={15}/></button>
        <button className="tool" disabled={frames.length===1} onClick={()=>{
          if(index===frames.length-1) seek(0)
          play(!playing)
        }}>{playing?<Pause size={15}/>:<Play size={15}/>}{playing?'Pause':'Play'}</button>
        <span>{index+1} / {frames.length}</span>
        <select aria-label="Playback speed" value={speed} onChange={e=>setSpeed(Number(e.target.value))}>
          {[0.5,1,2,4].map(n=><option key={n} value={n}>{n}×</option>)}
        </select>
        <button className="tool ml-auto" onClick={download}><Download size={15}/>Save copy</button>
      </div>
    </>}
  </Dialog>
}
