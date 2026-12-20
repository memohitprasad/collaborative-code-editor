import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { ArrowUpRight, Eraser, FileCode2, MousePointer2, Pencil, Square, StickyNote } from 'lucide-react'
import type { useSession } from '../../hooks/useSession'
import { Dialog } from '../../Workspace'

type Session=ReturnType<typeof useSession>
type Kind='pen'|'box'|'arrow'|'note'|'file'
type Tool=Kind|'move'|'erase'
export type BoardItem={id:string;kind:Kind;points:number[];color:number;author:string;text?:string;file?:string}
const tools=[
  ['move','Select and move',MousePointer2],['pen','Pen',Pencil],['box','Rectangle',Square],
  ['arrow','Arrow',ArrowUpRight],['note','Sticky note',StickyNote],['file','Pin active file',FileCode2],['erase','Eraser',Eraser]
] as const
const colors=['var(--accent)','var(--good)','var(--warning)','var(--error)','var(--ink)']
const colorNames=['Accent','Green','Amber','Red','Text']
const clamp=(x:number,min:number,max:number)=>Math.min(max,Math.max(min,Math.round(x)))
function coords(e:PointerEvent<SVGSVGElement>){
  const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse())
  return [clamp(p.x,0,1280),clamp(p.y,0,800)]
}

function Shape({item,files}:{item:BoardItem;files:Session['files']}) {
  const {kind,points}=item
  const [x,y,u,v]=points
  const color=colors[item.color]
  const title=<title>{item.author} · {kind}</title>
  if(kind==='file' || kind==='note'){
    const file=files.find(f=>f.id===item.file)
    const h=kind==='file'?65:162
    return <foreignObject x={clamp(x,0,1280-226)} y={clamp(y,0,800-h)} width={226} height={h} style={{color}}>
      <div className="board-note">
        <div>{kind==='file'?'↗ '+(file?.path||'File removed'):item.text}</div>
        <small>{item.author}</small>
      </div>
    </foreignObject>
  }
  const degrees=Math.atan2(v-y,u-x)*180/Math.PI
  return <g fill="none" stroke={color} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round">
    {title}
    {kind==='pen' && <polyline points={points.join(' ')}/>}
    {kind==='box' && <rect x={Math.min(x,u)} y={Math.min(y,v)} width={Math.abs(u-x)} height={Math.abs(v-y)}
      rx={10} fill={color} fillOpacity={0.09}/>}
    {kind==='arrow' && <>
      <line x1={x} y1={y} x2={u} y2={v}/>
      <path d="M -16 -9 L 0 0 L -16 9" transform={'translate('+u+' '+v+') rotate('+degrees+')'}/>
    </>}
  </g>
}

