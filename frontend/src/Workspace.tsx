import { Fragment, useState, useContext, useEffect, useRef, createContext, type ReactNode } from 'react'
import { Check, Palette, UserRound, X, LockKeyhole, FolderClosed } from 'lucide-react'
import { Link } from 'react-router-dom'

type Profile = { username: string; displayName: string; theme: string }
const standalone = import.meta.env.VITE_BACKEND !== 'spring'
export const themes = [
  { id:'dusk', name:'Midnight', colors:['#121823','#79b8ff','#d5a4ff','#72dfbe'] },
  { id:'paper', name:'Daylight', colors:['#ffffff','#1c60bb','#903db0','#087260'] },
  { id:'forest', name:'Evergreen', colors:['#0e211e','#65dfb4','#e9bf87','#bee491'] },
  { id:'violet', name:'Amethyst', colors:['#211a34','#c9a8ff','#fa93ca','#85e2ef'] },
  { id:'contrast', name:'High contrast', colors:['#000000','#ffff00','#ff99ff','#00ffff'] },
  { id:'system', name:'Follow system', colors:['#121823','#ffffff','#79b8ff','#1c60bb'] }
]

export async function request<T>(path: string, body?: object, method='POST'): Promise<T> {
  const res = await fetch('/api/v1/' + path, body ? {method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {})
  const data = await res.json()
  if (!res.ok) throw Error(data.message || 'Request failed')
  return data
}

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} aria-label={title} onCancel={close} className="modal">
    <div className="flex items-center justify-between mb-5"><h2 className="text-xl font-semibold">{title}</h2>
      <button className="tool" aria-label="Close" onClick={close}><X size={18}/></button></div>
    {children}
  </dialog>
}

const Workspace = createContext<{
  account: Profile | null; palette: string; open: (panel: string) => void
}>({ account:null, palette:'dusk', open:()=>{} })
export const useWorkspace = () => useContext(Workspace)

