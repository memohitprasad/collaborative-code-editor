import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, MessageSquarePlus, CornerDownRight, MapPin, UserRound } from 'lucide-react'
import type { Thread, useReviews } from '../../hooks/useReviews'
import type { useSession } from '../../hooks/useSession'

type Session = ReturnType<typeof useSession>
type Reviews = ReturnType<typeof useReviews>
type Props = {session:Session; review:Reviews}

function Assignee({session, value, change}:{session:Session;value:string;change:(s:string)=>void}) {
  return <label className="review-assignee"><UserRound size={14}/> Hand off
    <select aria-label="Hand off to" value={value} onChange={e=>change(e.target.value)}
      onFocus={()=>session.send({type:'review',action:'recipients'})}>
      <option value="">Unassigned</option>
      {value && !session.recipients.includes(value) && <option value={value}>{value}</option>}
      {session.recipients.map(name=><option key={name} value={name}>{name}{name===session.reviewName?' (you)':''}</option>)}
    </select>
  </label>
}

function Composer({session,review}:Props) {
  const draft = review.draft!
  const [suggest,setSuggest] = useState(false)
  const [replacement,replace] = useState(draft.quote)
  const [body,write] = useState('')
  const [assignee,assign] = useState('')
  const [pending,wait] = useState(false)
  useEffect(()=>{
    const reset = (event:Event)=>{
      if ((event as CustomEvent).detail.type==='review-error') wait(false)
    }
    session.events.addEventListener('message',reset)
    return ()=>session.events.removeEventListener('message',reset)
  },[session.events])
  return <form className="review-card space-y-3" onSubmit={e=>{
    e.preventDefault()
    if (review.submit(body,suggest?replacement:null,assignee)) wait(true)
  }}>
    <div className="text-xs muted">New thread · {session.files.find(f=>f.id===draft.file)?.path}</div>
    <pre>{draft.quote}</pre>
    <textarea autoFocus aria-label="Review comment" placeholder="What should the team check?" required maxLength={700}
      rows={3} value={body} onChange={e=>write(e.target.value)}/>
    <label className="flex gap-2 items-center"><input type="checkbox" checked={suggest}
      onChange={e=>setSuggest(e.target.checked)}/>Suggest an edit</label>
    {suggest && <>
      <textarea aria-label="Replacement code" rows={4} maxLength={1500} className="font-mono" spellCheck={false}
        value={replacement} onChange={e=>replace(e.target.value)}/>
      {replacement==='' && <p className="text-editor-yellow">Applying this deletes the selected code.</p>}
    </>}
    <Assignee session={session} value={assignee} change={assign}/>
    <div className="flex gap-4">
      <button className="primary" disabled={pending || !body.trim() || (suggest && replacement===draft.quote)}>Post review</button>
      <button className="link" type="button" onClick={()=>review.setDraft(undefined)}>Cancel</button>
    </div>
  </form>
}

function Actions({t,session,current}:{t:Thread;session:Session;current:boolean}) {
  const [body,write] = useState('')
  const [confirm,ask] = useState(false)
  const [pending,wait] = useState(false)
  const act = (action:string,extra?:object)=>session.send({type:'review',action,id:t.id,...extra})
  useEffect(()=>{
    const ack = (event:Event)=>{
      const msg = (event as CustomEvent).detail
      if (msg.type==='review-error') wait(false)
      if (msg.type==='review-saved' && msg.id===t.id && msg.action==='reply') {write(''); wait(false)}
    }
    session.events.addEventListener('message',ack)
    return ()=>session.events.removeEventListener('message',ack)
  },[session.events,t.id])
  useEffect(()=>{ if (!current) ask(false) },[current])
  const editor = session.role!=='viewer'
  return <>
    {t.replies.map((r,i)=><div className="review-reply" key={i}>
      <strong>{r.author}</strong> <time className="muted text-xs">{new Date(r.time).toLocaleString()}</time>
      <p>{r.body}</p>
    </div>)}
    {t.replies.length<12 && <form className="flex gap-1" onSubmit={e=>{
      e.preventDefault()
      act('reply',{body}); wait(true)
    }}>
      <textarea rows={1} aria-label="Reply" placeholder="Write a reply" value={body} maxLength={700}
        onChange={e=>write(e.target.value)}/>
      <button className="icon link" disabled={!body.trim() || pending} aria-label="Send reply"><CornerDownRight size={16}/></button>
    </form>}
    {t.status==='open' ? editor ? <>
      <Assignee session={session} value={t.assignee} change={assignee=>act('assign',{assignee})}/>
      <div className="flex flex-wrap gap-3 items-center">
        {t.suggestion!==null && current && (confirm ? <>
          <button className="primary" onClick={()=>act('apply')}>{t.suggestion?'Confirm replacement':'Confirm deletion'}</button>
          <button className="link" onClick={()=>ask(false)}>Cancel</button>
        </> : <button className="primary" onClick={()=>ask(true)}>Apply suggestion</button>)}
        {!confirm && <button className="link" onClick={()=>act('resolve')}>Resolve</button>}
      </div>
    </> : <p className="muted">An editor can apply or resolve this review.</p> :
      <div className="flex gap-2 justify-between"><span className="text-editor-green">
        {t.status==='applied'?'Applied':'Resolved'} by {t.closedBy}</span>
        {editor && t.status==='resolved' && <button className="link" onClick={()=>act('reopen')}>Reopen</button>}
      </div>}
  </>
}

