import { lazy, Suspense, useEffect, useState } from 'react'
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
  const [chat, setChat] = useState(false)
  const [output, setOutput] = useState(false)
  const [people, setPeople] = useState(false)
  const {account, open} = useWorkspace()
  const { doc, file, username, connected, send, users, role } = session
  const language = file?.language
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
      running={running} showChat={chat} onToggleChat={() => { setChat(!chat); setPeople(false) }}
      onLanguageChange={language => send({ type: 'language', language, file:file.id })}
      onRun={() => { setOutput(true); run(doc.getText(file.id).toString()) }}
      readOnly={role==='viewer'} canRun={language === 'javascript'} />
    {!connected && <div role="alert" className="bg-editor-yellow text-editor-bg text-center py-1">
      {session.error || 'Reconnecting… Keep this tab open to sync your changes.'}
    </div>}
    {session.notice && <button className="p-2 bg-editor-yellow text-editor-bg" onClick={()=>session.setNotice('')}>{session.notice} ×</button>}
    <div className="flex flex-1 min-h-0 relative">
      <aside className={`bg-editor-sidebar border-r border-editor-border flex-col absolute left-0 inset-y-0 md:static z-10 ${people?'flex':'hidden md:flex'} w-60 max-w-full`}>
        <Explorer session={session} close={()=>setPeople(false)}/>
        <div className="overflow-auto border-t border-editor-border max-h-[40%]">
          <UserList users={users} currentUser={username} />
        </div>
        {role==='owner' && <div className="p-2"><Access code={code}/></div>}
      </aside>
      <div className="flex flex-col min-w-0 flex-1">
        <div className="flex bg-editor-sidebar border-b border-editor-border overflow-x-auto shrink-0">
          {session.files.map(f=><button className="tab" key={f.id} aria-pressed={f.id===file.id} onClick={()=>session.select(f.id)}>{f.path}</button>)}
        </div>
        <Suspense fallback={<div className="m-auto"><LoadingSpinner message="Loading editor…" /></div>}>
          <Editor key={file.id} doc={doc} fileId={file.id} readOnly={role==='viewer' || !!session.error} language={language} cursors={session.cursors} onCursor={session.onCursor} />
        </Suspense>
        {output && <OutputPanel running={running} result={result} onClose={() => setOutput(false)} />}
      </div>
      {chat && connected && <aside className="bg-editor-sidebar border-l border-editor-border absolute right-0 inset-y-0 md:static z-10 w-80 max-w-full">
        <ChatPanel messages={session.messages} username={username} onSendMessage={message => send({ type:'chat', message })}/>
      </aside>}
    </div>
    <footer className="flex flex-wrap items-center gap-3 text-sm px-3 py-2 bg-editor-sidebar border-t border-editor-border">
      <Link className="text-editor-accent" to="/">← Leave room</Link>
      <button className="md:hidden" onClick={() => { setChat(false); setPeople(!people) }}>Files & people</button>
      <span className="capitalize text-editor-green">{role}</span>
      <span className="hidden sm:inline text-gray-400">{language === 'javascript' ? 'Run uses QuickJS in this browser' : 'Editing only · Download to run locally'}</span>
      <button className="ml-auto text-editor-accent" onClick={download}>Download file</button>
    </footer>
  </main>
}
