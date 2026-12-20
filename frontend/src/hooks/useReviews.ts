import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as Y from 'yjs'
import type { useSession } from './useSession'

type Post = { body:string; author:string; time:number }
type Anchor = { file:string; first:Y.RelativePosition; last:Y.RelativePosition; quote:string }
export type Thread = Post & Anchor & {
  id:string; status:'open'|'resolved'|'applied'; closedBy?:string
  suggestion:string|null; assignee:string; replies:Post[]
}
export type SelectionReader = () => {file:string; start:number; end:number} | undefined
export type Location = {file:string; start:number; end:number}

function locate(doc:Y.Doc, anchor:Anchor) {
  const text = doc.getText(anchor.file)
  const position = (p:Y.RelativePosition) =>
    Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(p), doc)
  const a = position(anchor.first), b = position(anchor.last)
  if (a?.type !== text || b?.type !== text || a.index >= b.index) return
  return { file:anchor.file, start:a.index, end:b.index }
}

export function useReviews(session:ReturnType<typeof useSession>, visible:boolean) {
  const {doc,threads,reviewName,send,events,connected,files,setNotice} = session
  const read = useRef<SelectionReader>()
  const [draft,setDraft] = useState<Anchor>()
  const [target,jump] = useState<Location>()
  const [filter,setFilter] = useState<'Open'|'Mine'|'Closed'>('Open')
  const [expanded,expand] = useState('')
  const [revision,refresh] = useState(0)
  const presence = JSON.stringify(session.users.map(u=>u.username))
  useEffect(()=>{
    if (visible && connected) send({type:'review',action:'recipients'})
  }, [visible,connected,send,presence,draft,expanded])
  useEffect(()=>{
    if (!threads.length && !draft) return
    let frame = 0
    const update = () => {
      if (!frame) frame = requestAnimationFrame(()=>{ frame=0; refresh(n=>n+1) })
    }
    doc.on('update', update)
    return ()=>{doc.off('update', update); cancelAnimationFrame(frame)}
  },[doc,threads.length,draft])
  useEffect(()=>{
    const saved = (event:Event) => {
      const {type,action,id} = (event as CustomEvent).detail
      if (type !== 'review-saved') return
      if (action === 'create') setDraft(undefined)
      if (action !== 'reply') {
        setFilter(action === 'apply' || action === 'resolve' ? 'Closed' : 'Open')
        expand(id)
      }
    }
    events.addEventListener('message',saved)
    return ()=>events.removeEventListener('message',saved)
  },[events])
  useEffect(()=>{
    if (draft && !files.some(f=>f.id===draft.file)) setDraft(undefined)
  },[draft,files])

  const items = useMemo(()=>{
    const contents = new Map<string,string>()
    const lines = new Map<string,number[]>()
    function lineAt(file:string,text:string,offset:number) {
      // Index line breaks just once per file even if many threads share it.
      if (!lines.has(file)) {
        const breaks:number[] = []
        for (let i=text.indexOf('\n');i>=0;i=text.indexOf('\n',i+1)) breaks.push(i)
        lines.set(file,breaks)
      }
      const breaks = lines.get(file)!
      let low=0, high=breaks.length
      while (low<high) {
        const mid = (low+high)>>>1
        if (breaks[mid]<offset) low=mid+1
        else high=mid
      }
      return low+1
    }
    return threads.map(t=>{
      const loc = locate(doc,t)
      let line = 0, current = false
      if (loc) {
        if (!contents.has(t.file)) contents.set(t.file,doc.getText(t.file).toString())
        const text = contents.get(t.file)!
        current = text.slice(loc.start,loc.end) === t.quote
        if (visible) line = lineAt(t.file,text,loc.start)
      }
      return {t,loc,current,line}
    })
  },[doc,threads,revision,visible])
  const open = useMemo(()=>items.filter(({t})=>t.status === 'open'),[items])
  const mine = open.filter(({t})=>t.assignee === reviewName)
  const closed = items.filter(({t})=>t.status !== 'open')
  const startThread = useCallback(()=>{
    if (draft) return
    if (!connected) return setNotice('Reconnect to start a review.')
    const selected = read.current?.()
    if (!selected || selected.start === selected.end) return setNotice('Select code or place the cursor on a nonempty line.')
    const {start,end,file} = selected
    if (end-start > 1500) return setNotice('Select up to 1,500 characters for review.')
    const text = doc.getText(file)
    setNotice('')
    setDraft({file,quote:text.toString().slice(start,end),
      first:Y.createRelativePositionFromTypeIndex(text,start),
      last:Y.createRelativePositionFromTypeIndex(text,end,-1)})
  },[draft,connected,doc,setNotice])
  function submit(body:string,suggestion:string|null,assignee:string) {
    if (!draft) return
    const loc = locate(doc,draft)
    if (!loc || doc.getText(draft.file).toString().slice(loc.start,loc.end) !== draft.quote)
      return setNotice('The selection changed. Cancel and select the current code.')
    send({type:'review',action:'create',file:draft.file,start:loc.start,quote:draft.quote,
      anchor:JSON.stringify([draft.first,draft.last]),body,suggestion,assignee})
    return true
  }
  return {read,draft,setDraft,startThread,submit,open,mine,closed,expanded,expand,filter,setFilter,target,jump}
}
