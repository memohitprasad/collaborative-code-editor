import { randomUUID } from 'node:crypto'
import { WebSocket } from 'ws'

const servers = JSON.parse(process.env.ICE_SERVERS || '[]')
if (!Array.isArray(servers)) throw Error('ICE_SERVERS must be a JSON array')

export function attachCall(room, ws, broadcast) {
  const members = () => [...room.peers].filter(p => p.inCall && p.readyState === WebSocket.OPEN)
  const roster = () => ({
    type:'roster', members:members().map(p=>({id:p.callId,name:p.name,mic:p.mic,camera:p.camera}))
  })
  const leave = () => {
    if (!ws.inCall) return
    ws.inCall = false
    broadcast(roster())
  }
  ws.send(JSON.stringify(roster()))
  ws.once('close',leave)
  return msg => {
    if (msg.type==='call-list') ws.send(JSON.stringify(roster()))
    if (msg.type === 'join-call' && !ws.inCall) {
      if (members().length >= 6) {
        ws.send(JSON.stringify({ type:'call-full' }))
        return
      }
      ws.callId = randomUUID()
      ws.inCall = true
      ws.mic = !!msg.mic
      ws.camera = !!msg.camera
      ws.send(JSON.stringify({ type:'joined-call', id:ws.callId, servers }))
      broadcast(roster())
    } else if (msg.type === 'leave-call') leave()
    else if (ws.inCall && msg.type === 'media') {
      ws.mic = !!msg.mic
      ws.camera = !!msg.camera
      broadcast(roster())
    } else if (ws.inCall && msg.type === 'signal') {
      const target = members().find(p => p.callId === msg.to && p !== ws)
      if (!target) return
      if (msg.description && ['offer','answer'].includes(msg.description.type) && typeof msg.description.sdp==='string')
        target.send(JSON.stringify({ type:'signal', from:ws.callId, description:msg.description }))
      else if (typeof msg.candidate?.candidate === 'string')
        target.send(JSON.stringify({ type:'signal', from:ws.callId, candidate:msg.candidate }))
    }
  }
}
