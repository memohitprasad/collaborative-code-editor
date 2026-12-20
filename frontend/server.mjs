import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { configureAccounts } from './accounts.mjs'
import { attachCall } from './calls.mjs'
import { boards } from './board.mjs'
import { reviews } from './reviews.mjs'
import { timeline } from './timeline.mjs'
import { installedModel } from './installed.mjs'
import express from 'express'
import { WebSocketServer, WebSocket } from 'ws'
import * as Y from 'yjs'

const languages = ['javascript', 'python', 'java', 'cpp', 'go', 'rust']
const data = resolve(process.env.DATA_DIR || './data')
mkdirSync(data, { recursive: true })
const db = new DatabaseSync(resolve(data, 'rooms.sqlite'))
db.exec(`PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS rooms (
    roomCode TEXT PRIMARY KEY, id TEXT UNIQUE, name TEXT, language TEXT,
    maxUsers INTEGER, createdAt TEXT, snapshot BLOB
  )`)
const extensions = { javascript: 'js', python: 'py', java: 'java', cpp: 'cpp', go: 'go', rust: 'rs' }
db.exec(`CREATE TABLE IF NOT EXISTS files (
  roomCode TEXT, id TEXT, path TEXT COLLATE NOCASE, language TEXT,
  PRIMARY KEY(roomCode,id), UNIQUE(roomCode,path)
)`)
const insertFile = db.prepare('INSERT INTO files VALUES(?,?,?,?)')
const allFiles = db.prepare('SELECT id,path,language FROM files WHERE roomCode=? ORDER BY rowid')
for (const row of db.prepare('SELECT roomCode,language FROM rooms WHERE NOT EXISTS (SELECT 1 FROM files WHERE files.roomCode=rooms.roomCode)').all()) {
  insertFile.run(row.roomCode, 'code', 'main.' + extensions[row.language], row.language)
}

function validPath(path, files) {
  if (typeof path !== 'string' || path.length > 120 ||
      !path.split('/').every(part => /^[a-zA-Z0-9_.-]+$/.test(part) && !part.endsWith('.'))) return false
  const key = path.toLowerCase()
  return !files.some(f => {
    const existing = f.path.toLowerCase()
    return key === existing || key.startsWith(existing + '/') || existing.startsWith(key + '/')
  })
}
const lookup = db.prepare('SELECT * FROM rooms WHERE roomCode = ?')
const save = db.prepare('UPDATE rooms SET snapshot = ? WHERE roomCode = ?')
const active = new Map()
const app = express()
const server = createServer(app)
const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 })
const origin = process.env.PUBLIC_ORIGIN && new URL(process.env.PUBLIC_ORIGIN).origin

function sameOrigin(req) {
  try {
    const from = new URL(req.headers.origin)
    return origin ? from.origin === origin : from.host === req.headers.host && ['http:', 'https:'].includes(from.protocol)
  } catch {
    return false
  }
}

app.disable('x-powered-by')
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' })
  if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin && !sameOrigin(req)) return res.sendStatus(403)
  if (['POST','PATCH'].includes(req.method) && !req.is('application/json')) return res.sendStatus(415)
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store')
  next()
})
app.use(express.json({ limit: '270kb' }))
app.get('/healthz', (_, res) => res.json({ status: 'ok' }))

