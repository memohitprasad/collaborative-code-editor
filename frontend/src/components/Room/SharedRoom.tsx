import { Board } from './Board'
import { PanelsTopLeft, Presentation } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { ReviewPanel } from './ReviewPanel'
import { useReviews } from '../../hooks/useReviews'
import { MessageSquareCode, Video, History, Sparkles, X, PhoneOff } from 'lucide-react'
import { useCall } from '../../hooks/useCall'
import { useAssistant } from '../../hooks/useAssistant'
import { Assistant } from './Assistant'
import { Timeline } from './Timeline'
import { CallPanel } from './CallPanel'
import { Access, Explorer } from './Project'
import { useWorkspace } from '../../Workspace'
import { Link } from 'react-router-dom'
import { EditorHeader } from '../Editor/EditorHeader'
import { OutputPanel } from '../Editor/OutputPanel'
import { LoadingSpinner } from '../common/LoadingSpinner'
import { UserList } from '../Presence/UserList'
import { ChatPanel } from '../Chat/ChatPanel'
import { useSession } from '../../hooks/useSession'
import { useLocalRun } from '../../hooks/useLocalRun'
import { useRoom } from '../../hooks/useRoom'

const Editor = lazy(() => import('../Editor/SharedEditor'))

export default function SharedRoom({ code }: { code: string }) {
  const { room, joinRoom, error } = useRoom()
  const session = useSession(room?.roomCode || '')
  const { run, result, running } = useLocalRun()
  const [onBoard,setOnBoard]=useState(false)
  const [assistantOpened,setAssistantOpened]=useState(false)
  const [panel,setPanel]=useState('')
  const review = useReviews(session,panel==='Review')
  const { setFilter, expand, startThread } = review
  const showThread = useCallback((id?:string)=>{
    setFilter('Open')
    expand(id || '')
    setPanel('Review')
    setPeople(false)
    if (!id) startThread()
  },[setFilter,expand,startThread])
  const [timeline,showTimeline]=useState(false)
  const call=useCall(session)
  const ai=useAssistant(session.messages,session.username,session.connected)
  const toggle=(name:string)=>{setPanel(prev=>prev===name?'':name);setPeople(false)}
  const [output, setOutput] = useState(false)
  const [people, setPeople] = useState(false)
  const {account, open} = useWorkspace()
  const { doc, file, username, connected, send, users, role } = session
  const language = file?.language
  function switchView(board:boolean) {
    setOnBoard(board)
    setPeople(false)
    if(matchMedia('(max-width:960px)').matches) setPanel('')
  }
  useEffect(()=>{if(panel==='Assistant') setAssistantOpened(true)},[panel])
  useEffect(()=>{if(connected) send({type:'board',action:'view',active:onBoard})},[onBoard,connected,send])
  useEffect(()=>{ setOutput(false) },[file?.id,language])
  useEffect(() => { void joinRoom(code) }, [code, joinRoom])
  const download = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([doc.getText(file.id).toString()], { type: 'text/plain' }))
    const name = file.path.split('/').pop()!
    link.download = /\.(js|py|java|go|rs|cpp|txt|json|md|css|ts)$/i.test(name) ? name : name+'.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  if (!session.ready || session.denied || !file) return <main className="m-auto text-center p-6">
    {error || session.error || <LoadingSpinner size="lg" message="Connecting to the room…" />}
    {!account && (error || session.error) && <button className="link block mx-auto mt-4" onClick={()=>open('login')}>Sign in</button>}
    <Link to="/" className="block mt-5 text-editor-accent">Back to rooms</Link>
  </main>

  return <main className="flex flex-col h-full min-h-0">
    <EditorHeader roomCode={code} roomName={room!.name} language={language} connected={connected}
      running={running} showChat={panel==='Chat'} onToggleChat={()=>toggle('Chat')}
      onLanguageChange={language => send({ type: 'language', language, file:file.id })}
      onRun={() => { switchView(false); setOutput(true); run(doc.getText(file.id).toString()) }}
      readOnly={role==='viewer'} canRun={language === 'javascript'} />
    <div className="studio-bar">
      <div className="room-views">
        <button aria-pressed={!onBoard} onClick={()=>switchView(false)}><PanelsTopLeft size={15}/>Workspace</button>
        <button aria-label="Collaboration board" aria-pressed={onBoard} title={session.boardUsers.join(', ') || 'Collaboration board'}
          onClick={()=>switchView(true)}><Presentation size={16}/>Board
          {session.boardUsers.length>0 && <span className="review-count">{session.boardUsers.length}</span>}
        </button>
      </div>
      <button aria-pressed={panel==='Call'} onClick={()=>toggle('Call')} disabled={!connected}>
        <Video size={16}/>{call.id?'In call':'Call'} {call.members.length>0 && '('+call.members.length+')'}
      </button>
      {call.id && <button aria-label="Hang up" className="text-editor-red" onClick={call.leave}><PhoneOff size={16}/></button>}
      <button onClick={()=>showTimeline(true)} disabled={!connected}><History size={16}/>Timeline</button>
      <button aria-pressed={panel==='Assistant'} onClick={()=>toggle('Assistant')} disabled={!connected}><Sparkles size={16}/>Assistant</button>
      <button aria-label="Review" aria-pressed={panel==='Review'} onClick={()=>{switchView(false);toggle('Review')}} disabled={!connected}>
        <MessageSquareCode size={16}/>Review
        {review.open.length>0 && <span className="review-count">{review.open.length}</span>}
        {review.mine.length>0 && <span className="text-editor-green">{review.mine.length} for you</span>}
      </button>
      <span className="ml-auto hidden sm:inline muted text-xs">{!connected?'Offline · changes pending':onBoard?'Shared with this room':'Recent edits saved in timeline'}</span>
    </div>
    {timeline && <Timeline key={file.id} file={file} code={code} close={()=>showTimeline(false)}/>}
    {!connected && <div role="alert" className="bg-editor-yellow text-editor-bg text-center py-1">
      {session.error || 'Reconnecting… Keep this tab open to sync your changes.'}
    </div>}
    {session.notice && <button className="p-2 bg-editor-yellow text-editor-bg" onClick={()=>session.setNotice('')}>{session.notice} ×</button>}
    <div className="flex flex-1 min-h-0 relative">
      <aside className={`bg-editor-sidebar border-r border-editor-border flex-col absolute left-0 inset-y-0 md:static z-10 ${people?'flex':onBoard?'hidden':'hidden md:flex'} w-60 max-w-full`}>
        <Explorer session={session} close={()=>switchView(false)}/>
        <div className="overflow-auto border-t border-editor-border max-h-[40%]">
          <UserList users={users} currentUser={username} />
        </div>
        {role==='owner' && <div className="p-2"><Access code={code}/></div>}
      </aside>
      {onBoard && <Board session={session} openFile={id=>{session.select(id);switchView(false)}}/>}
      <div className={(onBoard?'hidden':'flex')+' flex-col min-w-0 flex-1'}>
        <div className="flex bg-editor-sidebar border-b border-editor-border overflow-x-auto shrink-0">
          {session.files.map(f=><button className="tab" key={f.id} aria-pressed={f.id===file.id} onClick={()=>session.select(f.id)}>{f.path}</button>)}
        </div>
        <Suspense fallback={<div className="m-auto"><LoadingSpinner message="Loading editor…" /></div>}>
          <Editor review={review} showThread={showThread} key={file.id} doc={doc} fileId={file.id} readOnly={role==='viewer' || !!session.error} language={language} cursors={session.cursors} onCursor={session.onCursor} />
        </Suspense>
        {output && <OutputPanel running={running} result={result} onClose={() => setOutput(false)} />}
      </div>
      {connected && <aside className={`studio-dock ${panel?'flex':'hidden'}`}>
        <div className="flex items-center justify-between border-b border-editor-border px-3 py-2">
          <strong className="text-sm">{panel}</strong>
          <button className="icon" aria-label="Close panel" onClick={()=>setPanel('')}><X size={16}/></button>
        </div>
        <div className={panel==='Call'?'dock-content':'hidden'}><CallPanel call={call}/></div>
        {assistantOpened && <div className={panel==='Assistant'?'dock-content':'hidden'}><Assistant ai={ai} session={session} shared={()=>setPanel('Chat')}/></div>}
        {(panel==='Review' || review.draft) && <div className={panel==='Review'?'dock-content':'hidden'}>
          <ReviewPanel session={session} review={review} close={()=>setPanel('')}/>
        </div>}
        {panel==='Chat' && <div className="flex-1 min-h-0"><ChatPanel ai={ai} setup={()=>setPanel('Assistant')} messages={session.messages} username={username} onSendMessage={message=>send({type:'chat',message})}/></div>}
      </aside>}
    </div>
    <footer className="flex flex-wrap items-center gap-3 text-sm px-3 py-2 bg-editor-sidebar border-t border-editor-border">
      <Link className="text-editor-accent" to="/">← Leave room</Link>
      <button className="md:hidden" onClick={() => { setPanel(''); setPeople(!people) }}>Files & people</button>
      <span className="capitalize text-editor-green">{role}</span>
      {onBoard?<span className="muted text-xs truncate">Board · {session.board.length} items · {session.boardUsers.length} viewing</span>:<>
      <span className="hidden sm:inline text-gray-400">{language === 'javascript' ? 'Run uses QuickJS in this browser' : 'Editing only · Download to run locally'}</span>
      <button className="ml-auto text-editor-accent" onClick={download}>Download file</button></>}
    </footer>
  </main>
}
