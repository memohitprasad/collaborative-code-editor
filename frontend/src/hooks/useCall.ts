import { useCallback, useEffect, useRef, useState } from 'react'
import type { useSession } from './useSession'

type Member = {id:string; name:string; camera:boolean; mic:boolean}
type Signal = {
  type:string; members:Member[]; id:string; servers:RTCIceServer[]; from:string
  description?:RTCSessionDescriptionInit; candidate?:RTCIceCandidateInit
}
type Peer = {
  pc:RTCPeerConnection; stream:MediaStream; video?:RTCRtpSender
  queue:RTCIceCandidateInit[]
}
type Session = ReturnType<typeof useSession>

export function useCall({connected,events,send}:Session) {
  const local = useRef<MediaStream>()
  const peers = useRef(new Map<string,Peer>())
  const epoch = useRef(0)
  const [id,setId] = useState('')
  const [members,setMembers] = useState<Member[]>([])
  const [error,setError] = useState('')
  const [pending,setPending] = useState(false)
  const [,refresh] = useState(0)

  const stop = useCallback(()=>{
    epoch.current++
    local.current?.getTracks().forEach(t=>t.stop())
    local.current = undefined
    peers.current.forEach(p=>p.pc.close())
    peers.current.clear()
    setPending(false)
    setId('')
  },[])
  const leave = () => {
    send({type:'leave-call'})
    stop()
  }

  useEffect(()=>{
    if(!connected) {
      stop()
      setMembers([])
      return
    }
    let me = ''
    let servers:RTCIceServer[] = []
    const redraw = () => refresh(x=>x+1)
    const make = (to:string) => {
      const pc = new RTCPeerConnection({iceServers:servers})
      const peer:Peer = {pc,stream:new MediaStream(),queue:[]}
      peers.current.set(to,peer)
      pc.onicecandidate = e => {
        if(e.candidate && peers.current.get(to)===peer) send({type:'signal',to,candidate:e.candidate.toJSON()})
      }
      pc.ontrack = e => {
        peer.stream.addTrack(e.track)
        redraw()
      }
      pc.onconnectionstatechange = redraw
      return peer
    }
    async function signal(msg:Signal) {
      if(msg.type==='joined-call' && local.current) {
        me = msg.id
        servers = msg.servers
        setId(me)
        setPending(false)
      }
      if(msg.type==='call-full') {
        stop()
        setError('Six people are already in this call.')
      }
      if(msg.type==='roster') {
        setMembers(msg.members)
        for(const [key,p] of peers.current) if(!msg.members.some(m=>m.id===key)){
          p.pc.close()
          peers.current.delete(key)
        }
        if(!me || !local.current || !msg.members.some(m=>m.id===me)) return
        // Exactly one end makes the offer. Reserve video even for voice-only joins.
        for(const {id:to} of msg.members) {
          if(to<=me || peers.current.has(to) || !local.current) continue
          const p = make(to)
          const stream = local.current
          p.pc.addTransceiver(stream.getAudioTracks()[0],{direction:'sendrecv'})
          p.video = p.pc.addTransceiver(stream.getVideoTracks()[0] || 'video',{direction:'sendrecv'}).sender
          await p.pc.setLocalDescription(await p.pc.createOffer())
          if(peers.current.get(to)===p) send({type:'signal',to,description:p.pc.localDescription})
        }
      }
      if(msg.type!=='signal' || !local.current || !me) return
      const to = msg.from
      const p = peers.current.get(to) ?? make(to)
      if(msg.candidate) {
        if(p.pc.remoteDescription) await p.pc.addIceCandidate(msg.candidate)
        else p.queue.push(msg.candidate)
      }
      if(msg.description) {
        await p.pc.setRemoteDescription(msg.description)
        if(msg.description.type==='offer' && local.current) {
          for (const t of p.pc.getTransceivers()) {
            const kind = t.receiver.track.kind
            if(kind==='video') p.video=t.sender
            t.direction='sendrecv'
            const track=local.current.getTracks().find(x=>x.kind===kind)
            if(track) await t.sender.replaceTrack(track)
          }
          await p.pc.setLocalDescription(await p.pc.createAnswer())
          if(peers.current.get(to)===p) send({type:'signal',to,description:p.pc.localDescription})
        }
        for (const candidate of p.queue.splice(0)) await p.pc.addIceCandidate(candidate)
      }
    }
    function handle(e:Event) {
      signal((e as CustomEvent<Signal>).detail).catch(()=>{
        if(local.current) setError('Could not connect to a participant. Leave and rejoin to retry.')
      })
    }
    const end = () => {send({type:'leave-call'}); stop()}
    window.addEventListener('pagehide',end)
    events.addEventListener('message',handle)
    send({type:'call-list'})
    return ()=>{
      events.removeEventListener('message',handle)
      window.removeEventListener('pagehide',end)
      stop()
    }
  },[connected,events,send,stop])

  async function join(camera:boolean) {
    setError('')
    if(!navigator.mediaDevices || !window.RTCPeerConnection) {
      setError('Calls need HTTPS or localhost and a browser with WebRTC.')
      return
    }
    const attempt=++epoch.current
    setPending(true)
    try {
      const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:camera && {width:640,height:360}})
      if(attempt!==epoch.current) { stream.getTracks().forEach(t=>t.stop()); return }
      local.current=stream
      stream.getAudioTracks()[0].onended=()=>{leave();setError('Microphone disconnected.')}
      send({type:'join-call',camera,mic:true})
    } catch {
      setError(camera?'Check camera and microphone permissions, or join with audio only.':'Check your microphone and browser permission.')
      setPending(false)
    }
  }
  function announce(stream:MediaStream) {
    send({type:'media',mic:stream.getAudioTracks()[0].enabled,camera:!!stream.getVideoTracks().length})
  }
  function toggleMic() {
    const stream=local.current
    if(!stream) return
    const mic=stream.getAudioTracks()[0]
    mic.enabled=!mic.enabled
    announce(stream)
  }
  async function toggleCamera() {
    const stream=local.current
    if(!stream) return
    setPending(true)
    setError('')
    try {
      const current=stream.getVideoTracks()[0]
      if(current) { stream.removeTrack(current);current.stop() }
      else {
        const video=await navigator.mediaDevices.getUserMedia({video:{width:640,height:360}})
        const track=video.getVideoTracks()[0]
        if(local.current!==stream) {track.stop();return}
        stream.addTrack(track)
        track.onended=()=>{stream.removeTrack(track); if(local.current===stream) announce(stream)}
      }
      announce(stream)
      await Promise.all([...peers.current.values()].map(p=>p.video?.replaceTrack(stream.getVideoTracks()[0] ?? null)))
    } catch { setError('Camera unavailable. Check your permissions and try again.') }
    finally { setPending(false) }
  }
  return { id,members,local:local.current,peers:peers.current,join,leave,toggleMic,toggleCamera,error,pending }
}