type Gesture={pointer:number;item:BoardItem;origin:number[];start:number[];time:number;move:boolean}
export function Board({session,openFile}:{session:Session;openFile:(id:string)=>void}){
  const {board,files,events,send,username,role,connected}=session
  const edit=role!=='viewer' && connected
  const [tool,pick]=useState<Tool>('pen')
  const [color,tint]=useState(0)
  const [note,setNote]=useState<number[]>()
  const gesture=useRef<Gesture>()
  const [draft,draw]=useState<BoardItem>()
  const [ghosts,preview]=useState(new Map<string,BoardItem>())
  const [zoom,scale]=useState(1)
  const post=(action:string,data:object={})=>send({type:'board',action,...data})

  useEffect(()=>{
    const timers=new Map<string,number>()
    const onEvent=(e:Event)=>{
      const {type,author,item}=(e as CustomEvent).detail
      if(type!=='board-preview') return
      clearTimeout(timers.get(author))
      function forget(){
        preview(prev=>{const next=new Map(prev);next.delete(author);return next})
        timers.delete(author)
      }
      if(item){
        preview(prev=>new Map(prev).set(author,item))
        timers.set(author,window.setTimeout(forget,2500))
      } else forget()
    }
    events.addEventListener('message',onEvent)
    return ()=>{
      events.removeEventListener('message',onEvent)
      timers.forEach(timer=>clearTimeout(timer))
      send({type:'board',action:'cancel'})
    }
  },[events,send])
  useEffect(()=>{
    if(!edit){ gesture.current=undefined;draw(undefined);setNote(undefined);pick('move') }
  },[edit])

  function down(e:PointerEvent<SVGSVGElement>){
    if(gesture.current || e.button!==0) return
    const start=coords(e)
    const id=(e.target as Element).closest('[data-board-id]')?.getAttribute('data-board-id')
    const hit=board.find(item=>item.id===id)
    if(!edit){
      if(hit?.file && files.some(f=>f.id===hit.file)) openFile(hit.file)
      return
    }
    if(tool==='erase'){if(hit) post('delete',{id});return}
    if(tool==='note'){setNote(start);return}
    if(tool==='file'){post('add',{kind:tool,points:start,color,file:session.file.id});pick('move');return}
    if(tool==='move' && !hit) return
    const item:BoardItem=tool==='move'?hit!:{kind:tool,color,points:[...start,...start],id:'draft',author:username}
    gesture.current={pointer:e.pointerId,start,item,origin:item.points,time:0,move:tool==='move'}
    e.currentTarget.setPointerCapture(e.pointerId)
    draw(item)
  }

  function move(e:PointerEvent<SVGSVGElement>){
    const g=gesture.current
    if(!g || g.pointer!==e.pointerId) return
    const pos=coords(e)
    let points:number[]
    if(g.move){
      const delta=pos.map((p,i)=>{
        const values=g.origin.filter((_,j)=>j%2===i)
        return clamp(p-g.start[i],-Math.min(...values),(i?800:1280)-Math.max(...values))
      })
      points=g.origin.map((p,i)=>p+delta[i%2])
    } else if(g.item.kind==='pen'){
      const prev=g.item.points
      if(Math.hypot(pos[0]-prev[prev.length-2],pos[1]-prev[prev.length-1])<2) return
      // Thin long strokes to bound the payload while preserving both ends.
      points=[...(prev.length>=512?prev.filter((_,i)=>i%4<2):prev),...pos]
    } else points=[...g.start,...pos]
    g.item={...g.item,points}
    draw(g.item)
    if(!g.move && performance.now()-g.time>85){
      g.time=performance.now()
      post('preview',g.item)
    }
  }

  function end(e:PointerEvent<SVGSVGElement>,cancel=false){
    const g=gesture.current
    if(!g || e.pointerId!==g.pointer) return
    if(!cancel) move(e)
    gesture.current=undefined
    draw(undefined)
    if(cancel){post('cancel');return}
    if(g.move){
      const dx=g.item.points[0]-g.origin[0],dy=g.item.points[1]-g.origin[1]
      if(dx || dy) post('move',{id:g.item.id,dx,dy})
      else if(g.item.file && files.some(f=>f.id===g.item.file)) openFile(g.item.file)
    } else {
      const [x,y,u,v]=g.item.points
      if(g.item.kind!=='pen' && x===u && y===v) post('cancel')
      else post('add',g.item)
    }
  }

  return <section className="board-shell" aria-label="Shared design board">
    <div className="board-tools">
      {edit ? <>
        {tools.map(([id,name,Icon])=><button key={id} className="icon" aria-pressed={tool===id} aria-label={name}
          title={id==='file'?'Pin '+session.file.path:name} onClick={()=>pick(id)}><Icon size={18}/></button>)}
        <span className="board-divider"/>
        {colors.map((c,i)=><button key={c} className="board-color" aria-label={colorNames[i]+' ink'} aria-pressed={color===i}
          title={colorNames[i]} style={{color:c}} onClick={()=>tint(i)}/>)}
      </>:<span className="text-xs muted">{connected?'Read-only board':'Offline · drawing paused'}</span>}
      <span className="board-divider"/>
      <button className="icon" aria-label="Zoom out" disabled={zoom===1} onClick={()=>scale(zoom-0.5)}>−</button>
      <button className="text-xs" onClick={()=>scale(1)} title="Fit board">{zoom*100}%</button>
      <button className="icon" aria-label="Zoom in" disabled={zoom===3} onClick={()=>scale(zoom+0.5)}>+</button>
    </div>
    <div className="board-scroll">
      <div style={{width:zoom*100+'%',height:zoom*100+'%'}} className="board-stage">
        <svg viewBox="0 0 1280 800" aria-label="Drawing canvas" className={'board-page '+tool}
          onPointerDown={down} onPointerMove={move} onPointerUp={e=>end(e)}
          onPointerCancel={e=>end(e,true)} onLostPointerCapture={e=>end(e,true)}>
          <defs><pattern id="gridDots" width="25" height="25" patternUnits="userSpaceOnUse">
            <circle cx="12.5" cy="12.5" r="1.3" fill="var(--sub)" opacity=".3"/>
          </pattern></defs>
          <rect width="1280" height="800" fill="url(#gridDots)"/>
          {board.map(item=><g data-board-id={item.id} data-kind={item.kind} key={item.id}>
            <Shape item={draft?.id===item.id?draft:item} files={files}/>
          </g>)}
          <g opacity=".65" pointerEvents="none">
            {[...ghosts].map(([author,item])=><Shape key={author} item={item} files={files}/>)}
            {draft?.id==='draft' && <Shape item={draft} files={files}/>}
          </g>
        </svg>
      </div>
    </div>
    <div className="board-hint">{edit ? ({
      pen:'Drag to sketch together',box:'Drag to draw a rectangle',arrow:'Drag to connect ideas',
      note:'Click to place a sticky note',file:'Click to pin '+session.file.path,
      move:'Drag items to move them or click a pinned file to open it',erase:'Click an item to remove it for everyone'
    })[tool]:'Click a pinned file to open it'}</div>
    {note && <Dialog title="New sticky note" close={()=>setNote(undefined)}>
      <form className="ai-form" onSubmit={e=>{
        e.preventDefault()
        const text=String(new FormData(e.currentTarget).get('note')).trim()
        if(!text) return
        post('add',{kind:'note',color,points:note,text});setNote(undefined);pick('move')
      }}>
        <textarea name="note" required autoFocus rows={4} aria-label="Note text" maxLength={160} placeholder="Add an idea for the team"/>
        <button className="primary">Add note</button>
      </form>
    </Dialog>}
  </section>
}