export function WorkspaceProvider({children}: {children: ReactNode}) {
  const [account,setAccount] = useState<Profile|null>(null)
  const [loaded,setLoaded] = useState(!standalone)
  const [panel,open] = useState('')
  const [error,setError] = useState('')
  const [pending,setPending] = useState(false)
  const [theme,setTheme] = useState(localStorage.getItem('cc-theme') || 'dusk')
  const [preview,setPreview] = useState('')
  const [light,setLight] = useState(matchMedia('(prefers-color-scheme: light)').matches)
  const current = preview || account?.theme || theme
  const palette = current === 'system' ? (light ? 'paper' : 'dusk') : current
  const close = () => { open(''); setPreview(''); setError('') }
  useEffect(() => {
    if (standalone) request<Profile|null>('me').then(setAccount).catch(()=>setAccount(null)).finally(()=>setLoaded(true))
    const media = matchMedia('(prefers-color-scheme: light)')
    const update = () => setLight(media.matches)
    media.addEventListener('change',update)
    return () => media.removeEventListener('change',update)
  },[])
  useEffect(() => { document.documentElement.dataset.theme = palette },[palette])

  async function submit(path: string, data: object) {
    setPending(true)
    try {
      const result = await request<Profile|null>(path,data,path==='me'?'PATCH':'POST')
      setAccount(result)
      close()
      if (location.pathname.startsWith('/room/') && (path !== 'me' || !('theme' in data))) location.reload()
    } catch (e) { setError((e as Error).message) }
    finally { setPending(false) }
  }
  const signup = panel === 'signup'
  return <Workspace.Provider value={{account,palette,open}}>
    {loaded && <Fragment key={account?.username || 'guest'}>{children}</Fragment>}
    {panel === 'themes' && <Dialog title="Color theme" close={close}>
      <div className="grid grid-cols-2 gap-3" onMouseLeave={()=>setPreview('')}>
        {themes.map(t => <button key={t.id} disabled={pending} className="swatch" aria-pressed={(account?.theme || theme) === t.id}
          onMouseEnter={()=>setPreview(t.id)} onFocus={()=>setPreview(t.id)}
          onClick={()=>{
            if(account) void submit('me',{theme:t.id})
            else { localStorage.setItem('cc-theme',t.id); setTheme(t.id); close() }
          }}>
          <span className="sample" style={{background:t.colors[0]}}>
            <span style={{color:t.colors[2]}}>const </span><span style={{color:t.colors[1]}}>x = </span>
            <span style={{color:t.colors[3]}}>'hi'</span>
          </span>
          <span className="flex justify-between items-center">{t.name}{(account?.theme || theme) === t.id && <Check size={16}/>}</span>
        </button>)}
      </div>
      {error && <p role="alert">{error}</p>}
    </Dialog>}
    {panel && panel !== 'themes' && <Dialog title={account ? 'Your profile' : signup ? 'Create account' : 'Sign in'} close={close}>
      <form className="space-y-4" onSubmit={e=>{
        e.preventDefault()
        const data = Object.fromEntries(new FormData(e.currentTarget))
        void submit(account ? 'me' : panel, signup ? {...data,theme} : data)
      }}>
        {account ? <>
          <p className="muted">@{account.username}</p>
          <label>Display name<input name="displayName" required maxLength={32} defaultValue={account.displayName}/></label>
        </> : <>
          <label>Username<input autoComplete="username" required name="username" pattern="[a-zA-Z0-9_]{3,24}" title="3–24 letters, digits or underscores" /></label>
          <label>Password<input required type="password" name="password" autoComplete={signup?'new-password':'current-password'} minLength={10} maxLength={128} /></label>
          {signup && <p className="muted text-sm">Use at least 10 characters. Keep your password safe. Account recovery is unavailable.</p>}
        </>}
        {error && <p role="alert">{error}</p>}
        <button className="primary w-full" disabled={pending}>{account?'Save profile':signup?'Create account':'Sign in'}</button>
        {account ? <button className="link" type="button" disabled={pending} onClick={()=>void submit('logout',{})}>Sign out</button> :
          <button type="button" className="link" onClick={()=>{ setError(''); open(signup?'login':'signup') }}>{signup?'Already registered? Sign in':'Create account'}</button>}
      </form>
    </Dialog>}
  </Workspace.Provider>
}

export function Preferences() {
  const {account,open} = useWorkspace()
  if (!standalone) return null
  return <>
    <button className="tool" title="Color theme" aria-label="Color theme" onClick={()=>open('themes')}><Palette size={17}/></button>
    <button className="tool" title={account?'Your profile':'Sign in'} onClick={()=>open(account?'profile':'login')}>
      <UserRound size={16}/>{account ? '@'+account.username : 'Sign in'}
    </button>
  </>
}

export function MyRooms() {
  const {account,open} = useWorkspace()
  const [rooms,setRooms] = useState<{name:string;roomCode:string;role:string;assigned:number}[]>([])
  useEffect(()=>{
    if(account) request<typeof rooms>('rooms').then(setRooms).catch(()=>setRooms([]))
  },[account])
  if(!standalone) return null
  if(!account) return <button className="link flex items-center gap-2 my-6" onClick={()=>open('signup')}>
    <LockKeyhole size={15}/>Create an account for private rooms</button>
  if(!rooms.length) return null
  return <section className="max-w-2xl w-full mt-7">
    <h2 className="font-semibold mb-3">My private rooms</h2>
    {rooms.map(room=><Link key={room.roomCode} className="room-link" to={'/room/'+room.roomCode}>
      <FolderClosed size={16}/><span className="truncate">{room.name}</span>
      {room.assigned>0 && <span className="review-count whitespace-nowrap">{room.assigned} {room.assigned===1?'review':'reviews'} for you</span>}
      <span className="ml-auto muted capitalize">{room.role}</span>
    </Link>)}
  </section>
}
