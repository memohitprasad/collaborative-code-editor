import { useEffect, useRef, useState } from 'react'
import { Mic, MicOff, PhoneOff, Video, VideoOff, Volume2 } from 'lucide-react'
import { useCall } from '../../hooks/useCall'

type Call = ReturnType<typeof useCall>

function Tile({stream,self,member,status}:{
  stream?:MediaStream;self:boolean;member:Call['members'][number];status?:RTCPeerConnectionState
}) {
  const ref=useRef<HTMLVideoElement>(null)
  const [blocked,setBlocked]=useState(false)
  useEffect(()=>{
    const video=ref.current!
    video.srcObject=stream || null
    if(stream) video.play().catch(e=>{if(e.name==='NotAllowedError') setBlocked(true)})
    return ()=>{ video.srcObject=null }
  },[stream,member.camera])
  const waiting=!self && status!=='connected'
  return <div className="call-tile">
    <video ref={ref} autoPlay playsInline muted={self} style={{opacity:member.camera?1:0}}/>
    {(!member.camera || waiting) && <div className="call-avatar">{waiting ? (status==='failed'?'Connection failed':'Connecting…') : member.name.slice(0,1).toUpperCase()}</div>}
    <span className="call-name">{member.mic?<Mic size={14}/>:<MicOff size={14}/>}<span className="truncate">{self?'You':member.name}</span></span>
    {blocked && <button className="primary absolute top-2 right-2" onClick={()=>ref.current?.play().then(()=>setBlocked(false))}><Volume2 size={16}/>Play audio</button>}
  </div>
}

export function CallPanel({call}:{call:Call}) {
  const me=call.members.find(m=>m.id===call.id)
  return <div className="p-3 overflow-auto space-y-3">
    {me ? <>
      <div className="flex gap-2 justify-center">
        <button className="tool" title={me.mic?'Mute':'Unmute'} onClick={call.toggleMic}>{me.mic?<Mic size={18}/>:<MicOff size={18}/>}</button>
        <button className="tool" title={me.camera?'Turn camera off':'Turn camera on'} disabled={call.pending} onClick={call.toggleCamera}>{me.camera?<Video size={18}/>:<VideoOff size={18}/>}</button>
        <button className="tool text-editor-red" onClick={call.leave}><PhoneOff size={16}/>Leave call</button>
      </div>
      {call.members.map(m=><Tile key={m.id} member={m} self={m.id===call.id}
        status={call.peers.get(m.id)?.pc.connectionState}
        stream={m.id===call.id?call.local:call.peers.get(m.id)?.stream}/>)}
    </>:<>
      <h3 className="font-semibold">{call.members.length?'Join the call':'Start a call'}</h3>
      <p className="muted text-sm">Up to six people can connect directly. Joining may reveal your network address to others in the call.</p>
      {call.members.map(m=><div className="text-sm truncate" key={m.id}>{m.name}</div>)}
      <button className="tool w-full" disabled={call.pending} onClick={()=>call.join(false)}><Mic size={16}/>Join with audio</button>
      <button className="tool w-full" disabled={call.pending} onClick={()=>call.join(true)}><Video size={16}/>Join with video</button>
    </>}
    {call.error && <p role="alert" className="text-editor-red text-sm">{call.error}</p>}
  </div>
}
