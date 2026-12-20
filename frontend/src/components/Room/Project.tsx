import { useState, useEffect } from 'react'
import { ChevronRight, FileCode2, FilePlus2, Folder, Pencil, Trash2, Users } from 'lucide-react'
import { Dialog, request } from '../../Workspace'
import type { ProjectFile, Role, useSession } from '../../hooks/useSession'
type Session = ReturnType<typeof useSession>
type Member = {username: string; displayName: string; role: Role}

export function Access({code}: {code: string}) {
  const [open, setOpen] = useState(false)
  const [members, setMembers] = useState<Member[]>([])
  const [error, setError] = useState('')
  const url = 'rooms/'+code+'/members'
  async function load(body?: object) {
    setError('')
    try { setMembers(await request<Member[]>(url, body)) }
    catch(e) { setError((e as Error).message) }
  }
  return <>
    <button className="tool w-full" onClick={()=>{setOpen(true); void load()}}><Users size={15}/>Manage access</button>
    {open && <Dialog title="Manage access" close={()=>setOpen(false)}>
      <p className="muted text-sm">Add a registered username, then share the room link. Viewers can read files and use chat.</p>
      <form className="my-4 space-y-3" onSubmit={e=>{
        e.preventDefault()
        void load(Object.fromEntries(new FormData(e.currentTarget)))
        e.currentTarget.reset()
      }}>
        <label>Username<input name="username" required placeholder="Teammate username"/></label>
        <div className="flex gap-2"><select className="flex-1" name="role" aria-label="New member role">
          <option value="viewer">Viewer</option><option value="editor">Editor</option>
        </select><button className="primary">Add member</button></div>
      </form>
      {error && <p role="alert">{error}</p>}
      {members.map(m=><div key={m.username} className="room-link">
        <span className="truncate flex-1">@{m.username}</span>
        {m.role==='owner' ? 'Owner' : <select aria-label={'Role for '+m.username} value={m.role}
          onChange={e=>void load({username:m.username,role:e.target.value})}>
          <option value="editor">Editor</option><option value="viewer">Viewer</option><option value="remove">Remove access</option>
        </select>}
      </div>)}
    </Dialog>}
  </>
}

function Tree({prefix='', session, choose}: {prefix?:string;session:Session;choose:(id:string)=>void}) {
  const [folded,fold] = useState<string[]>([])
  const files = session.files.filter(f=>f.path.startsWith(prefix))
  const children = files.filter(f=>!f.path.slice(prefix.length).includes('/'))
  const dirs = [...new Set(files.filter(f=>!children.includes(f)).map(f=>f.path.slice(prefix.length).split('/')[0]))].sort()
  return <>
    {dirs.map(dir=><div key={dir}>
      <button className="file" aria-expanded={!folded.includes(dir)}
        onClick={()=>fold(folded.includes(dir)?folded.filter(x=>x!==dir):[...folded,dir])}>
        <ChevronRight size={13} className={folded.includes(dir)?'':'rotate-90'}/><Folder size={15}/>{dir}
      </button>
      {!folded.includes(dir) && <div className="ml-3 border-l border-editor-border"><Tree prefix={prefix+dir+'/'} session={session} choose={choose}/></div>}
    </div>)}
    {children.map(f=><button key={f.id} className="file" title={f.path} aria-pressed={session.file.id===f.id} onClick={()=>choose(f.id)}>
      <FileCode2 size={15}/><span className="truncate">{f.path.slice(prefix.length)}</span>
    </button>)}
  </>
}

export function Explorer({session, close}: {session:Session;close:()=>void}) {
  const {file,files,role,send,connected} = session
  const [action,setAction] = useState<{title:string;type:string;target:ProjectFile}>()
  const editable = connected && role!=='viewer'
  useEffect(()=>{setAction(undefined)},[role])
  return <>
    <div className="flex items-center px-3 py-2 gap-1">
      <span className="muted uppercase tracking-widest text-xs mr-auto">Explorer</span>
      {editable && [['New file','create',FilePlus2],['Rename file','rename',Pencil],['Delete file','delete',Trash2]].map(([title,type,Icon])=>
        <button className="icon" key={String(type)} title={String(title)} aria-label={String(title)}
          disabled={type==='delete' && files.length===1}
          onClick={()=>setAction({title:String(title),type:String(type),target:file})}><Icon size={15}/></button>)}
    </div>
    <div className="overflow-auto flex-1 min-h-0"><Tree session={session} choose={id=>{session.select(id);close()}}/></div>
    {action && <Dialog title={action.title} close={()=>setAction(undefined)}>
      <form className="space-y-4" onSubmit={e=>{
        e.preventDefault()
        send({type:action.type, file:action.target.id, path:new FormData(e.currentTarget).get('path')})
        setAction(undefined)
        close()
      }}>
        {action.type==='delete'?<p className="break-words">Delete {action.target.path} for everyone in this room? This cannot be undone.</p>:<>
          <label>File path<input required maxLength={120} name="path" defaultValue={action.type==='rename'?action.target.path:''} placeholder="src/utils.js"/></label>
          <p className="muted text-sm">Use a slash to create a folder, for example src/utils.js.</p></>}
        <button className="primary" disabled={!editable}>{action.title}</button>
      </form>
    </Dialog>}
  </>
}
