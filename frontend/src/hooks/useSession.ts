import type { BoardItem } from '../components/Room/Board'
import type { Thread } from './useReviews'
import { useCallback, useEffect, useRef, useState } from 'react'
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs'
import type { ChatMessage, Language } from '../types'
import { getUserColor } from '../utils/colors'

export type ProjectFile = { id: string; path: string; language: Language }
export type Role = 'owner'|'editor'|'viewer'
export function useSession(code: string) {
  const [doc] = useState(() => new Doc())
  const [installed,setInstalled] = useState(false)
  const [username, setUsername] = useState('')
  const [files,setFiles] = useState<ProjectFile[]>([])
  const [selected,select] = useState('')
  const [role,setRole] = useState<Role>('viewer')
  const [notice,setNotice] = useState('')
  const [denied,setDenied] = useState(false)
  const file = files.find(f=>f.id===selected) ?? files[0]
  const current = useRef('')
  current.current = file?.id
  useEffect(()=>{ setCursors(new Map()) },[file?.id])
  const [board,setBoard] = useState<BoardItem[]>([])
  const [boardUsers,setBoardUsers] = useState<string[]>([])
  const [threads,setThreads] = useState<Thread[]>([])
  const [reviewName,setReviewName] = useState('')
  const [recipients,setRecipients] = useState<string[]>([])
  const [names, setNames] = useState<string[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [cursors, setCursors] = useState(new Map<string, number>())
  const [connected, setConnected] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const events = useRef(new EventTarget())
  const socket = useRef<WebSocket>()
  const send = useCallback((data: object) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(data))
  }, [])
  const onCursor = useCallback((offset: number) => send({ type: 'cursor', offset, file: current.current }), [send])

  useEffect(() => {
    if (!code) return
    let disposed = false
    let retry: number
    let synced = false
    let initialized = false
    let canEdit = false
    const waiting = window.setTimeout(() => {
      if (!initialized) setError('Still reconnecting. Check your internet connection and WebSocket settings.')
    }, 12000)
    const name = sessionStorage.getItem('username') || 'Guest-' + Math.random().toString(36).slice(2, 6)
    sessionStorage.setItem('username', name)
    const publish = (update: Uint8Array, origin: unknown) => {
      if (origin !== 'remote' && canEdit && synced && socket.current?.readyState === WebSocket.OPEN) {
        socket.current.send(update)
      }
    }
    doc.on('update', publish)
    function connect() {
      const url = new URL('/ws/' + code, location.href)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('name', name)
      const ws = new WebSocket(url)
      socket.current = ws
      ws.binaryType = 'arraybuffer'
      ws.onmessage = e => {
        if (disposed) return
        if (e.data instanceof ArrayBuffer) {
          applyUpdate(doc, new Uint8Array(e.data), 'remote')
          if (!synced) {
            // Reconcile edits made during connection loss, including unacknowledged deletes.
            if (initialized && canEdit) ws.send(encodeStateAsUpdate(doc))
            initialized = synced = true
            clearTimeout(waiting)
            setError('')
            setReady(true)
            setConnected(true)
          }
          return
        }
        const msg = JSON.parse(e.data)
        switch (msg.type) {
          case 'welcome':
            setInstalled(msg.installed)
            setBoard(msg.board || [])
            setBoardUsers(msg.boardUsers || [])
            setThreads(msg.reviews ?? [])
            setReviewName(msg.reviewName)
            setUsername(msg.name)
            setFiles(msg.files)
            setRole(msg.role)
            canEdit = msg.role !== 'viewer'
            break
          case 'role':
            setRole(msg.role)
            canEdit = msg.role !== 'viewer'
            break
          case 'files':
            setFiles(msg.files)
            setThreads(prev=>prev.filter(t=>msg.files.some((f:ProjectFile)=>f.id===t.file)))
            break
          case 'board-users': setBoardUsers(msg.names); break
          case 'board-delete': setBoard(prev=>prev.filter(item=>item.id!==msg.id)); break
          case 'board-item':
            setBoard(prev=>prev.some(item=>item.id===msg.item.id)?
              prev.map(item=>item.id===msg.item.id?msg.item:item):[...prev,msg.item])
            if(msg.finish) events.current.dispatchEvent(new CustomEvent('message',{detail:{type:'board-preview',author:msg.finish}}))
            break
          case 'review':
            setThreads(prev=>[msg.thread,...prev.filter(t=>t.id!==msg.thread.id && t.id!==msg.removed)])
            break
          case 'recipients': setRecipients(msg.names); break
          case 'review-error': setNotice(msg.message); break
          case 'select': select(msg.id); break
          case 'notice': setNotice(msg.message); break
          case 'chat': setMessages(prev => [...prev.slice(-199), msg]); break
          case 'cursor': if (msg.file === current.current) setCursors(prev => new Map(prev).set(msg.username, msg.offset)); break
          case 'users':
            setNames(msg.users)
            setCursors(prev => new Map([...prev].filter(([user]) => msg.users.includes(user))))
            break
          default: events.current.dispatchEvent(new CustomEvent('message',{detail:msg}))
        }
      }
      ws.onclose = event => {
        if (disposed) return
        synced = false
        setConnected(false)
        setNames([])
        setCursors(new Map())
        if (event.code >= 4000 || event.code === 1009) {
          clearTimeout(waiting)
          if (event.code===4001 || event.code===4003) setDenied(true)
          setError(event.reason || 'Document too large. Download a copy before reloading.')
        } else {
          retry = window.setTimeout(connect, 1800)
        }
      }
    }
    connect()
    return () => {
      disposed = true
      clearTimeout(waiting)
      clearTimeout(retry)
      doc.off('update', publish)
      socket.current?.close()
    }
  }, [code, doc])

  const users = names.map(username => ({ username, color: getUserColor(username) }))
  return { board, boardUsers, threads, reviewName, recipients, installed, events:events.current, connected, ready, error, username, users, messages, files, file, select, role, notice, setNotice, denied, doc, cursors, send, onCursor }
}