const { user, roleFor, tokenOf } = configureAccounts(app, db, wss, origin)
const host = process.env.HOST || '127.0.0.1'
const installed = installedModel(app,data,host,origin)
const history = timeline(app, db, user, roleFor)
const board = boards(db)
const review = reviews(db, save, history)
let created = 0
setInterval(() => { created = 0 }, 60000).unref()
app.post('/api/v1/rooms', (req, res) => {
  const account = user(req)
  const { name, language, maxUsers, privateRoom = Boolean(account) } = req.body ?? {}
  if (typeof name !== 'string' || !name.trim() || name.length > 100 ||
      !languages.includes(language) || !Number.isInteger(maxUsers) || maxUsers < 2 || maxUsers > 20) {
    return res.status(400).json({ message: 'Check the room name, language and participant limit.' })
  }
  if (privateRoom && !account) return res.status(401).json({ message: 'Sign in to create a private room.' })
  if (++created > 60) return res.status(429).json({ message: 'Too many rooms created. Try again in a minute.' })
  let roomCode
  do { roomCode = randomBytes(8).toString('hex').toUpperCase() } while (lookup.get(roomCode))
  const id = randomUUID()
  db.exec('BEGIN')
  try {
    db.prepare('INSERT INTO rooms VALUES (?, ?, ?, ?, ?, ?, NULL)')
      .run(roomCode, id, name.trim(), language, maxUsers, new Date().toISOString())
    insertFile.run(roomCode, 'code', 'main.' + extensions[language], language)
    if (privateRoom) db.prepare('INSERT INTO members VALUES(?,?,?)').run(roomCode, account.id, 'owner')
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  res.status(201).json({ id, roomCode, name: name.trim(), language, joinUrl: '/room/' + roomCode })
})

function openDocument(snapshot, files) {
  const doc = new Y.Doc()
  for (const file of files) doc.getText(file.id)
  if (snapshot) Y.applyUpdate(doc, snapshot)
  return doc
}

app.get(['/api/v1/rooms/:code', '/api/v1/rooms/:code/document'], (req, res) => {
  const row = lookup.get(req.params.code)
  if (!row) return res.status(404).json({ message: 'Room not found. Check the invitation code.' })
  const role = roleFor(row.roomCode, user(req))
  if (!role) return res.status(403).json({ message: 'Private room. Sign in with an invited account or ask the owner to add your username.' })
  const files = allFiles.all(row.roomCode)
  const { snapshot, ...room } = row
  const live = active.get(room.roomCode)
  const doc = live?.doc ?? openDocument(snapshot, files)
  const selected = files.find(f => f.id === req.query.file) ?? files[0]
  const content = doc.getText(selected.id).toString()
  if (!live) doc.destroy()
  if (req.path.endsWith('/document')) return res.json({ content })
  res.json({ ...room, files, role, language: selected.language, status: 'ACTIVE', activeUsersCount: live?.peers.size ?? 0, documentContent: content })
})

app.use(express.static('dist'))
app.get('/room/:code', (_, res) => res.sendFile(resolve('dist/index.html')))

server.on('upgrade', (req, socket, head) => {
  const url = URL.parse(req.url, 'http://localhost')
  if (!url) return socket.destroy()
  const code = url.pathname.match(/^\/ws\/([A-F0-9]{16})$/)?.[1]
  if (!code || !sameOrigin(req) || wss.clients.size >= 200) return socket.destroy()
  wss.handleUpgrade(req, socket, head, ws => {
    ws.on('error', () => ws.terminate())
    const row = lookup.get(code)
    if (!row) return ws.close(4004, 'Room not found.')
    const account = user(req)
    ws.account = account?.id
    ws.token = account && tokenOf(req)
    ws.code = code
    ws.role = roleFor(code, account)
    if (!ws.role) return ws.close(4003, 'Private room. Ask the owner for access.')
    const files = allFiles.all(code)
    const room = active.get(code) ?? { doc: openDocument(row.snapshot, files), files, peers: new Set() }
    if (room.peers.size >= row.maxUsers) return ws.close(4003, 'This room is full.')
    active.set(code, room)
    const base = account ? account.displayName + ' @' + account.username :
      (url.searchParams.get('name')?.trim().slice(0, 32) || 'Guest')
    ws.name = base
    let n = 1
    while ([...room.peers].some(peer => peer.name === ws.name)) ws.name = base + ' (' + ++n + ')'
    room.peers.add(ws)
    const broadcast = (value, except) => {
      const payload = value instanceof Uint8Array ? value : JSON.stringify(value)
      for (const peer of room.peers) {
        if (peer.bufferedAmount > 2097152) peer.terminate()
        else if (peer !== except && peer.readyState === WebSocket.OPEN) peer.send(payload)
      }
    }
    const handleCall = attachCall(room, ws, broadcast)
    const presence = () => broadcast({ type: 'users', users: [...room.peers].map(p => p.name) })
    ws.send(JSON.stringify({ type: 'welcome', installed, name: ws.name, files: room.files, role: ws.role,
      board:board.list(code), boardUsers:[...room.peers].filter(p=>p.onBoard).map(p=>p.name),
      reviews: review.list(code), reviewName: account && roleFor(code, null) !== 'editor' ? '@'+account.username : ws.name }))
    ws.send(Y.encodeStateAsUpdate(room.doc))
    presence()
    ws.alive = true
    ws.on('pong', () => { ws.alive = true })
    ws.on('close', () => {
      room.peers.delete(ws)
      if(ws.onBoard) broadcast({type:'board-users',names:[...room.peers].filter(p=>p.onBoard).map(p=>p.name)})
      if (room.peers.size) presence()
      else {
        room.doc.destroy()
        active.delete(code)
      }
    })
    let windowStart = Date.now(), count = 0
    ws.on('message', (bytes, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return
      if (Date.now() - windowStart >= 1000) { windowStart = Date.now(); count = 0 }
      if (++count > 200) return ws.close(4008, 'Too many messages. Reload to rejoin.')
      try {
        if (ws.account && !user(req)) return ws.close(4001, 'Session expired. Please sign in again.')
        if (binary) {
          if (ws.role === 'viewer') return ws.close(4003, 'Read-only access.')
          // Commit before forwarding. Restore the last good state if validation or storage fails.
          const previous = Y.encodeStateAsUpdate(room.doc)
          const priorText = new Map(room.files.map(f => [f.id,room.doc.getText(f.id).toString()]))
          try {
            Y.applyUpdate(room.doc, new Uint8Array(bytes))
            const snapshot = Y.encodeStateAsUpdate(room.doc)
            if (snapshot.length > 1024 * 1024 || room.doc.share.size > 256) throw new Error('Project too large')
            for (const key of room.doc.share.keys()) {
              const text = room.doc.getText(key)
              if (text.length > 262144 || (text.length && !room.files.some(f => f.id === key)) ||
                  text.toDelta().some(op => typeof op.insert !== 'string')) throw new Error('Invalid file')
            }
            db.exec('BEGIN')
            save.run(snapshot, code)
            history.record(code,room,ws,priorText)
            db.exec('COMMIT')
          } catch (error) {
            if (db.isTransaction) db.exec('ROLLBACK')
            room.doc.destroy()
            room.doc = openDocument(previous, room.files)
            console.error('Document update rejected:', error.message)
            return ws.close(4009, 'Edit could not be saved. Download a copy before reloading.')
          }
          broadcast(bytes, ws)
          return
        }
        if (bytes.length > 32768) return ws.close(1009)
        const msg = JSON.parse(bytes.toString())
        if (msg.type === 'board') return board.handle(room,ws,msg,broadcast)
        if (msg.type === 'review') return review.handle(room, ws, msg, broadcast)
        if (['signal','call-list','join-call','leave-call','media'].includes(msg.type)) return handleCall(msg)
        if (msg.type==='assistant' && typeof msg.message==='string' && msg.message.trim()) {
          broadcast({type:'chat',id:randomUUID(),username:ws.name,message:msg.message.slice(0,9300),
            assistant:true,roomCode:code,timestamp:new Date().toISOString()})
          return
        }
        if (bytes.length > 4096) return ws.close(1009)
        if (msg.type === 'chat' && typeof msg.message === 'string' && msg.message.trim()) {
          broadcast({ type: 'chat', id:randomUUID(), username: ws.name, message: msg.message.trim().slice(0, 500),
            roomCode: code, timestamp: new Date().toISOString() })
        } else if (msg.type === 'cursor' && Number.isInteger(msg.offset) && msg.offset >= 0 && msg.offset <= 262144) {
          if (room.files.some(f => f.id === msg.file))
            broadcast({ type: 'cursor', username: ws.name, offset: msg.offset, file: msg.file }, ws)
        } else if (['create', 'rename', 'delete', 'language'].includes(msg.type)) {
          const fail = message => ws.send(JSON.stringify({ type: 'notice', message }))
          if (ws.role === 'viewer') return fail('Read-only access.')
          const file = room.files.find(f => f.id === msg.file)
          if (msg.type !== 'create' && !file) return fail('File no longer exists.')
          if (msg.type === 'create' || msg.type === 'rename') {
            const others = room.files.filter(f => msg.type === 'create' || f !== file)
            if (!validPath(msg.path, others)) return fail('Use a unique path with letters, digits, periods, underscores or hyphens.')
          }
          let createdId
          if (msg.type === 'create') {
            if (room.files.length >= 32 || room.doc.share.size >= 256) return fail('Project file limit reached.')
            const lang = Object.keys(extensions).find(key => msg.path.toLowerCase().endsWith('.' + extensions[key]))
            createdId = randomUUID()
            insertFile.run(code, createdId, msg.path, lang ?? 'javascript')
            room.doc.getText(createdId)
          } else if (msg.type === 'rename') {
            db.prepare('UPDATE files SET path=? WHERE roomCode=? AND id=?').run(msg.path, code, file.id)
          } else if (msg.type === 'delete') {
            if (room.files.length <= 1) return fail('Keep at least one file in this project.')
            const text = room.doc.getText(file.id)
            const before = Y.encodeStateVector(room.doc)
            const backup = Y.encodeStateAsUpdate(room.doc)
            db.exec('BEGIN')
            try {
              text.delete(0, text.length)
              save.run(Y.encodeStateAsUpdate(room.doc), code)
              history.remove.run(code,file.id)
              review.remove.run(code,file.id)
              db.prepare('DELETE FROM files WHERE roomCode=? AND id=?').run(code, file.id)
              db.exec('COMMIT')
            } catch (error) {
              db.exec('ROLLBACK')
              room.doc.destroy()
              room.doc = openDocument(backup, room.files)
              throw error
            }
            broadcast(Y.encodeStateAsUpdate(room.doc, before))
          } else if (languages.includes(msg.language)) {
            db.prepare('UPDATE files SET language=? WHERE roomCode=? AND id=?').run(msg.language, code, file.id)
          }
          room.files = allFiles.all(code)
          broadcast({ type: 'files', files: room.files })
          if (createdId) ws.send(JSON.stringify({ type: 'select', id: createdId }))
        }
      } catch {
        ws.close(4000, 'Invalid message.')
      }
    })
  })
})

setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.account && !db.prepare('SELECT 1 FROM sessions WHERE token=? AND expires>?').get(ws.token, Date.now()))
      ws.close(4001, 'Session expired.')
    else if (!ws.alive) ws.terminate()
    else { ws.alive = false; ws.ping() }
  }
}, 25000).unref()

const port = Number(process.env.PORT || 3190)
server.listen(port, host, () => console.log('CodeCollab listening at http://' + host + ':' + port))