function Card({session,review,item,close}:Props & {item:Reviews['open'][number];close:()=>void}) {
  const {t,loc,line,current} = item
  const expanded = t.id===review.expanded
  const ref = useRef<HTMLElement>(null)
  useEffect(()=>{ if (expanded) ref.current?.scrollIntoView({block:'nearest'}) },[expanded])
  const path = session.files.find(f=>f.id===t.file)?.path
  return <article className="review-card space-y-2" ref={ref}>
    <button className="flex gap-2 text-left items-center w-full link" disabled={!loc} onClick={()=>{
      if (!loc) return
      session.select(t.file); review.jump({...loc})
      if (matchMedia('(max-width:960px)').matches) close()
    }}><MapPin size={14} className="shrink-0"/>{path}{line ? ' · L'+line : ''}</button>
    <div className="text-xs muted"><strong>{t.author}</strong> · {new Date(t.time).toLocaleString()}</div>
    <p>{t.body}</p>
    <div className="flex gap-2 items-center flex-wrap">
      <button className="link flex items-center" aria-expanded={expanded} onClick={()=>review.expand(expanded?'':t.id)}>
        {expanded?<ChevronDown size={15}/>:<ChevronRight size={15}/>}
        {t.suggestion!==null?'Suggestion':'Thread'} · {t.replies.length} {t.replies.length===1?'reply':'replies'}
      </button>
      {t.assignee && <span className="ml-auto text-xs text-editor-green">→ {t.assignee}</span>}
    </div>
    {!current && t.status==='open' && <p className="text-editor-yellow">Code changed · check the original selection</p>}
    {expanded && <>
      <div className="text-xs muted">Original</div>
      <pre className={t.suggestion!==null?'removed':''}>{t.quote}</pre>
      {t.suggestion!==null && <>
        <div className="text-xs muted">Suggested change</div>
        <pre className="added">{t.suggestion || 'Delete selection'}</pre>
      </>}
      <Actions session={session} t={t} current={current}/>
    </>}
  </article>
}

export function ReviewPanel({session,review,close}:Props & {close:()=>void}) {
  const groups = {Open:review.open,Mine:review.mine,Closed:review.closed}
  const items = groups[review.filter]
  return <div className="review-panel">
    {review.draft ? <Composer session={session} review={review}/> :
      <button className="tool w-full" onClick={review.startThread}><MessageSquarePlus size={15}/>New thread</button>}
    <div className="review-tabs">
      {(['Open','Mine','Closed'] as const).map(key=>
        <button key={key} aria-pressed={key===review.filter} onClick={()=>review.setFilter(key)}>{key} {groups[key].length}</button>)}
    </div>
    {!items.length && <p className="muted text-center py-3">{review.filter==='Open' ?
      'Select code or place the cursor on a line, then choose New thread.' :
      review.filter==='Mine'?'No open reviews assigned to you.':'No closed reviews yet.'}</p>}
    {items.map(item=><Card key={item.t.id} item={item} session={session} review={review} close={close}/>)}
  </div>
}
