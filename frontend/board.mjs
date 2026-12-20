import { randomUUID } from 'node:crypto'

// Each completed gesture is an independent room operation. Partial strokes only
// travel to peers. The board never enters a source file or its revision log.
export function boards(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS board_items (
    room TEXT NOT NULL, id TEXT NOT NULL, item TEXT NOT NULL, PRIMARY KEY(room,id)
  )`)
  const all=db.prepare('SELECT item FROM board_items WHERE room=? ORDER BY rowid')
  const get=db.prepare('SELECT item FROM board_items WHERE room=? AND id=?')
  const add=db.prepare('INSERT INTO board_items VALUES(?,?,?)')
  const update=db.prepare('UPDATE board_items SET item=? WHERE room=? AND id=?')
  const drop=db.prepare('DELETE FROM board_items WHERE room=? AND id=?')
  const count=db.prepare('SELECT count(*) AS n FROM board_items WHERE room=?')
  const valid=(n,limit)=>Number.isInteger(n) && n>=0 && n<=limit
  function handle(room,ws,msg,broadcast){
    const {code}=ws
    const fail=message=>ws.send(JSON.stringify({type:'notice',message}))
    if(msg.action==='view'){
      ws.onBoard=msg.active===true
      broadcast({type:'board-users',names:[...room.peers].filter(p=>p.onBoard).map(p=>p.name)})
      return
    }
    if(msg.action==='cancel'){
      broadcast({type:'board-preview',author:ws.name},ws)
      return
    }
    if(ws.role==='viewer') return fail('Viewers can only read the board.')
    if(msg.action==='delete' || msg.action==='move'){
      const row=typeof msg.id==='string' && get.get(code,msg.id)
      if(!row) return fail('This item was removed.')
      if(msg.action==='delete'){
        drop.run(code,msg.id)
        broadcast({type:'board-delete',id:msg.id})
        return
      }
      const item=JSON.parse(row.item)
      if(!Number.isInteger(msg.dx)||!Number.isInteger(msg.dy)) return fail('Invalid position.')
      const points=item.points.map((p,i)=>p+(i%2?msg.dy:msg.dx))
      if(!points.every((p,i)=>valid(p,i%2?800:1280))) return fail('Keep the item on the board.')
      item.points=points
      update.run(JSON.stringify(item),code,msg.id)
      broadcast({type:'board-item',item})
      return
    }
    if(!['add','preview'].includes(msg.action)) return fail('Unknown board action.')
    const {kind,points,color}=msg
    if(!['pen','box','arrow','note','file'].includes(kind) || !valid(color,4) ||
      !Array.isArray(points) || points.length%2 || points.length>512 ||
      (kind==='pen'?points.length<4:points.length!==(['file','note'].includes(kind)?2:4)) ||
      !points.every((p,i)=>valid(p,i%2?800:1280))) return fail('Invalid board item.')
    const item={id:randomUUID(),kind,points,color,author:ws.name}
    if(kind==='note'){
      if(typeof msg.text!=='string' || !msg.text.trim() || msg.text.length>160) return fail('Write a note of up to 160 characters.')
      item.text=msg.text.trim()
    }
    if(kind==='file'){
      const file=room.files.find(f=>f.id===msg.file)
      if(!file) return fail('File no longer exists.')
      item.file=file.id
    }
    if(msg.action==='preview'){
      broadcast({type:'board-preview',author:ws.name,item},ws)
      return
    }
    if(count.get(code).n>=300) return fail('Board full. Erase an item before adding more.')
    add.run(code,item.id,JSON.stringify(item))
    broadcast({type:'board-item',item,finish:ws.name})
  }
  return {handle,list:code=>all.all(code).map(row=>JSON.parse(row.item))}
}
